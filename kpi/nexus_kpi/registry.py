from __future__ import annotations

import importlib
import pkgutil
from collections.abc import Iterator
from importlib.metadata import entry_points
from typing import Generic, TypeVar

T = TypeVar("T")

PLUGIN_GROUP = "nexus_kpi.plugins"


class Registry(Generic[T]):
    def __init__(self, kind: str) -> None:
        self.kind = kind
        self._items: dict[str, T] = {}

    def add(self, name: str, item: T) -> T:
        if name in self._items:
            raise ValueError(f"{self.kind} '{name}' is already registered")
        self._items[name] = item
        return item

    def remove(self, name: str) -> None:
        self._items.pop(name, None)

    def get(self, name: str) -> T:
        try:
            return self._items[name]
        except KeyError:
            raise KeyError(f"unknown {self.kind} '{name}'") from None

    def __contains__(self, name: str) -> bool:
        return name in self._items

    def __iter__(self) -> Iterator[T]:
        return iter(self._items.values())


def import_submodules(package_name: str) -> None:
    """Import every module in a package so its decorators run."""
    package = importlib.import_module(package_name)
    for info in pkgutil.iter_modules(package.__path__):
        importlib.import_module(f"{package_name}.{info.name}")


_discovered = False


def discover() -> None:
    """Load all built-in modules, then any installed plugin packages."""
    global _discovered
    if _discovered:
        return
    _discovered = True
    for package in ("nexus_kpi.model_types", "nexus_kpi.kpis", "nexus_kpi.graphics"):
        import_submodules(package)
    for entry in entry_points(group=PLUGIN_GROUP):
        entry.load()
