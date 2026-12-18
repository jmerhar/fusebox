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
from test_topology import D, Installation, N, P, R

from fusebox.api.routers.diagram import diagram_out
from fusebox.diagram import layout
from fusebox.topology import Ref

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


def sample_site() -> Installation:
    """The interface's sample site (``DIAGRAM_SITE`` in ``diagram-testing.ts``), under its ids:
    grid → backup unit (a battery connected into it) → RCD 1 in the Hall, fed by cable with L1
    and L3 crossed → two circuits; a breaker and a generator connected to nothing."""
    s = Installation()
    s.panels += [P(1, 0), P(2, 1, "module")]
    s.rows += [R(10, 1, 0, 12), R(11, 1, 1, 8)]
    s.nodes += [
        N(30, "grid", name="Grid"),
        N(31, "backup_unit", name="Backup box", supply_node_id=30),
        N(32, "battery", supply_node_id=31),
        N(33, "generator"),
    ]
    crossed = {"L1": "L3", "L2": "L2", "L3": "L1"}
    s.devices += [
        D(20, 10, 0, "rcd", span=2, poles=4, supply_node_id=31, supply_phase_map=crossed),
        D(21, 10, 2, "breaker", name="Kitchen", phase="L1", supply_device_id=20),
        D(22, 10, 3, "breaker", name="Hob", label="Hob", supply_device_id=20),
        D(23, 11, 0, "breaker", name="Spare"),
    ]
    return s


def diagram_of(site: Callable[[], Installation]) -> Callable[[], dict[str, Any]]:
    """The API's answer for the diagram of ``site``."""
    return lambda: diagram_out(layout(site().topology())).model_dump(mode="json")


def sample_answer() -> dict[str, Any]:
    """The sample site's diagram, and the derived values its devices and nodes carry in the
    site's answer that the diagram's interface reads."""
    t = sample_site().topology()
    derived: dict[str, dict[str, Any]] = {}
    for ref in [
        *(("device", ident) for ident in t.devices),
        *(("node", ident) for ident in t.nodes),
    ]:
        values = {
            "group_colour": t.colour(ref),
            "backed_up": t.backed_up(ref),
            "second_source": t.second_source(ref),
        }
        if ref[0] == "device":
            values |= {
                "display_label": t.label(ref[1]),
                "printed_phase": t.printed_phase(ref[1]),
                "site_phase": t.site_phase(ref[1]),
            }
        derived[key(ref)] = values
    return {"diagram": diagram_of(sample_site)(), "derived": derived}


def key(ref: Ref) -> str:
    """An element's key as the interface writes it: "device:20"."""
    return f"{ref[0]}:{ref[1]}"


#: Each fixture's file name, and the answer it stands for.
CASES: dict[str, Callable[[], Any]] = {
    "binary-tree-diagram.json": diagram_of(binary_tree),
    "sample-site.json": sample_answer,
}


@pytest.mark.parametrize("name", CASES)
def test_the_interfaces_fixture_is_what_the_api_answers(name: str) -> None:
    answer = CASES[name]()
    path = FIXTURES / name
    if os.environ.get("FUSEBOX_WRITE_FIXTURES"):
        path.write_text(json.dumps(answer, indent=1, ensure_ascii=False) + "\n")
    assert path.exists(), f"{name} is missing: run `make fixtures`"
    assert json.loads(path.read_text()) == answer, f"{name} is out of date: run `make fixtures`"
