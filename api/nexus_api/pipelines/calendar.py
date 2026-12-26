"""When a pipeline runs: five cron fields, read in the time zone of the pipeline."""

import re
from collections.abc import Iterator
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from croniter import CroniterBadDateError, croniter

DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
NAMES = "sun|mon|tue|wed|thu|fri|sat|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec"
# Other letters have meanings that nobody expects, such as R, a random hour.
FIELDS = re.compile(rf"([\d\s*,/-]|{NAMES})+", re.IGNORECASE)
CLOCK = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def problem(schedule: str) -> str | None:
    """Why these fields cannot be used, or None."""
    fields = schedule.split()
    if len(fields) != 5 or not FIELDS.fullmatch(schedule) or not croniter.is_valid(schedule):
        return "Write five fields, as in 0 9 * * *: minute, hour, day, month and day of the week."
    if not re.fullmatch(r"\d{1,2}", fields[0]):
        return "A pipeline can run at most once an hour: write one minute, as in 0 9 * * *."
    try:
        croniter(schedule, datetime.now(UTC)).get_next()
    except CroniterBadDateError:
        return "That day never comes, such as 30 February. Choose another one."
    return None


def times(schedule: str, zone: str, after: datetime) -> Iterator[datetime]:
    """The times after a moment, one by one."""
    walk = croniter(schedule, after.astimezone(ZoneInfo(zone)))
    while True:
        yield walk.get_next(datetime).astimezone(UTC)


def next_times(schedule: str, zone: str, after: datetime, count: int = 5) -> list[datetime]:
    walk = times(schedule, zone, after)
    return [next(walk) for _ in range(count)]


def between(schedule: str, zone: str, first: datetime, last: datetime) -> list[datetime]:
    """Every time from ``first`` to ``last``, both included."""
    found = []
    for moment in times(schedule, zone, first - timedelta(seconds=1)):
        if moment > last:
            return found
        found.append(moment)
    return found


def day_of(moment: datetime, zone: str) -> date:
    return moment.astimezone(ZoneInfo(zone)).date()


def limit(expected: datetime, finish_by: str | None, zone: str) -> datetime | None:
    """When a run must have ended: the first such time of day after it should start."""
    if not finish_by:
        return None
    local = expected.astimezone(ZoneInfo(zone))
    hour, minute = map(int, finish_by.split(":"))
    end = datetime.combine(local.date(), time(hour, minute), ZoneInfo(zone))
    if end <= local:
        end += timedelta(days=1)
    return end.astimezone(UTC)


def in_words(schedule: str | None) -> str:
    """ "Every day at 09:00"; what has no short sentence is said with its fields."""
    if not schedule:
        return "Only by hand"
    minute, hour, day, month, weekday = schedule.split()
    if month != "*" or not minute.isdigit():
        return f"At the times of {schedule}"
    if hour == "*" and day == weekday == "*":
        return f"Every hour, at minute {int(minute)}"
    if not hour.isdigit():
        return f"At the times of {schedule}"
    at = f"at {int(hour):02d}:{int(minute):02d}"
    if day == weekday == "*":
        return f"Every day {at}"
    if weekday == "*" and day.isdigit():
        return f"Day {int(day)} of each month {at}"
    if day == "*" and (names := _weekdays(weekday)):
        return f"{names} {at}"
    return f"At the times of {schedule}"


def _weekdays(field: str) -> str | None:
    if field == "1-5":
        return "Monday to Friday"
    if not re.fullmatch(r"[0-7](,[0-7])*", field):
        return None
    names = [DAYS[n] for n in sorted({int(n) % 7 for n in field.split(",")}, key=lambda n: n or 7)]
    return "Every " + (names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}")
