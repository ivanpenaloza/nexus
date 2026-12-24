"""Invented card customers. The same dates always give the same customers.

Nobody here is real: positions are random points around 32 city centres, and whether
someone defaults is drawn from a hidden rule plus luck. The luck is what keeps the
KPIs of any model believable.
"""

import zlib
from datetime import date

import numpy as np
import pandas as pd

TARGET = "defaulted"
FEATURES = [
    "credit_limit",
    "card_use",
    "payment_ratio",
    "late_payments_6m",
    "bureau_score",
    "months_as_customer",
    "monthly_income",
    "cash_advances_3m",
    "enquiries_6m",
]
CARDS = ["Classic", "Gold", "Platinum"]
WEAK_STATE = "27"

# INEGI code, state, main city, latitude, longitude, spread in degrees, millions of people (2020)
STATES = [
    ("01", "Aguascalientes", "Aguascalientes", 21.88, -102.29, 0.030, 1.43),
    ("02", "Baja California", "Mexicali", 32.62, -115.45, 0.030, 3.77),
    ("03", "Baja California Sur", "La Paz", 24.11, -110.31, 0.012, 0.80),
    ("04", "Campeche", "Campeche", 19.82, -90.51, 0.012, 0.93),
    ("05", "Coahuila", "Saltillo", 25.43, -101.00, 0.030, 3.15),
    ("06", "Colima", "Colima", 19.24, -103.73, 0.020, 0.73),
    ("07", "Chiapas", "Tuxtla Gutiérrez", 16.75, -93.12, 0.025, 5.54),
    ("08", "Chihuahua", "Chihuahua", 28.64, -106.08, 0.030, 3.74),
    ("09", "Ciudad de México", "Ciudad de México", 19.40, -99.15, 0.060, 9.21),
    ("10", "Durango", "Durango", 24.02, -104.66, 0.025, 1.83),
    ("11", "Guanajuato", "León", 21.12, -101.68, 0.035, 6.17),
    ("12", "Guerrero", "Chilpancingo", 17.55, -99.50, 0.020, 3.54),
    ("13", "Hidalgo", "Pachuca", 20.10, -98.76, 0.030, 3.08),
    ("14", "Jalisco", "Guadalajara", 20.67, -103.35, 0.050, 8.35),
    ("15", "México", "Ecatepec", 19.60, -99.05, 0.050, 16.99),
    ("16", "Michoacán", "Morelia", 19.70, -101.19, 0.030, 4.75),
    ("17", "Morelos", "Cuernavaca", 18.93, -99.23, 0.025, 1.97),
    ("18", "Nayarit", "Tepic", 21.50, -104.89, 0.020, 1.24),
    ("19", "Nuevo León", "Monterrey", 25.68, -100.32, 0.050, 5.78),
    ("20", "Oaxaca", "Oaxaca", 17.06, -96.72, 0.025, 4.13),
    ("21", "Puebla", "Puebla", 19.04, -98.21, 0.040, 6.58),
    ("22", "Querétaro", "Querétaro", 20.59, -100.40, 0.030, 2.37),
    ("23", "Quintana Roo", "Cancún", 21.13, -86.88, 0.015, 1.86),
    ("24", "San Luis Potosí", "San Luis Potosí", 22.15, -100.98, 0.030, 2.82),
    ("25", "Sinaloa", "Culiacán", 24.80, -107.39, 0.030, 3.03),
    ("26", "Sonora", "Hermosillo", 29.08, -110.96, 0.030, 2.94),
    ("27", "Tabasco", "Villahermosa", 17.98, -92.94, 0.025, 2.40),
    ("28", "Tamaulipas", "Reynosa", 26.05, -98.29, 0.020, 3.53),
    ("29", "Tlaxcala", "Tlaxcala", 19.32, -98.24, 0.020, 1.34),
    ("30", "Veracruz", "Xalapa", 19.54, -96.92, 0.025, 8.06),
    ("31", "Yucatán", "Mérida", 20.97, -89.62, 0.030, 2.32),
    ("32", "Zacatecas", "Zacatecas", 22.77, -102.58, 0.020, 1.62),
]
CODE, STATE, CITY, LAT, LNG, SPREAD, PEOPLE = map(np.array, zip(*STATES, strict=True))
# Small states get a little more than their population says; otherwise most would be too few.
SHARE = 0.75 * PEOPLE / PEOPLE.sum() + 0.25 / len(STATES)


def customers(first: date, last: date, rows: int, steady_until: date) -> pd.DataFrame:
    """``rows`` customers scored between two days, with what happened in the next 90.

    After ``steady_until`` people slowly use more of their cards, so old models age.
    """
    r = np.random.default_rng([20261, zlib.crc32(f"{first} {last} {rows}".encode())])
    day = np.sort(r.integers(first.toordinal(), last.toordinal() + 1, rows))
    grown = np.clip(day - steady_until.toordinal(), 0, None) / 365 * 0.06

    use = np.clip(r.beta(1.6, 2.2, rows) + grown, 0, 1)
    paid = np.clip(r.beta(1.2, 3, rows) - grown / 2, 0, 1)
    limit = np.exp(r.normal(10.3, 0.65, rows)).clip(5_000, 300_000).round(-3)
    income = np.exp(r.normal(9.75, 0.5, rows)).round(-2)
    late = r.poisson(0.45, rows)
    bureau = r.normal(655, 58, rows).clip(400, 850).round()
    months = r.gamma(2, 26, rows).round()
    cash = r.poisson(0.35, rows)
    enquiries = r.poisson(1.1, rows)

    risk = (
        -4.15
        + 1.5 * (use - 0.42)
        + 0.6 * late
        - 1.4 * (paid - 0.28)
        - 0.010 * (bureau - 655)
        - 0.008 * (months - 52)
        + 0.35 * cash
        + 0.18 * (enquiries - 1)
        # Combinations that trees find and a straight line cannot.
        + 1.4 * ((use > 0.6) & (paid < 0.15))
        + 1.3 * ((months < 18) & (enquiries >= 2))
        + 0.9 * ((late >= 1) & (use > 0.5))
        + r.normal(0, 0.9, rows)
    )
    place = r.choice(len(STATES), rows, p=SHARE)
    # After the floods, defaults in this state depend less on the customer.
    risk = np.where(CODE[place] == WEAK_STATE, -2.4 + 0.3 * (risk + 2.4), risk)

    def around(centre):
        return (centre[place] + np.clip(r.normal(0, 1, rows), -2, 2) * SPREAD[place]).round(5)

    return pd.DataFrame(
        {
            "account_id": [f"SMP-{first:%y%m}-{n:06d}" for n in range(rows)],
            "scored_on": [date.fromordinal(int(d)).isoformat() for d in day],
            "state_code": CODE[place],
            "state": STATE[place],
            "city": CITY[place],
            "latitude": around(LAT),
            "longitude": around(LNG),
            "card": np.array(CARDS)[np.digitize(limit, [25_000, 60_000])],
            "credit_limit": limit,
            "card_use": use.round(4),
            "payment_ratio": paid.round(4),
            "late_payments_6m": late,
            "bureau_score": bureau,
            "months_as_customer": months,
            "monthly_income": income,
            "cash_advances_3m": cash,
            "enquiries_6m": enquiries,
            TARGET: (r.random(rows) < 1 / (1 + np.exp(-risk))).astype(int),
        }
    )
