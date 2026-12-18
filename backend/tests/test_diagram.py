"""The wiring diagram's layout, and the shape of the supply graph it is drawn from.

The farmhouse (from test_topology.py) is shaped like a real installation with made-up names;
random sites, made from a seed, check what has to hold for any site: nothing drawn on top of
anything else, every element once, the shading over exactly what is backed up.
"""

from __future__ import annotations

import random
from dataclasses import replace
from itertools import combinations, pairwise

import pytest
from helpers import Builder, ok, refused
from test_topology import D, Farmhouse, Installation, N, dev, node
from test_topology import farmhouse as farmhouse  # the fixture, shared

from fusebox import diagram as diagram_module
from fusebox.diagram import (
    BOX_HEIGHT,
    BOX_WIDTH,
    CHAR_WIDTH,
    INDENT,
    LABEL_CLEARANCE,
    LABEL_FONT,
    LABEL_LINE,
    LABEL_OFFSET,
    MARGIN,
    PAD,
    STACK,
    TOP,
    Diagram,
    Grid,
    Rect,
    cells,
    layout,
)
from fusebox.topology import Ref, Topology

#: Every element of the farmhouse that is a node; everything else in its ids is a device.
FARMHOUSE_NODES = {"grid", "meter", "backup", "inverter", "battery", "micro"}
#: The farmhouse's panels, which are not elements.
FARMHOUSE_PANELS = {"hall", "utility", "annex"}
CROSSED = {"L1": "L3", "L2": "L2", "L3": "L1"}
ROTATED = {"L1": "L2", "L2": "L3", "L3": "L1"}


def elements(farmhouse: Farmhouse) -> dict[str, Ref]:
    """The farmhouse's devices and nodes by name."""
    return {
        name: ("node", ident) if name in FARMHOUSE_NODES else ("device", ident)
        for name, ident in farmhouse.ids.items()
        if name not in FARMHOUSE_PANELS
    }


def every(topology: Topology) -> list[Ref]:
    """Every device and node of a site."""
    return [
        *(("device", ident) for ident in topology.devices),
        *(("node", ident) for ident in topology.nodes),
    ]


def boxes(diagram: Diagram) -> dict[Ref, Rect]:
    """Each drawn element's box."""
    return {box.ref: box.rect for box in diagram.boxes}


def overlap(a: Rect, b: Rect) -> bool:
    """Whether two rectangles share any area (touching edges do not count)."""
    return (
        a.x < b.x + b.width
        and b.x < a.x + a.width
        and a.y < b.y + b.height
        and b.y < a.y + a.height
    )


def contains(outer: Rect, inner: Rect) -> bool:
    """Whether ``inner`` lies wholly inside ``outer``."""
    return (
        outer.x <= inner.x
        and outer.y <= inner.y
        and inner.x + inner.width <= outer.x + outer.width
        and inner.y + inner.height <= outer.y + outer.height
    )


def enters(segment: tuple[tuple[float, float], tuple[float, float]], rect: Rect) -> bool:
    """Whether an upright or level segment passes through the inside of ``rect`` (running along
    or ending on its edge does not count)."""
    (x1, y1), (x2, y2) = segment
    assert x1 == x2 or y1 == y2, "lines run upright or level"
    left, right = sorted((x1, x2))
    top, bottom = sorted((y1, y2))
    inside_x = (
        left < rect.x + rect.width and rect.x < right
        if x1 != x2
        else rect.x < x1 < rect.x + rect.width
    )
    inside_y = (
        top < rect.y + rect.height and rect.y < bottom
        if y1 != y2
        else rect.y < y1 < rect.y + rect.height
    )
    return inside_x and inside_y


