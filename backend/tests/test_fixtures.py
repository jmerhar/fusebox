"""The interface's fixtures that stand for the API's answers, checked against what the backend
answers for the same made-up sites, so the interface's tests cannot drift from the API.

``make fixtures`` rewrites them (``FUSEBOX_WRITE_FIXTURES=1``) after a change to the layout.
"""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from test_topology import Installation

from fusebox.api.routers.diagram import diagram_out
from fusebox.diagram import layout

#: Where the interface keeps its fixtures.
FIXTURES = Path(__file__).resolve().parents[2] / "frontend" / "src" / "fixtures"


def binary_tree() -> Installation:
    """A grid feeding two isolators, each feeding two more, six levels deep, all on one rail: a
    tree whose parents stand between their children's columns at every level."""
    s = Installation()
    row = s.row(s.panel(), 5000)
    grid = s.node("grid")
    parents: list[dict[str, int]] = [{"supply_node_id": grid}]
    position = 0
    for _ in range(6):
        level = []
        for supply in parents:
            for _ in range(2):
                level.append({"supply_device_id": s.device(row, position, "isolator", **supply)})
                position += 1
        parents = level
    return s


def diagram_of(site: Callable[[], Installation]) -> Callable[[], dict[str, Any]]:
    """The API's answer for the diagram of ``site``."""
    return lambda: diagram_out(layout(site().topology())).model_dump(mode="json")


#: Each fixture's file name, and the answer it stands for.
CASES: dict[str, Callable[[], Any]] = {
    "binary-tree-diagram.json": diagram_of(binary_tree),
}


@pytest.mark.parametrize("name", CASES)
def test_the_interfaces_fixture_is_what_the_api_answers(name: str) -> None:
    answer = CASES[name]()
    path = FIXTURES / name
    if os.environ.get("FUSEBOX_WRITE_FIXTURES"):
        path.write_text(json.dumps(answer, indent=1, ensure_ascii=False) + "\n")
    assert path.exists(), f"{name} is missing: run `make fixtures`"
    assert json.loads(path.read_text()) == answer, f"{name} is out of date: run `make fixtures`"
