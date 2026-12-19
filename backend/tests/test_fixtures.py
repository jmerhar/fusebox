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
from fusebox.api.views import derived, panel_derived
from fusebox.diagram import cells, layout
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
    s.panels += [P(1, cupboard_id=1), P(2, "module", cupboard_id=2)]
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
    """The sample site's diagram, and the values the site's answer derives for its devices,
    nodes, panels and cupboards, as the API names them."""
    t = sample_site().topology()
    refs: list[Ref] = [
        *(("device", ident) for ident in t.devices),
        *(("node", ident) for ident in t.nodes),
    ]
    return {
        "diagram": diagram_of(sample_site)(),
        "derived": {key(ref): derived(t, ref) for ref in refs},
        "panels": {str(ident): panel_derived(t, ident) for ident in t.panels},
        "cupboards": [
            {
                "panel_ids": ids,
                "needs_warning": t.cupboard_needs_warning(ids),
                "warning_sources": t.cupboard_warning_sources(ids),
                "backup_sourced": t.cupboard_backup_sourced(ids),
            }
            for ids in t.cupboard_panels().values()
        ],
    }


def key(ref: Ref) -> str:
    """An element's key as the interface writes it: "device:20"."""
    return f"{ref[0]}:{ref[1]}"


#: Text the backend and the interface must count the same cells of (``diagram.cells``, and
#: ``textWidth`` in ``diagram.ts``): letters with and without marks, each wide range at its
#: edges and just past them, emoji with and without the selector, skin tones, flags, tags and
#: joined symbols, and characters that draw nothing.
CELL_TEXTS = [
    *("L1→L2", "abc", "Ψ", "Ж", "ブラウン", "中文", "한국", "ｱ", "Ａ"),
    *map(
        chr,
        [
            *(0x1100, 0x115F, 0x2329, 0x2630, 0x268F, 0x2E80, 0x303E, 0x303F, 0x3041, 0x3247),
            *(0x3248, 0x3250, 0xA4C6, 0xA960, 0xA97C, 0xAC00, 0xD7A3, 0xF900, 0xFAD9, 0xFE10),
            *(0xFE19, 0xFE30, 0xFE6B, 0xFF01, 0xFF60, 0xFF61, 0xFFE0, 0xFFE6, 0x16FE0, 0x1B000),
            *(0x1B2FB, 0x1D300, 0x1D376, 0x20000, 0x323AF, 0x231A, 0x25FD, 0x2600, 0x2614),
            *(0x2B55, 0x1F004, 0x1F0CF, 0x1F18E, 0x1F1E6, 0x1F201, 0x1F202, 0x1F265, 0x1F321),
            *(0x1F600, 0x1F3FD, 0x0301, 0x0903, 0x200D, 0x200C, 0x00AD, 0x2028),
        ],
    ),
    *(
        "".join(map(chr, points))
        for points in [
            (0x53, 0x302),  # S and a combining circumflex
            (0x65, 0x301, 0x301),
            (0x301, 0x61),  # a mark before any letter
            (0x2600, 0xFE0F),  # the sun as an emoji
            (0x1F44D, 0x1F3FD),  # thumbs up with a skin tone
            (0x1F1F8, 0x1F1EE),  # a flag
            (0x1F1F8, 0x1F1EE, 0x1F1F8),  # a flag and half of one
            (0x1F468, 0x200D, 0x1F469, 0x200D, 0x1F467),  # a family
            (0x1F469, 0x200D, 0x2764, 0xFE0F, 0x200D, 0x1F468),  # a couple
            (0x31, 0xFE0F, 0x20E3),  # a keycap
            (0x1F3F4, 0xE0067, 0xE0062, 0xE0065, 0xE006E, 0xE0067, 0xE007F),  # England's flag
            (0x61, 0x200D, 0x62),  # a joiner between letters, which joins nothing
        ]
    ),
]

#: Each fixture's file name, and the answer it stands for.
CASES: dict[str, Callable[[], Any]] = {
    "binary-tree-diagram.json": diagram_of(binary_tree),
    "sample-site.json": sample_answer,
    "text-cells.json": lambda: [[text, cells(text)] for text in CELL_TEXTS],
}


@pytest.mark.parametrize("name", CASES)
def test_the_interfaces_fixture_is_what_the_api_answers(name: str) -> None:
    answer = CASES[name]()
    path = FIXTURES / name
    if os.environ.get("FUSEBOX_WRITE_FIXTURES"):
        path.write_text(json.dumps(answer, indent=1, ensure_ascii=False) + "\n")
    assert path.exists(), f"{name} is missing: run `make fixtures`"
    assert json.loads(path.read_text()) == answer, f"{name} is out of date: run `make fixtures`"