def problems(topology: Topology, diagram: Diagram) -> list[str]:
    """Everything wrong with a diagram of ``topology``: what must hold for any site."""
    found: list[str] = []
    drawn = boxes(diagram)
    listed = [box.ref for box in diagram.boxes] + list(diagram.unconnected)
    if sorted(listed) != sorted(every(topology)):
        found.append("not every element exactly once")
    for (a, ra), (b, rb) in combinations(drawn.items(), 2):
        if overlap(ra, rb):
            found.append(f"{a} overlaps {b}")
    labels = [edge.label for edge in diagram.edges if edge.label]
    for label in labels:
        found += [f"a label overlaps {ref}" for ref, rect in drawn.items() if overlap(label, rect)]
    for a, b in combinations(labels, 2):
        if overlap(a, b):
            found.append("two labels overlap")
    for label in labels:
        if not (label.x >= 0 and label.x + label.width <= diagram.width):
            found.append("a label is outside the drawing")
        if not (label.y >= 0 and label.y + label.height <= diagram.height):
            found.append("a label is outside the drawing")
    for edge in diagram.edges:
        for segment in pairwise(edge.points):
            found += [
                f"{edge.child}'s line crosses {ref}"
                for ref, rect in drawn.items()
                if enters(segment, rect)
            ]
            found += [
                f"{edge.child}'s line crosses a label" for label in labels if enters(segment, label)
            ]
    if {(edge.child, edge.parent) for edge in diagram.edges} != {
        (ref, topology.parent(ref)) for ref in drawn if topology.parent(ref) is not None
    }:
        found.append("the lines are not the supply links")
    for ref, rect in drawn.items():
        if (rect.y - TOP) % STACK:
            found.append(f"{ref} is off the grid every box's top lies on")
        shaded = any(contains(region.rect, rect) for region in diagram.regions)
        if shaded != topology.backed_up(ref):
            found.append(f"{ref} is {'' if shaded else 'not '}shaded")
        if any(
            overlap(region.rect, rect) and not contains(region.rect, rect)
            for region in diagram.regions
        ):
            found.append(f"{ref} is half shaded")
        if not (rect.x >= 0 and rect.x + rect.width <= diagram.width - MARGIN):
            found.append(f"{ref} is outside the drawing")
        if not (rect.y >= 0 and rect.y + rect.height <= diagram.height - MARGIN):
            found.append(f"{ref} is outside the drawing")
    return found


def renumbered(site: Installation, seed: int) -> tuple[Installation, dict[Ref, Ref]]:
    """The same site with its devices and nodes given other ids and listed in another order, as
    if made in another order; and each old element's new reference."""
    rng = random.Random(seed)
    devices = {
        d.id: new
        for d, new in zip(site.devices, rng.sample(range(100, 999), len(site.devices)), strict=True)
    }
    nodes = {
        n.id: new
        for n, new in zip(site.nodes, rng.sample(range(100, 999), len(site.nodes)), strict=True)
    }

    def relinked(item: D | N, ident: int) -> D | N:
        """``item`` under the id ``ident``, linked to its supply's new id."""
        return replace(
            item,
            id=ident,
            supply_device_id=devices.get(item.supply_device_id),
            supply_node_id=nodes.get(item.supply_node_id),
        )

    moved = Installation(
        list(site.phase_names),
        rng.sample(site.panels, len(site.panels)),
        rng.sample(site.rows, len(site.rows)),
        rng.sample([relinked(d, devices[d.id]) for d in site.devices], len(site.devices)),
        rng.sample([relinked(n, nodes[n.id]) for n in site.nodes], len(site.nodes)),
    )
    mapping: dict[Ref, Ref] = {("device", old): ("device", new) for old, new in devices.items()}
    mapping |= {("node", old): ("node", new) for old, new in nodes.items()}
    return moved, mapping


#: Phase names as long as a site may give them, and wide ones.
LONG_PHASES = ["Brown/Black/Grey", "Phase 1 brown", "ブラウン相"]


def random_site(seed: int, phases: list[str] | None = None) -> Installation:
    """A made-up site grown at random from a grid connection: devices and nodes of every kind,
    fed from anything already there, some links crossing phases, and a few things connected to
    nothing or to each other in a loop; its phases named ``phases`` (L1–L3 by default)."""
    rng = random.Random(seed)
    s = Installation()
    if phases:
        s.phase_names = list(phases)
        names = dict(zip(["L1", "L2", "L3"], phases, strict=True))
        rotated = {names[own]: names[supply] for own, supply in ROTATED.items()}
        crossed = {names[own]: names[supply] for own, supply in CROSSED.items()}
    else:
        rotated, crossed = ROTATED, CROSSED
    rows = [s.row(s.panel(), 200) for _ in range(rng.randint(1, 3))]
    used = dict.fromkeys(rows, 0)
    grown: list[Ref] = [node(s.node("grid", name="Grid"))]
    for _ in range(rng.randint(3, 45)):
        parent = rng.choice(grown)
        supply = (
            {"supply_device_id": parent[1]}
            if parent[0] == "device"
            else {"supply_node_id": parent[1]}
        )
        if rng.random() < 0.08:
            supply["supply_phase_map"] = rng.choice([rotated, crossed])
        if rng.random() < 0.3:
            kind = rng.choice(
                [
                    "meter",
                    "backup_unit",
                    "switch",
                    "inverter",
                    "battery",
                    "microinverters",
                    "generator",
                ]
            )
            grown.append(node(s.node(kind, name=f"N{len(grown)}", **supply)))
        else:
            row = rng.choice(rows)
            kind = rng.choice(["breaker", "breaker", "rcd", "rcbo", "spd", "isolator"])
            grown.append(dev(s.device(row, used[row], kind, **supply)))
            used[row] += 1
    if rng.random() < 0.5:
        s.device(rows[0], used[rows[0]], "breaker")
        s.node("inverter", supply_node_id=s.node("switch", name="Loose"))
    if rng.random() < 0.3:
        first = s.node("switch", name="Loop A", supply_node_id=len(s.nodes) + 2)
        s.node("switch", name="Loop B", supply_node_id=first)
    return s


