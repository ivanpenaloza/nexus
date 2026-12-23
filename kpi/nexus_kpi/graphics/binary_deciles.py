from nexus_kpi.graphics import graphic
from nexus_kpi.graphics.style import ACCENT, PRIMARY, layout, reference_line


@graphic("binary.lift_chart", title="Lift by decile", kpi="binary.lift_gain")
def lift_chart(result):
    bins = result.data["bin"]
    return {
        "data": [
            {"type": "bar", "x": bins, "y": result.data["lift"], "name": "Lift",
             "marker": {"color": PRIMARY}},
            reference_line([bins[0] - 0.5, bins[-1] + 0.5], [1, 1], "No lift"),
        ],
        "layout": layout("Lift by decile", "Decile (1 = highest scores)", "Lift",
                         xaxis={"dtick": 1, "title": {"text": "Decile (1 = highest scores)"}}),
    }


@graphic("binary.gain_chart", title="Cumulative gain", kpi="binary.lift_gain")
def gain_chart(result):
    population = [0.0, *result.data["cumulative_population"]]
    gain = [0.0, *result.data["cumulative_gain"]]
    return {
        "data": [
            {"type": "scatter", "mode": "lines+markers", "x": population, "y": gain,
             "name": "Model", "line": {"color": ACCENT, "width": 2}},
            reference_line([0, 1], [0, 1], "Random"),
        ],
        "layout": layout("Cumulative gain", "Share of population", "Share of events captured"),
    }
