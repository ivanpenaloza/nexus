"""Small helpers that build Michelangelo Chart messages."""

from collections.abc import Iterable, Mapping, Sequence

from michelangelo.gen.api.v2.chart_pb2 import (
    BarChart,
    Chart,
    ChartDataPoint,
    ChartDataset,
    ChartType,
    LineChart,
    PointChart,
)

Series = tuple[str, Sequence[float], Sequence[float]]  # name, xs, ys


def _dataset(name: str, xs: Sequence[float], ys: Sequence[float]) -> ChartDataset:
    dataset = ChartDataset(line_name=name)
    dataset.points.extend(
        ChartDataPoint(x=float(x), y=float(y)) for x, y in zip(xs, ys, strict=True)
    )
    return dataset


def _chart(chart_type: int, title: str, description: str, width: str | None) -> Chart:
    chart = Chart(chart_type=chart_type, title=title, section_id=title, description=description)
    if width:
        chart.chart_layout_spec.is_inline = True
        chart.chart_layout_spec.width = width
    return chart


def line_chart(
    title: str,
    x_axis: str,
    y_axis: str,
    series: Iterable[Series],
    *,
    description: str = "",
    width: str | None = "50%",
) -> Chart:
    chart = _chart(ChartType.CHART_TYPE_LINE_CHART, title, description, width)
    chart.line_chart.CopyFrom(LineChart(x_axis=x_axis, y_axis=y_axis))
    chart.line_chart.lines.extend(_dataset(*one) for one in series)
    return chart


def bar_chart(
    title: str,
    x_axis: str,
    y_axis: str,
    series: Iterable[Series],
    *,
    description: str = "",
    width: str | None = "50%",
) -> Chart:
    chart = _chart(ChartType.CHART_TYPE_BAR_CHART, title, description, width)
    chart.bar_chart.CopyFrom(BarChart(x_axis=x_axis, y_axis=y_axis))
    chart.bar_chart.bars.extend(_dataset(*one) for one in series)
    return chart


def point_chart(
    title: str,
    x_axis: str,
    y_axis: str,
    groups: Iterable[tuple[str, Iterable[tuple[float, float, str, Mapping[str, str]]]]],
    *,
    description: str = "",
) -> Chart:
    """Points grouped into named sets; each point is (x, y, label, details)."""
    chart = _chart(ChartType.CHART_TYPE_POINT_CHART, title, description, None)
    chart.point_chart.CopyFrom(PointChart(x_axis=x_axis, y_axis=y_axis))
    for name, points in groups:
        dataset = ChartDataset(line_name=name)
        for x, y, label, details in points:
            point = ChartDataPoint(x=float(x), y=float(y), point_label=label)
            for key, value in details.items():
                point.point_metadata[key] = value
            dataset.points.append(point)
        chart.point_chart.point_sets.append(dataset)
    return chart