class TestTheFarmhouse:
    def test_every_device_and_node_is_drawn_exactly_once(self, farmhouse: Farmhouse) -> None:
        t = farmhouse.site.topology()
        diagram = layout(t)

        assert sorted(box.ref for box in diagram.boxes) == sorted(every(t))
        assert len(diagram.boxes) == len(elements(farmhouse))
        assert diagram.unconnected == ()
        assert problems(t, diagram) == []

    def test_the_lines_follow_the_supply_links(self, farmhouse: Farmhouse) -> None:
        t, e = farmhouse.site.topology(), elements(farmhouse)
        diagram = layout(t)
        drawn = boxes(diagram)

        links = {(edge.parent, edge.child) for edge in diagram.edges}
        assert (e["meter"], e["main"]) in links
        assert (e["main"], e["backup"]) in links
        assert (e["backup"], e["house"]) in links
        assert (e["annex_switch"], e["annex_main"]) in links
        assert len(links) == len(diagram.edges) == len(e) - 1
        for edge in diagram.edges:
            start, end = edge.points[0], edge.points[-1]
            assert on_edge(start, drawn[edge.parent]), edge
            assert on_edge(end, drawn[edge.child]), edge

    def test_the_supply_runs_top_down_from_the_grid(self, farmhouse: Farmhouse) -> None:
        e = elements(farmhouse)
        drawn = boxes(layout(farmhouse.site.topology()))

        chain = [
            "grid",
            "meter",
            "main",
            "backup",
            "house",
            "annex_switch",
            "annex_main",
            "annex_rcd",
        ]
        tops = [drawn[e[name]].y for name in chain]
        assert tops == sorted(tops) and len(set(tops)) == len(tops)
        assert drawn[e["grid"]].y == min(rect.y for rect in drawn.values())
        # The four RCDs branch from the house switch on one row, in rail order.
        rcds = [drawn[e[f"rcd{n}"]] for n in (1, 2, 3, 4)]
        assert len({rect.y for rect in rcds}) == 1
        assert [rect.x for rect in rcds] == sorted(rect.x for rect in rcds)
        # Their circuits hang beneath them, one under another.
        kitchen, oven, hob = (drawn[e[name]] for name in ("kitchen", "oven", "hob"))
        assert kitchen.x == oven.x == hob.x
        assert kitchen.y < oven.y < hob.y
        assert kitchen.y > rcds[0].y

    def test_the_sources_sit_beside_the_backup_unit(self, farmhouse: Farmhouse) -> None:
        e = elements(farmhouse)
        diagram = layout(farmhouse.site.topology())
        drawn = boxes(diagram)
        backup = drawn[e["backup"]]
        sources = [e["inverter"], e["micro"], e["battery"]]

        assert {box.placement for box in diagram.boxes if box.ref in sources} == {"beside"}
        assert {box.ref for box in diagram.boxes if box.placement == "beside"} == set(sources)
        assert all(drawn[ref].x > backup.x + backup.width for ref in sources)
        assert len({drawn[ref].x for ref in sources}) == 1
        assert min(drawn[ref].y for ref in sources) == backup.y
        lines = {edge.child: edge for edge in diagram.edges}
        assert {lines[ref].kind for ref in sources} == {"source"}
        # Each joins the unit's right side, level with its middle.
        right, middle = backup.x + backup.width, backup.y + BOX_HEIGHT / 2
        assert {lines[ref].points[0] for ref in sources} == {(right, middle)}

    def test_the_crossed_feed_says_which_phases_it_crosses(self, farmhouse: Farmhouse) -> None:
        e = elements(farmhouse)
        diagram = layout(farmhouse.site.topology())
        lines = {edge.child: edge for edge in diagram.edges}

        crossed = lines[e["annex_main"]]
        assert crossed.kind == "cable"
        assert crossed.crossed == (("L1", "L3"), ("L3", "L1"))
        assert crossed.label is not None
        assert [edge.child for edge in diagram.edges if edge.crossed or edge.label] == [
            e["annex_main"]
        ]

    def test_feeds_between_places_are_cables(self, farmhouse: Farmhouse) -> None:
        e = elements(farmhouse)
        diagram = layout(farmhouse.site.topology())

        cables = {edge.child for edge in diagram.edges if edge.kind == "cable"}
        assert cables == {e[name] for name in ("meter", "main", "backup", "house", "annex_main")}

    def test_the_shading_covers_exactly_what_the_backup_unit_supplies(
        self, farmhouse: Farmhouse
    ) -> None:
        t, e = farmhouse.site.topology(), elements(farmhouse)
        diagram = layout(t)

        shaded = {
            box.ref
            for box in diagram.boxes
            if any(contains(r.rect, box.rect) for r in diagram.regions)
        }
        upstream = {e[name] for name in ("grid", "meter", "main", "spd", "backup")}
        assert shaded == set(boxes(diagram)) - upstream
        assert shaded == {ref for ref in boxes(diagram) if t.backed_up(ref)}
        assert {region.backup_unit for region in diagram.regions} == {farmhouse.backup}

    def test_the_layout_is_the_same_every_time(self, farmhouse: Farmhouse) -> None:
        assert layout(farmhouse.site.topology()) == layout(farmhouse.site.topology())

    @pytest.mark.parametrize("seed", range(5))
    def test_the_layout_does_not_depend_on_the_order_things_were_made_in(
        self, farmhouse: Farmhouse, seed: int
    ) -> None:
        before = layout(farmhouse.site.topology())
        moved, new = renumbered(farmhouse.site, seed)
        after = layout(moved.topology())

        assert [new[box.ref] for box in before.boxes] == [box.ref for box in after.boxes]
        assert [box.rect for box in before.boxes] == [box.rect for box in after.boxes]
        assert [(new[e.child], new[e.parent], e.points, e.label) for e in before.edges] == [
            (e.child, e.parent, e.points, e.label) for e in after.edges
        ]
        assert [r.rect for r in before.regions] == [r.rect for r in after.regions]
        assert (before.width, before.height) == (after.width, after.height)


