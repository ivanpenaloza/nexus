"""nexus-eval: evaluate a scored CSV or Parquet file and store the report in Michelangelo.

Example:
    nexus-eval scores.csv --project credit-cards --model churn-xgb --model-type binary \\
        --column prediction=score --column target=defaulted \\
        --column latitude=lat --column longitude=lng --hover branch --hover amount \\
        --segment region --require "ks>=0.3"
"""

from __future__ import annotations

import argparse
import re
import sys

import pandas as pd

from nexus_kpi.registry import model_types
from nexus_kpi.report import evaluate, name_report, push


def _requirement(text: str) -> dict:
    match = re.fullmatch(r"\s*([a-z_0-9]+)\s*(>=|<=|>|<)\s*([-+0-9.eE]+)\s*", text)
    if not match:
        raise argparse.ArgumentTypeError(f"expected something like 'ks>=0.3'; got {text!r}")
    metric, operator, threshold = match.groups()
    return {"metric": metric, "operator": operator, "threshold": float(threshold)}


def _mapping(text: str) -> tuple[str, str]:
    role, _, column = text.partition("=")
    if not role or not column:
        raise argparse.ArgumentTypeError(f"expected role=column; got {text!r}")
    return role, column


def main(argv: list[str] | None = None) -> int:
    known = [m["name"] for m in model_types()]
    parser = argparse.ArgumentParser(prog="nexus-eval", description=__doc__.split("\n")[0])
    parser.add_argument("data", help="scored dataset, .csv or .parquet")
    parser.add_argument("--project", required=True, help="Michelangelo project (namespace)")
    parser.add_argument("--model", required=True, help="name of the model being evaluated")
    parser.add_argument("--model-type", required=True, choices=known)
    parser.add_argument("--column", action="append", type=_mapping, default=[], metavar="ROLE=COL")
    parser.add_argument("--hover", action="append", default=[], help="column shown on map points")
    parser.add_argument("--segment", action="append", default=[], help="column to split KPIs by")
    parser.add_argument("--min-segment-rows", type=int, default=50)
    parser.add_argument("--threshold", type=float, default=0.5, help="decision threshold")
    parser.add_argument(
        "--require",
        action="append",
        type=_requirement,
        default=[],
        metavar="KPI>=VALUE",
        help="fail unless the KPI meets this",
    )
    parser.add_argument("--api-server", help="host:port; defaults to $MA_API_SERVER")
    parser.add_argument("--dry-run", action="store_true", help="evaluate but do not store")
    args = parser.parse_args(argv)

    df = pd.read_parquet(args.data) if args.data.endswith(".parquet") else pd.read_csv(args.data)
    columns: dict = dict(args.column)
    if args.hover:
        columns["hover"] = args.hover
    result = evaluate(
        df,
        args.model_type,
        columns,
        options={"threshold": args.threshold},
        segment_columns=args.segment,
        sanity_checks=[{**check, "datasets": ["test"]} for check in args.require],
        min_segment_row_count=args.min_segment_rows if args.segment else 0,
    )
    print(result.summary_df.to_string(index=False))

    report = name_report(
        result.report(title=f"{args.model} evaluation"),
        project=args.project,
        model=args.model,
        model_type=args.model_type,
    )
    if not args.dry_run:
        print(f"Stored evaluation report {push(report, api_server=args.api_server)}")
    if not result.passed:
        print(result.failure_message(), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
