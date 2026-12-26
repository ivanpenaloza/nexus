"""The blocks pipelines are made of, one file each. A block is a task in Airflow.

Importing the catalogue needs no machine learning library: blocks load theirs when they run.
"""

from nexus_blocks.registry import BLOCKS, Block, BlockError, OutsideError, block, catalogue

__all__ = ["BLOCKS", "Block", "BlockError", "OutsideError", "block", "catalogue"]