def on_edge(point: tuple[float, float], rect: Rect) -> bool:
    """Whether ``point`` lies on ``rect``'s outline."""
    x, y = point
    within_x = rect.x <= x <= rect.x + rect.width
    within_y = rect.y <= y <= rect.y + rect.height
    return (within_x and y in (rect.y, rect.y + rect.height)) or (
        within_y and x in (rect.x, rect.x + rect.width)
    )


@pytest.mark.parametrize("seed", range(60))
def test_any_site_is_drawn_without_anything_on_top_of_anything_else(seed: int) -> None:
    t = random_site(seed).topology()
    diagram = layout(t)

    assert problems(t, diagram) == []
    assert diagram == layout(random_site(seed).topology())


@pytest.mark.parametrize("seed", range(40))
def test_long_phase_names_get_labels_that_overlap_nothing(seed: int) -> None:
    t = random_site(seed, LONG_PHASES).topology()
    diagram = layout(t)

    assert problems(t, diagram) == []


class TestTheCrossedPhasesLabel:
    def test_it_is_as_wide_as_its_longest_pair_and_a_line_high_for_each(self) -> None:
        s = Installation(phase_names=["Brown/Black/Grey", "Phase 1 brown", "Grey"])
        row = s.row(s.panel())
        grid = s.node("grid")
        main = s.device(row, 0, "isolator", supply_node_id=grid)
        swap = {"Brown/Black/Grey": "Phase 1 brown", "Phase 1 brown": "Brown/Black/Grey"}
        fed = s.device(s.row(s.panel()), 0, "breaker", supply_device_id=main, supply_phase_map=swap)
        diagram = layout(s.topology())
        edge = next(edge for edge in diagram.edges if edge.child == dev(fed))
        box = boxes(diagram)[dev(fed)]

        assert edge.crossed == (
            ("Brown/Black/Grey", "Phase 1 brown"),
            ("Phase 1 brown", "Brown/Black/Grey"),
        )
        label = edge.label
        assert label is not None
        # "Brown/Black/Grey→Phase 1 brown" is 30 characters of the 10 px face, 6 px each.
        assert label.width == 30 * LABEL_FONT * CHAR_WIDTH
        assert label.height == 2 * LABEL_LINE
        # Right-aligned beside the line into the box, centred in the lower half of the gap
        # above the box, under the line it branches from.
        assert label.x + label.width == box.x + box.width / 2 - LABEL_OFFSET
        gap = box.y - (boxes(diagram)[dev(main)].y + BOX_HEIGHT)
        assert label.y + label.height / 2 == box.y - gap / 4
        assert label.x >= MARGIN
        assert problems(s.topology(), diagram) == []

    def test_a_wide_label_clears_the_leaves_hung_in_the_column_before(self) -> None:
        s = Installation(phase_names=["Brown/Black/Grey", "Phase 1 brown", "Grey"])
        row = s.row(s.panel())
        grid = s.node("grid")
        main = s.device(row, 0, "isolator", supply_node_id=grid)
        rcd = s.device(row, 1, "rcd", supply_device_id=main)
        for position in range(2, 6):
            s.device(row, position, "breaker", supply_device_id=rcd)
        # Two rows further down in the next column, a feed crossing two phases: its label stands
        # in the gap the leaves hang through.
        inner = s.device(
            row, 7, "isolator", supply_device_id=s.device(row, 6, "isolator", supply_device_id=main)
        )
        swap = {"Brown/Black/Grey": "Phase 1 brown", "Phase 1 brown": "Brown/Black/Grey"}
        fed = s.device(s.row(s.panel()), 0, "rcd", supply_device_id=inner, supply_phase_map=swap)
        t = s.topology()
        diagram = layout(t)
        drawn = boxes(diagram)
        leaves = [rect for box in diagram.boxes if box.placement == "stack" for rect in [box.rect]]
        label = next(edge.label for edge in diagram.edges if edge.child == dev(fed))

        assert label is not None and len(leaves) == 4
        assert drawn[dev(fed)].x > drawn[dev(rcd)].x
        assert label.x - max(leaf.x + leaf.width for leaf in leaves) == LABEL_CLEARANCE
        assert drawn[dev(fed)].y == drawn[dev(rcd)].y + 2 * STACK * 2
        assert any(
            leaf.y < label.y + label.height and label.y < leaf.y + leaf.height for leaf in leaves
        )
        assert problems(t, diagram) == []

    def test_wide_characters_take_two_cells_emoji_more_and_marks_none(self) -> None:
        assert cells("L1→L2") == 5
        assert cells("ブラウン") == 8
        assert cells("Ŝ") == 1
        assert cells("S\u0302") == 1
        assert cells("\u2600") == 1
        # An emoji is drawn a little wider than two cells, from a colour font.
        assert cells("😀") == 2.5
        assert cells("\u2600\ufe0f") == 2.5
        assert cells("🇸🇮") == 2.5
        # What a reader sees as one emoji counts as one: a skin tone, a lone flag letter, and
        # symbols joined into one; a wide symbol of the East Asian scripts is no emoji.
        family = chr(0x1F468) + chr(0x200D) + chr(0x1F469) + chr(0x200D) + chr(0x1F467)
        assert [cells(text) for text in ("👍🏽", chr(0x1F1F8), family)] == [2.5] * 3
        assert cells(chr(0x3297)) == cells(chr(0x2630)) == 2
        # A joiner draws nothing and joins letters to nothing; a mark with no letter takes a cell.
        assert cells("a" + chr(0x200D) + "b") == 2
        assert cells(chr(0x301)) == 1

    def test_a_rotation_takes_three_lines_without_moving_the_rows_apart(self) -> None:
        s = Installation()
        grid = s.node("grid")
        rotated = s.node("switch", supply_node_id=grid, supply_phase_map=ROTATED)
        diagram = layout(s.topology())
        label = diagram.edges[0].label

        assert label is not None and label.height == 3 * LABEL_LINE
        assert boxes(diagram)[node(rotated)].y == TOP + 2 * STACK

    def test_the_rows_move_apart_when_a_label_needs_more_room(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(diagram_module, "LABEL_LINE", 20.0)
        s = Installation()
        grid = s.node("grid")
        rotated = s.node("switch", supply_node_id=grid, supply_phase_map=ROTATED)
        below = s.node("switch", supply_node_id=rotated)
        t = s.topology()
        diagram = layout(t)

        assert boxes(diagram)[node(rotated)].y == TOP + 3 * STACK
        assert boxes(diagram)[node(below)].y == TOP + 6 * STACK
        assert problems(t, diagram) == []


@pytest.mark.parametrize("seed", range(20))
def test_no_site_is_drawn_differently_for_the_order_it_was_made_in(seed: int) -> None:
    site = random_site(seed)
    before = layout(site.topology())
    moved, new = renumbered(site, seed)
    after = layout(moved.topology())

    assert [(new[b.ref], b.rect, b.placement) for b in before.boxes] == [
        (b.ref, b.rect, b.placement) for b in after.boxes
    ]
    assert [(new[e.child], e.points, e.label) for e in before.edges] == [
        (e.child, e.points, e.label) for e in after.edges
    ]
    assert [(new[node(r.backup_unit)], r.rect) for r in before.regions] == [
        (node(r.backup_unit), r.rect) for r in after.regions
    ]
    assert [new[ref] for ref in before.unconnected] == list(after.unconnected)


def test_a_chain_of_any_length_is_laid_out() -> None:
    s = Installation()
    row = s.row(s.panel(), 200)
    previous = {"supply_node_id": s.node("grid")}
    for position in range(3000):
        previous = {"supply_device_id": s.device(row, position, "isolator", **previous)}
    diagram = layout(s.topology())

    assert len(diagram.boxes) == 3001
    assert diagram.height > 2999 * 2 * STACK


def test_the_checks_catch_a_broken_drawing(farmhouse: Farmhouse) -> None:
    # The property checks above prove something only if they fail on a drawing that is wrong.
    t = farmhouse.site.topology()
    diagram = layout(t)
    first, second = diagram.boxes[0], diagram.boxes[1]
    piled = replace(diagram, boxes=(first, replace(second, rect=first.rect), *diagram.boxes[2:]))
    unshaded = replace(diagram, regions=diagram.regions[1:])
    dropped = replace(diagram, edges=diagram.edges[1:])

    assert any("overlaps" in problem for problem in problems(t, piled))
    assert any("not shaded" in problem for problem in problems(t, unshaded))
    assert "the lines are not the supply links" in problems(t, dropped)


class TestWhatIsNotDrawn:
    def test_what_does_not_reach_a_grid_connection_is_listed_apart(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        grid = s.node("grid", name="Grid")
        fed = s.device(row, 0, "isolator", supply_node_id=grid)
        loose = s.device(row, 2, "breaker")
        behind = s.device(row, 1, "breaker", supply_device_id=loose)
        switch = s.node("switch")
        source = s.node("battery", supply_node_id=switch)
        looped = s.node("switch", supply_node_id=s.node("switch", supply_node_id=len(s.nodes) + 2))
        fed_grid = s.node("grid", supply_device_id=fed)
        t = s.topology()
        diagram = layout(t)

        assert [box.ref for box in diagram.boxes] == [dev(fed), node(fed_grid), node(grid)]
        assert diagram.unconnected == (
            dev(behind),
            dev(loose),
            node(switch),
            node(looped - 1),
            node(looped),
            node(source),
        )
        assert problems(t, diagram) == []

    def test_a_site_without_a_grid_connection_lists_everything(self) -> None:
        s = Installation()
        meter = s.node("meter")
        diagram = layout(s.topology())

        assert (diagram.boxes, diagram.edges, diagram.regions) == ((), (), ())
        assert diagram.unconnected == (node(meter),)
        assert (diagram.width, diagram.height) == (MARGIN, MARGIN)
        assert not diagram.power_sources

    def test_a_power_source_is_said_to_be_there_connected_or_not(
        self, farmhouse: Farmhouse
    ) -> None:
        s = Installation()
        s.node("grid")
        assert not layout(s.topology()).power_sources
        s.node("generator")
        assert layout(s.topology()).power_sources
        assert layout(farmhouse.site.topology()).power_sources


class TestPlacement:
    def test_two_grid_connections_stand_side_by_side_by_name(self) -> None:
        s = Installation()
        second = s.node("grid", name="West")
        first = s.node("grid", name="East")
        diagram = layout(s.topology())
        drawn = boxes(diagram)

        assert drawn[node(first)].y == drawn[node(second)].y
        assert drawn[node(first)].x < drawn[node(second)].x

    def test_a_leaf_hangs_unless_it_is_a_feed_or_crosses_phases(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        other = s.row(s.panel())
        grid = s.node("grid")
        main = s.device(row, 0, "isolator", supply_node_id=grid)
        plain = s.device(row, 1, "breaker", supply_device_id=main)
        crossed = s.device(row, 2, "breaker", supply_device_id=main, supply_phase_map=ROTATED)
        elsewhere = s.device(other, 0, "breaker", supply_device_id=main)
        equipment = s.node("other", supply_device_id=main)
        diagram = layout(s.topology())
        placed = {box.ref: box.placement for box in diagram.boxes}

        assert placed[dev(plain)] == "stack"
        assert placed[dev(crossed)] == placed[dev(elsewhere)] == placed[node(equipment)] == "tree"
        lines = {edge.child: edge for edge in diagram.edges}
        assert lines[dev(crossed)].crossed == (("L1", "L2"), ("L2", "L3"), ("L3", "L1"))
        assert lines[dev(crossed)].kind == "wire"
        assert lines[dev(elsewhere)].kind == "cable"

    def test_a_source_is_beside_its_connection_only_while_it_feeds_nothing(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        grid = s.node("grid")
        generator = s.node("generator", supply_node_id=grid)
        s.device(row, 0, "breaker", supply_node_id=generator)
        battery = s.node("battery", supply_node_id=grid)
        crossed = s.node("inverter", supply_node_id=grid, supply_phase_map=CROSSED)
        diagram = layout(s.topology())
        placed = {box.ref: box.placement for box in diagram.boxes}

        assert placed[node(battery)] == "beside"
        assert placed[node(generator)] == placed[node(crossed)] == "tree"
        assert {edge.kind for edge in diagram.edges if edge.child[0] == "node"} == {"source"}
        assert problems(s.topology(), diagram) == []

    def test_siblings_go_nodes_first_by_kind_then_devices_in_rail_order(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        grid = s.node("grid")
        main = s.device(row, 0, "isolator", supply_node_id=grid)
        right = s.device(row, 3, "rcd", supply_device_id=main)
        left = s.device(row, 1, "rcd", supply_device_id=main)
        s.device(row, 4, "breaker", supply_device_id=right)
        s.device(row, 2, "breaker", supply_device_id=left)
        switch = s.node("switch", supply_device_id=main)
        backup = s.node("backup_unit", supply_device_id=main)
        drawn = boxes(layout(s.topology()))

        order = sorted(
            [node(switch), node(backup), dev(left), dev(right)], key=lambda ref: drawn[ref].x
        )
        assert order == [node(backup), node(switch), dev(left), dev(right)]


class TestTheShading:
    def test_a_region_over_what_hangs_below_and_one_over_the_units_own_sources(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        unit = s.node("backup_unit", supply_node_id=s.node("grid"))
        own = s.node("battery", name="Own", supply_node_id=unit)
        main = s.device(row, 0, "isolator", supply_node_id=unit)
        circuit = s.device(row, 1, "breaker", supply_device_id=main)
        deeper = s.node("battery", name="Deeper", supply_device_id=main)
        t = s.topology()
        diagram = layout(t)
        drawn = boxes(diagram)

        def padded(*refs: Ref) -> Rect:
            """The rectangle around these boxes, ``PAD`` further out on every side."""
            rects = [drawn[ref] for ref in refs]
            left, top = min(r.x for r in rects), min(r.y for r in rects)
            right = max(r.x + r.width for r in rects)
            bottom = max(r.y + r.height for r in rects)
            return Rect(left - PAD, top - PAD, right - left + 2 * PAD, bottom - top + 2 * PAD)

        placed = {box.ref: box.placement for box in diagram.boxes}
        assert placed[node(own)] == placed[node(deeper)] == "beside"
        # A source beside something behind the unit is shaded with what hangs below it, not
        # with the sources connected into the unit itself.
        assert [(r.backup_unit, r.rect) for r in diagram.regions] == [
            (unit, padded(dev(main), dev(circuit), node(deeper))),
            (unit, padded(node(own))),
        ]
        assert problems(t, diagram) == []


class TestTheGraphsShape:
    def test_children_list_nodes_by_id_whatever_order_they_come_in(self) -> None:
        s = Installation()
        grid = s.node("grid")
        first, second, third = (s.node("switch", supply_node_id=grid) for _ in range(3))
        s.nodes.reverse()

        assert s.topology().children(node(grid)) == [node(first), node(second), node(third)]

    def test_children_are_devices_in_rail_order_then_nodes(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        assert t.children(dev(f.house)) == [
            dev(f.rcd1), dev(f.rcd2), dev(f.rcd3), dev(f.rcd4), dev(f.charger), dev(f.annex_switch),
        ]  # fmt: skip
        assert t.children(node(f.backup)) == [
            dev(f.house), node(f.inverter), node(f.battery), node(f.micro),
        ]  # fmt: skip
        assert t.children(dev(f.kitchen)) == []

    def test_a_feed_is_a_link_between_places(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        assert t.is_feed(node(f.meter))  # node to node
        assert t.is_feed(dev(f.main))  # node to device
        assert t.is_feed(node(f.backup))  # device to node
        assert t.is_feed(dev(f.annex_main))  # between panels
        assert not t.is_feed(dev(f.annex_switch))  # inside a panel
        assert not t.is_feed(node(f.grid))  # no supply

    def test_crossed_phases_name_each_phase_the_map_moves(self, farmhouse: Farmhouse) -> None:
        s = Installation()
        row = s.row(s.panel())
        feeder = s.device(row, 0, "isolator")
        rotated = s.device(row, 1, "breaker", supply_device_id=feeder, supply_phase_map=ROTATED)
        same = s.device(row, 2, "breaker", supply_device_id=feeder, supply_phase_map={"L1": "L1"})
        short = s.device(row, 3, "breaker", supply_device_id=feeder, supply_phase_map={"L3": "L2"})
        unfed = s.device(row, 4, "breaker", supply_phase_map=ROTATED)
        t = s.topology()

        assert t.crossed_phases(dev(rotated)) == [("L1", "L2"), ("L2", "L3"), ("L3", "L1")]
        assert t.crossed_phases(dev(short)) == [("L3", "L2")]
        assert t.crossed_phases(dev(same)) == []
        assert t.crossed_phases(dev(feeder)) == []
        assert t.crossed_phases(dev(unfed)) == []
        assert farmhouse.site.topology().crossed_phases(dev(farmhouse.annex_main)) == [
            ("L1", "L3"),
            ("L3", "L1"),
        ]


class TestTheApi:
    async def test_the_diagram_of_a_site_built_through_the_api(self, client, user) -> None:
        site = await Builder.new(client)
        hall = await site.panel("Hall")
        annex = await site.panel("Annex")
        row = (await site.row(hall["id"]))["id"]
        annex_row = (await site.row(annex["id"]))["id"]
        grid = await site.node("grid", name="Grid")
        backup = await site.node("backup_unit", supply_node_id=grid["id"])
        battery = await site.node("battery", supply_node_id=backup["id"])
        main = await site.device(row, 0, "isolator", span=2, supply_node_id=backup["id"])
        rcd = await site.device(row, 2, "rcd", span=2, supply_device_id=main["id"])
        kitchen = await site.device(row, 4, supply_device_id=rcd["id"], name="Kitchen")
        shed = await site.device(
            annex_row,
            0,
            supply_device_id=rcd["id"],
            supply_phase_map={"L1": "L3", "L2": "L1", "L3": "L2"},
        )
        loose = await site.device(row, 6)

        diagram = await ok(client.get(f"/api/sites/{site.site_id}/diagram"))

        drawn = {(box["ref"]["type"], box["ref"]["id"]): box for box in diagram["boxes"]}
        assert set(drawn) == {
            ("node", grid["id"]), ("node", backup["id"]), ("node", battery["id"]),
            ("device", main["id"]), ("device", rcd["id"]),
            ("device", kitchen["id"]), ("device", shed["id"]),
        }  # fmt: skip
        assert drawn[("node", battery["id"])]["placement"] == "beside"
        assert drawn[("device", kitchen["id"])]["placement"] == "stack"
        assert diagram["unconnected"] == [{"type": "device", "id": loose["id"]}]
        lines = {
            edge["child"]["id"]: edge
            for edge in diagram["edges"]
            if edge["child"]["type"] == "device"
        }
        assert lines[shed["id"]]["kind"] == "cable"
        assert lines[shed["id"]]["parent"] == {"type": "device", "id": rcd["id"]}
        assert lines[shed["id"]]["crossed"] == [
            {"own": "L1", "supply": "L3"},
            {"own": "L2", "supply": "L1"},
            {"own": "L3", "supply": "L2"},
        ]
        assert set(lines[shed["id"]]["label"]) == {"x", "y", "width", "height"}
        assert lines[kitchen["id"]]["crossed"] == [] and lines[kitchen["id"]]["label"] is None
        assert all(
            set(point) == {"x", "y"} for edge in diagram["edges"] for point in edge["points"]
        )
        assert [region["backup_unit_id"] for region in diagram["regions"]] == [backup["id"]] * 2
        assert diagram["power_sources"] is True
        assert diagram["width"] > 0 and diagram["height"] > 0

    async def test_a_site_that_is_not_there(self, client, user) -> None:
        await refused(client.get("/api/sites/99/diagram"), 404, "not_found")


def test_the_grid_leaves_a_phase_label_of_any_size_its_room() -> None:
    # Labels of every size in steps finer than a line: each fits, with its clearance, in the
    # lower half of the gap between rows, and clears a leaf hung in the column before.
    for tenth in range(0, 4000, 7):
        width = height = tenth / 10
        grid = Grid.around([(width, height)])
        assert grid.gap / 2 >= height + 2 * LABEL_CLEARANCE, height
        assert grid.row % STACK == 0
        clear = grid.slot - BOX_WIDTH / 2 - INDENT - (LABEL_OFFSET + width + LABEL_CLEARANCE)
        assert clear >= -1e-9, width
