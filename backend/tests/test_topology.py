"""The values derived from a site's layout and supply graph.

``Installation`` builds a site in memory, without a database, the way ``topology`` reads one.
``farmhouse`` mirrors a real kind of installation with made-up names: a grid connection and
meter, a main switch in one panel, a backup unit with solar and a battery behind it, a house
supply switch feeding four RCDs in a second panel, and an annex panel fed with two phases crossed.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import pytest

from fusebox.api.views import derived, panel_derived
from fusebox.diagram import layout
from fusebox.topology import PALETTE, RCBO_COLOUR, Topology


@dataclass
class P:
    """A panel."""

    id: int
    numbering: str = "sequential"
    cupboard_id: int = 0


@dataclass
class R:
    """A row."""

    id: int
    panel_id: int
    position: int
    modules: int


@dataclass
class D:
    """A device."""

    id: int
    row_id: int
    position: int
    kind: str
    name: str = ""
    span: int = 1
    poles: int = 1
    label: str | None = None
    phase: str | None = None
    colour: str | None = None
    supply_device_id: int | None = None
    supply_node_id: int | None = None
    supply_phase_map: dict[str, str] | None = None


@dataclass
class N:
    """A node."""

    id: int
    kind: str
    name: str = ""
    supply_device_id: int | None = None
    supply_node_id: int | None = None
    supply_phase_map: dict[str, str] | None = None


@dataclass
class Installation:
    """A site under construction: each ``add`` hands out the next id of its kind."""

    phase_names: list[str] = field(default_factory=lambda: ["L1", "L2", "L3"])
    panels: list[P] = field(default_factory=list)
    rows: list[R] = field(default_factory=list)
    devices: list[D] = field(default_factory=list)
    nodes: list[N] = field(default_factory=list)

    cupboards: dict[str, int] = field(default_factory=dict)

    def panel(self, numbering: str = "sequential", cupboard: str = "") -> int:
        """Add a panel after the others, in the cupboard of that name, which is made the first
        time it is named; without a name, in a cupboard of its own."""
        ident = len(self.panels) + 1
        key = cupboard or f"panel {ident}"
        cupboard_id = self.cupboards.setdefault(key, len(self.cupboards) + 1)
        self.panels.append(P(ident, numbering, cupboard_id))
        return ident

    def ordered_panels(self) -> list[P]:
        """The panels as the site orders them: cupboard by cupboard, in the order cupboards were
        made, and in the order they were added within each."""
        return sorted(self.panels, key=lambda panel: panel.cupboard_id)

    def row(self, panel_id: int, modules: int = 12) -> int:
        """Add a row under the panel's others."""
        position = sum(1 for row in self.rows if row.panel_id == panel_id)
        self.rows.append(R(len(self.rows) + 1, panel_id, position, modules))
        return self.rows[-1].id

    def device(self, row_id: int, position: int, kind: str, **fields: Any) -> int:
        """Add a device on a row."""
        self.devices.append(D(len(self.devices) + 1, row_id, position, kind, **fields))
        return self.devices[-1].id

    def node(self, kind: str, **fields: Any) -> int:
        """Add a supply node."""
        self.nodes.append(N(len(self.nodes) + 1, kind, **fields))
        return self.nodes[-1].id

    def topology(self) -> Topology:
        """The derived values of the site as built so far."""
        return Topology(
            self.phase_names, self.ordered_panels(), self.rows, self.devices, self.nodes
        )


def dev(ident: int) -> tuple[str, int]:
    """A device's reference."""
    return ("device", ident)


def node(ident: int) -> tuple[str, int]:
    """A node's reference."""
    return ("node", ident)


@dataclass
class Farmhouse:
    """The installation and the ids of what the tests look at."""

    site: Installation
    ids: dict[str, int]

    def __getattr__(self, name: str) -> int:
        """An id by its name in ``ids``: ``farmhouse.kitchen``."""
        try:
            return self.ids[name]
        except KeyError:
            raise AttributeError(name) from None


@pytest.fixture
def farmhouse() -> Farmhouse:
    """A made-up house in the shape of a real one.

    Grid → meter → main switch (in "Hall", bottom row) → backup unit (inverter, battery and
    microinverters connected into it) → house switch (in "Utility", bottom row) → RCD 1–4 →
    their circuits; the annex switch in "Utility" is fed from the house switch too, and feeds
    the annex panel's main switch with L1 and L3 crossed; the annex RCD is fed from that, and
    the annex circuits from the RCD. The annex numbers by module position.
    """
    s = Installation()
    ids: dict[str, int] = {}
    ids["grid"] = s.node("grid", name="Grid")
    ids["meter"] = s.node("meter", name="Meter", supply_node_id=ids["grid"])

    hall = s.panel()
    hall_top = s.row(hall, 8)
    hall_bottom = s.row(hall, 8)
    ids["hall"] = hall
    ids["main"] = s.device(
        hall_bottom, 0, "isolator", name="Main switch", span=4, phase="3-phase",
        supply_node_id=ids["meter"],
    )  # fmt: skip
    ids["spd"] = s.device(hall_top, 0, "spd", name="Surge", span=4, supply_device_id=ids["main"])

    ids["backup"] = s.node("backup_unit", name="Backup", supply_device_id=ids["main"])
    ids["inverter"] = s.node("inverter", supply_node_id=ids["backup"])
    ids["battery"] = s.node("battery", supply_node_id=ids["backup"])
    ids["micro"] = s.node("microinverters", supply_node_id=ids["backup"])

    utility = s.panel()
    ids["utility"] = utility
    top = s.row(utility, 18)
    middle = s.row(utility, 18)
    bottom = s.row(utility, 12)
    ids["house"] = s.device(
        bottom, 0, "isolator", name="House", span=4, phase="3-phase", supply_node_id=ids["backup"]
    )
    ids["annex_switch"] = s.device(
        bottom, 4, "isolator", name="Annex", span=4, phase="3-phase",
        supply_device_id=ids["house"],
    )  # fmt: skip
    feed = {"supply_device_id": ids["house"]}
    ids["rcd1"] = s.device(top, 0, "rcd", span=4, phase="3-phase", **feed)
    behind_1 = {"supply_device_id": ids["rcd1"]}
    ids["kitchen"] = s.device(top, 4, "breaker", name="Kitchen", phase="L1", **behind_1)
    ids["oven"] = s.device(top, 5, "breaker", name="Oven", phase="L2", **behind_1)
    ids["hob"] = s.device(top, 6, "breaker", name="Hob", phase="L3", **behind_1)
    ids["rcd2"] = s.device(top, 8, "rcd", span=2, phase="L3", **feed)
    ids["lights"] = s.device(top, 10, "breaker", name="Lights", supply_device_id=ids["rcd2"])
    ids["sockets"] = s.device(top, 11, "breaker", name="Sockets", supply_device_id=ids["rcd2"])
    ids["rcd3"] = s.device(middle, 0, "rcd", span=2, phase="L1", colour="#123456", **feed)
    ids["washer"] = s.device(middle, 2, "breaker", name="Washer", supply_device_id=ids["rcd3"])
    ids["rcd4"] = s.device(middle, 4, "rcd", span=2, phase="L2", **feed)
    behind_4 = {"supply_device_id": ids["rcd4"]}
    ids["dryer"] = s.device(middle, 6, "breaker", name="Dryer", **behind_4)
    ids["charger"] = s.device(middle, 8, "rcbo", span=2, name="Charger", phase="L2", **feed)
    ids["bell"] = s.device(middle, 10, "other", name="Bell transformer", **behind_4)

    annex = s.panel("module")
    ids["annex"] = annex
    annex_top = s.row(annex, 8)
    annex_bottom = s.row(annex, 8)
    crossed = {"L1": "L3", "L2": "L2", "L3": "L1"}
    ids["annex_main"] = s.device(
        annex_top, 0, "isolator", name="Annex main", span=4, phase="3-phase",
        supply_device_id=ids["annex_switch"], supply_phase_map=crossed,
    )  # fmt: skip
    ids["annex_rcd"] = s.device(
        annex_top, 4, "rcd", span=4, phase="3-phase", supply_device_id=ids["annex_main"]
    )
    from_rcd = {"supply_device_id": ids["annex_rcd"]}
    ids["studio"] = s.device(annex_bottom, 0, "breaker", name="Studio", phase="L1", **from_rcd)
    ids["heater"] = s.device(annex_bottom, 1, "breaker", name="Heater", phase="L3", **from_rcd)
    ids["shed"] = s.device(annex_bottom, 2, "breaker", name="Shed", phase="L2", **from_rcd)
    ids["pump"] = s.device(annex_bottom, 5, "breaker", name="Pump", **from_rcd)
    return Farmhouse(s, ids)


class TestTheFarmhouse:
    def test_each_circuit_is_protected_by_its_rcd(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse
        expected = {
            f.kitchen: f.rcd1, f.oven: f.rcd1, f.hob: f.rcd1,
            f.lights: f.rcd2, f.sockets: f.rcd2,
            f.washer: f.rcd3, f.dryer: f.rcd4, f.bell: f.rcd4,
            f.charger: f.charger,
            f.studio: f.annex_rcd, f.heater: f.annex_rcd, f.shed: f.annex_rcd, f.pump: f.annex_rcd,
            f.main: None, f.house: None, f.annex_switch: None, f.rcd1: None, f.spd: None,
        }  # fmt: skip
        assert {ident: t.protecting_device(dev(ident)) for ident in expected} == expected
        assert t.protecting_device(node(f.backup)) is None

    def test_an_rcd_lists_what_it_protects_in_rail_order(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        assert t.protects(f.rcd1) == [f.kitchen, f.oven, f.hob]
        assert t.protects(f.rcd4) == [f.dryer, f.bell]
        assert t.protects(f.annex_rcd) == [f.studio, f.heater, f.shed, f.pump]
        assert t.protects(f.charger) == []
        assert t.protects(f.kitchen) == []

    def test_groups_and_their_colours(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        assert [t.group(dev(i)) for i in (f.kitchen, f.rcd1, f.charger, f.main)] == [
            f.rcd1,
            f.rcd1,
            f.charger,
            None,
        ]
        assert t.group(node(f.backup)) is None
        # RCDs take the palette in their order across the site: RCD 3 has a colour of its own,
        # but still holds its place, so RCD 4 is the fourth colour and the annex's the fifth.
        assert t.colour(dev(f.kitchen)) == t.colour(dev(f.rcd1)) == PALETTE[0]
        assert t.colour(dev(f.lights)) == PALETTE[1]
        assert t.colour(dev(f.washer)) == t.colour(dev(f.rcd3)) == "#123456"
        assert t.colour(dev(f.dryer)) == PALETTE[3]
        assert t.colour(dev(f.studio)) == PALETTE[4]
        assert t.colour(dev(f.charger)) == RCBO_COLOUR
        assert t.colour(dev(f.main)) is None
        assert t.colour(node(f.backup)) is None

    def test_the_annex_phases_follow_its_crossed_feed(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        assert [t.printed_phase(i) for i in (f.studio, f.heater, f.shed)] == ["L1", "L3", "L2"]
        assert [t.site_phase(i) for i in (f.studio, f.heater, f.shed)] == ["L3", "L1", "L2"]

    def test_a_circuit_without_a_phase_takes_a_single_phase_rcds(self, farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        assert (t.printed_phase(f.lights), t.site_phase(f.lights)) == ("L3", "L3")
        assert (t.printed_phase(f.washer), t.site_phase(f.washer)) == ("L1", "L1")
        # Behind a 3-phase RCD nothing says which phase it is on.
        assert (t.printed_phase(f.pump), t.site_phase(f.pump)) == (None, None)
        assert t.site_phase(f.annex_rcd) == "3-phase"

    def test_what_is_backed_up(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        for ident in (f.house, f.kitchen, f.charger, f.annex_switch, f.studio, f.pump):
            assert t.backed_up(dev(ident)), ident
        for ident in (f.main, f.spd):
            assert not t.backed_up(dev(ident)), ident
        assert not t.backed_up(node(f.backup))
        assert not t.backed_up(node(f.meter))

    def test_what_has_a_second_power_source_behind_it(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        assert t.second_source(node(f.backup))
        assert all(t.second_source(node(n)) for n in (f.inverter, f.battery, f.micro))
        # The sources feed back towards the grid through the backup unit, which does not cut
        # that path: the main switch and the meter have them behind them. The grid connection,
        # where the path ends, is the grid's, not a board's.
        assert t.second_source(dev(f.main))
        assert t.second_source(node(f.meter))
        assert not t.second_source(node(f.grid))
        assert t.sources(node(f.grid)) == []
        # What the backup unit supplies is isolated by its own feed, and the surge protector
        # hangs off the main switch, on neither side of the path.
        for ident in (f.house, f.kitchen, f.annex_switch, f.annex_main, f.studio, f.spd):
            assert not t.second_source(dev(ident)), ident
        assert (t.needs_warning(f.hall), t.needs_warning(f.utility), t.needs_warning(f.annex)) == (
            True,
            False,
            False,
        )

    def test_each_panels_warning_names_the_sources_behind_it(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse
        every_source = [f.inverter, f.battery, f.micro]

        assert [t.warning_sources(p) for p in (f.hall, f.utility, f.annex)] == [
            every_source,
            [],
            [],
        ]
        assert t.sources(dev(f.spd)) == []
        # The backup unit is downstream of the hall's main switch and upstream of the rest.
        assert [t.panel_backed_up(p) for p in (f.hall, f.utility, f.annex)] == [False, True, True]
        # With the grid switched off at the main switch, the backup unit keeps the hall live.
        assert [t.panel_backup_sourced(p) for p in (f.hall, f.utility, f.annex)] == [
            True,
            False,
            False,
        ]

    def test_numbering_in_rail_order_and_by_module(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        circuits = [f.kitchen, f.oven, f.hob, f.lights, f.sockets, f.washer, f.dryer, f.charger]
        assert [t.number(i) for i in circuits] == ["1", "2", "3", "4", "5", "6", "7", "8"]
        assert [t.number(i) for i in (f.rcd1, f.rcd2, f.rcd3, f.rcd4)] == [
            "RCD 1",
            "RCD 2",
            "RCD 3",
            "RCD 4",
        ]
        # The annex's second row starts after the first row's 8 modules.
        assert [t.number(i) for i in (f.studio, f.heater, f.shed, f.pump)] == [
            "9",
            "10",
            "11",
            "14",
        ]
        assert t.number(f.annex_rcd) == "RCD 1"
        # Isolators, surge protectors and the like take a letter for their kind, each letter
        # counting on in rail order within its cupboard; "other" goes by its name.
        assert [t.number(i) for i in (f.main, f.spd, f.house, f.annex_switch, f.annex_main)] == [
            "Q1",
            "F1",
            "Q1",
            "Q2",
            "Q1",
        ]
        assert t.number(f.bell) is None

    def test_a_label_is_typed_or_numbered_or_named(self, farmhouse: Farmhouse) -> None:
        f = farmhouse
        farmhouse.site.devices[f.oven - 1].label = "2a"
        t = farmhouse.site.topology()

        assert [t.label(i) for i in (f.kitchen, f.oven, f.rcd2, f.main, f.bell)] == [
            "1",
            "2a",
            "RCD 2",
            "Q1",
            "Bell transformer",
        ]


def test_every_designated_kind_takes_its_own_letter_in_each_cupboard() -> None:
    s = Installation()
    meter_a, meter_b = s.panel(cupboard="Meter cupboard"), s.panel(cupboard="Meter cupboard")
    shed = s.panel()
    a, b, c = s.row(meter_a), s.row(meter_b), s.row(shed)
    first = s.device(a, 0, "meter")
    terminal = s.device(a, 1, "terminal")
    spd = s.device(a, 2, "spd", span=2)
    second = s.device(b, 0, "meter")
    shed_meter = s.device(c, 0, "meter")
    t = s.topology()

    # The two panels of one cupboard count on together; another cupboard starts again.
    assert [t.number(i) for i in (first, terminal, spd, second, shed_meter)] == [
        "P1",
        "X1",
        "F1",
        "P2",
        "P1",
    ]


def test_a_source_connected_into_the_grid_connection_marks_only_itself() -> None:
    s = Installation()
    panel = s.panel()
    grid = s.node("grid")
    main = s.device(s.row(panel), 0, "isolator", span=2, supply_node_id=grid)
    battery = s.node("battery", supply_node_id=grid)
    t = s.topology()

    assert t.sources(node(battery)) == [battery]
    # The main switch is fed from the grid connection, away from the battery's path.
    assert (t.sources(dev(main)), t.needs_warning(panel)) == ([], False)
    assert not t.second_source(node(grid))


def test_a_source_in_a_sub_panel_feeds_back_through_every_board_to_the_grid() -> None:
    s = Installation()
    main, garage = s.panel(), s.panel()
    main_row, garage_row = s.row(main), s.row(garage)
    grid = s.node("grid")
    switch = s.device(main_row, 0, "isolator", span=2, supply_node_id=grid)
    rcd = s.device(main_row, 2, "rcd", span=2, supply_device_id=switch)
    sibling = s.device(main_row, 4, "breaker", supply_device_id=rcd)
    feed = s.device(main_row, 5, "breaker", supply_device_id=rcd)
    garage_main = s.device(garage_row, 0, "isolator", span=2, supply_device_id=feed)
    pv = s.device(garage_row, 2, "breaker", supply_device_id=garage_main)
    generator = s.node("generator")
    s.node("inverter", supply_device_id=pv)
    t = s.topology()

    for ident in (pv, garage_main, feed, rcd, switch):
        assert t.second_source(dev(ident)), ident
    assert not t.second_source(node(grid))
    # A circuit beside the path, with no source behind it, and a source connected into nothing.
    assert not t.second_source(dev(sibling))
    assert not t.second_source(node(generator))
    assert (t.needs_warning(main), t.needs_warning(garage)) == (True, True)


def test_a_panel_names_only_the_sources_behind_it() -> None:
    """Main panel: grid → switch → RCD → three feeds; the garage behind the first with an
    inverter in it, the shed behind the second with a battery, the barn behind the third with
    nothing. The battery is added first, so it comes first in the site's order of nodes."""
    s = Installation()
    main, garage, shed, barn = s.panel(), s.panel(), s.panel(), s.panel()
    main_row = s.row(main)
    grid = s.node("grid")
    switch = s.device(main_row, 0, "isolator", span=2, supply_node_id=grid)
    rcd = s.device(main_row, 2, "rcd", span=2, supply_device_id=switch)
    feeds = [s.device(main_row, 4 + i, "breaker", supply_device_id=rcd) for i in range(3)]
    circuits = {}
    for panel, feed in zip((garage, shed, barn), feeds, strict=True):
        circuits[panel] = s.device(s.row(panel), 0, "breaker", supply_device_id=feed)
    battery = s.node("battery", supply_device_id=circuits[shed])
    inverter = s.node("inverter", supply_device_id=circuits[garage])
    t = s.topology()

    assert t.warning_sources(main) == [battery, inverter]
    assert t.warning_sources(garage) == [inverter]
    assert t.warning_sources(shed) == [battery]
    assert t.warning_sources(barn) == []
    assert [t.needs_warning(p) for p in (main, garage, shed, barn)] == [True, True, True, False]
    # A feed carries back only the source behind it; the switch and RCD carry both.
    assert [t.sources(dev(feed)) for feed in feeds] == [[inverter], [battery], []]
    assert t.sources(dev(switch)) == [battery, inverter]
    assert not any(t.panel_backed_up(p) for p in (main, garage, shed, barn))


def test_a_panel_partly_behind_a_backup_unit_is_backed_up() -> None:
    """One panel holds the main switch, ahead of the backup unit, and the house switch behind
    it; a second panel is fed from the main switch alone."""
    s = Installation()
    hall, garage = s.panel(), s.panel()
    hall_row = s.row(hall)
    grid = s.node("grid")
    main = s.device(hall_row, 0, "isolator", span=2, supply_node_id=grid)
    backup = s.node("backup_unit", supply_device_id=main)
    house = s.device(hall_row, 2, "isolator", span=2, supply_node_id=backup)
    s.device(s.row(garage), 0, "breaker", supply_device_id=main)
    t = s.topology()

    assert (t.backed_up(dev(main)), t.backed_up(dev(house))) == (False, True)
    assert (t.panel_backed_up(hall), t.panel_backed_up(garage)) == (True, False)


def test_a_backup_unit_keeps_live_what_is_upstream_of_it_on_a_sources_path() -> None:
    """Grid → main switch, with a generator connected into it → three backup units, each
    feeding a panel: the first with nothing connected, the second with a battery in it, the
    third with solar panels connected into a breaker in its panel."""
    s = Installation()
    grid = s.node("grid")
    first = s.panel()
    main = s.device(s.row(first), 0, "isolator", span=2, supply_node_id=grid)
    generator = s.node("generator", supply_device_id=main)
    panels, backups, circuits = [], [], []
    for _ in range(3):
        panels.append(s.panel())
        backups.append(s.node("backup_unit", supply_device_id=main))
        circuits.append(s.device(s.row(panels[-1]), 0, "breaker", supply_node_id=backups[-1]))
    battery = s.node("battery", supply_node_id=backups[1])
    micro = s.node("microinverters", supply_device_id=circuits[2])
    t = s.topology()

    assert [t.panel_backed_up(p) for p in panels] == [True, True, True]
    # Only the third panel holds a source's connection point, which no backup unit keeps live.
    assert [t.warning_sources(p) for p in panels] == [[], [], [micro]]
    assert [t.panel_backup_sourced(p) for p in panels] == [False, False, False]
    # The main switch is on every source's path, two of them through a backup unit.
    assert t.warning_sources(first) == [generator, battery, micro]
    assert t.panel_backup_sourced(first)


def test_a_board_supplied_by_a_backup_unit_is_isolated_by_its_own_feed() -> None:
    """A meter cupboard of two enclosures: grid → meter → main switch → backup unit (an
    inverter and a battery connected into it) → house switch → an RCD and its circuit, and the
    studio's feed. The studio, a cupboard of its own, is fed from that: its main switch → a
    circuit."""
    s = Installation()
    meter_a = s.panel(cupboard="Meter cupboard")
    meter_b = s.panel(cupboard="Meter cupboard")
    studio = s.panel()
    grid = s.node("grid")
    meter = s.node("meter", supply_node_id=grid)
    main = s.device(s.row(meter_a), 0, "isolator", span=4, supply_node_id=meter)
    backup = s.node("backup_unit", supply_device_id=main)
    inverter = s.node("inverter", supply_node_id=backup)
    battery = s.node("battery", supply_node_id=backup)
    row = s.row(meter_b)
    house = s.device(row, 0, "isolator", span=4, supply_node_id=backup)
    rcd = s.device(row, 4, "rcd", span=2, supply_device_id=house)
    circuit = s.device(row, 6, "breaker", supply_device_id=rcd)
    feed = s.device(row, 7, "breaker", supply_device_id=house)
    studio_row = s.row(studio)
    studio_main = s.device(studio_row, 0, "isolator", span=2, supply_device_id=feed)
    studio_circuit = s.device(studio_row, 2, "breaker", supply_device_id=studio_main)
    t = s.topology()

    # The sources feed back to the grid through the backup unit and the main switch, which
    # cuts only the grid.
    for ref in (dev(main), node(backup), node(meter)):
        assert t.sources(ref) == [inverter, battery], ref
    assert t.sources(node(grid)) == []
    # What the backup unit supplies is backed up, and its own feed isolates it from both.
    for ident in (house, rcd, circuit, feed, studio_main, studio_circuit):
        assert t.backed_up(dev(ident)), ident
        assert t.sources(dev(ident)) == [], ident
    assert [panel_derived(t, p) for p in (meter_a, meter_b, studio)] == [
        {
            "needs_warning": True,
            "warning_sources": [inverter, battery],
            "backed_up": False,
            "backup_sourced": True,
        },
        {
            "needs_warning": False,
            "warning_sources": [],
            "backed_up": True,
            "backup_sourced": False,
        },
        {
            "needs_warning": False,
            "warning_sources": [],
            "backed_up": True,
            "backup_sourced": False,
        },
    ]


def test_only_a_board_upstream_of_a_backup_unit_on_the_path_is_kept_live_by_it() -> None:
    """Grid → main switch → backup unit → an RCD in the kitchen panel, with a battery
    connected into a breaker behind it."""
    s = Installation()
    hall, kitchen = s.panel(), s.panel()
    grid = s.node("grid")
    main = s.device(s.row(hall), 0, "isolator", span=2, supply_node_id=grid)
    backup = s.node("backup_unit", supply_device_id=main)
    row = s.row(kitchen)
    rcd = s.device(row, 0, "rcd", span=2, supply_node_id=backup)
    circuit = s.device(row, 2, "breaker", supply_device_id=rcd)
    battery = s.node("battery", supply_device_id=circuit)
    t = s.topology()

    for ref in (node(battery), dev(circuit), dev(rcd), node(backup), dev(main)):
        assert t.sources(ref) == [battery], ref
    # The battery is in the kitchen itself; the hall is kept live through the backup unit.
    assert [t.panel_backup_sourced(p) for p in (hall, kitchen)] == [True, False]
    assert [t.warning_sources(p) for p in (hall, kitchen)] == [[battery]] * 2


def test_a_panel_fed_from_a_bus_a_source_feeds_back_into_is_not_behind_it() -> None:
    """Grid → main switch → two breakers: an inverter connected into one, a sub-panel fed from
    the other. With the sub-panel's feed off, nothing in it is live, so it carries no
    warning; the main panel, on the inverter's path, does."""
    s = Installation()
    main_panel, sub_panel = s.panel(), s.panel()
    row = s.row(main_panel)
    grid = s.node("grid")
    main = s.device(row, 0, "isolator", span=2, supply_node_id=grid)
    pv = s.device(row, 2, "breaker", supply_device_id=main)
    feed = s.device(row, 3, "breaker", supply_device_id=main)
    sub_row = s.row(sub_panel)
    sub_main = s.device(sub_row, 0, "isolator", span=2, supply_device_id=feed)
    circuit = s.device(sub_row, 2, "breaker", supply_device_id=sub_main)
    inverter = s.node("inverter", supply_device_id=pv)
    t = s.topology()

    assert [t.sources(dev(ident)) for ident in (main, pv)] == [[inverter]] * 2
    assert [t.second_source(dev(ident)) for ident in (feed, sub_main, circuit)] == [False] * 3
    assert (t.warning_sources(main_panel), t.warning_sources(sub_panel)) == ([inverter], [])


class TestTheChain:
    def test_follows_devices_and_nodes_nearest_first(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        assert t.upstream(dev(f.studio)) == [
            dev(f.annex_rcd),
            dev(f.annex_main),
            dev(f.annex_switch),
            dev(f.house),
            node(f.backup),
            dev(f.main),
            node(f.meter),
            node(f.grid),
        ]
        assert t.upstream(node(f.grid)) == []
        assert t.parent(dev(f.main)) == node(f.meter)

    def test_downstream_is_everything_fed_through_an_element(self, farmhouse: Farmhouse) -> None:
        t, f = farmhouse.site.topology(), farmhouse

        fed = t.downstream(dev(f.annex_switch))
        circuits = (f.studio, f.heater, f.shed, f.pump)
        assert fed == {dev(f.annex_main), dev(f.annex_rcd), *(dev(i) for i in circuits)}
        assert t.downstream(dev(f.annex_switch)) is fed
        assert t.downstream(dev(f.studio)) == set()

    def test_a_link_to_something_the_site_does_not_hold_is_no_link(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        ident = s.device(row, 0, "breaker", supply_device_id=99)
        other = s.device(row, 1, "breaker", supply_node_id=99)
        t = s.topology()

        assert (t.parent(dev(ident)), t.parent(dev(other))) == (None, None)

    def test_a_cycle_ends_the_walk_where_it_closes(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        first = s.device(row, 0, "breaker", phase="L2", supply_device_id=2)
        second = s.device(row, 1, "breaker", supply_node_id=1)
        s.node("switch", supply_device_id=first)
        outside = s.device(row, 2, "breaker", supply_device_id=first)
        t = s.topology()

        assert t.upstream(dev(first)) == [dev(second), node(1), dev(first)]
        assert dev(first) in t.in_cycles
        assert node(1) in t.in_cycles
        assert dev(outside) not in t.in_cycles
        assert t.protecting_device(dev(outside)) is None
        assert t.site_phase(first) == "L2"
        # Everything fed through an element of the cycle comes round to it, each once.
        assert t.downstream(dev(first)) == {dev(first), dev(second), node(1), dev(outside)}

    def test_the_cycles_found_in_one_walk_are_those_each_walk_closes(self) -> None:
        # A cycle through a node, a device feeding itself and a pair feeding each other, with
        # chains leading into them, met before the cycles they lead into, and one apart.
        s = Installation()
        row = s.row(s.panel(), 24)
        s.device(row, 0, "breaker", supply_device_id=2)
        s.device(row, 1, "breaker", supply_node_id=1)
        s.device(row, 2, "breaker", supply_device_id=2)
        s.node("switch", supply_device_id=3)
        s.device(row, 3, "breaker", supply_device_id=4)
        s.device(row, 4, "breaker", supply_device_id=4)
        s.device(row, 5, "breaker", supply_device_id=7)
        s.device(row, 6, "breaker", supply_device_id=6)
        s.device(row, 7, "breaker", supply_node_id=2)
        s.node("grid")
        t = s.topology()
        refs = [dev(d.id) for d in s.devices] + [node(n.id) for n in s.nodes]

        assert t.in_cycles == {ref for ref in refs if ref in t.upstream(ref)}
        assert t.in_cycles == {dev(2), node(1), dev(3), dev(4), dev(6), dev(7)}

    def test_sources_on_and_off_cycles_are_behind_what_the_rule_says(self) -> None:
        # The cycles above, with a branch off each, and a source connected into a cycle, into a
        # branch off one, into a chain leading into one and into the chain apart.
        s = Installation()
        row = s.row(s.panel(), 24)
        s.device(row, 0, "breaker", supply_device_id=2)
        s.device(row, 1, "breaker", supply_node_id=1)
        s.device(row, 2, "breaker", supply_device_id=2)
        s.node("switch", supply_device_id=3)
        s.device(row, 3, "breaker", supply_device_id=4)
        s.device(row, 4, "breaker", supply_device_id=4)
        s.device(row, 5, "breaker", supply_device_id=7)
        s.device(row, 6, "breaker", supply_device_id=6)
        s.device(row, 7, "breaker", supply_node_id=2)
        s.node("grid")
        s.device(row, 8, "breaker", supply_device_id=6)
        for entry in (2, 3, 1, 8):
            s.node("battery", supply_device_id=entry)
        t = s.topology()
        refs = [dev(d.id) for d in s.devices] + [node(n.id) for n in s.nodes]
        entries = [(t.parent(node(n.id)), n.id) for n in s.nodes if n.kind == "battery"]

        for ref in refs:
            # A source is behind itself, its connection point and what that is fed through,
            # apart from a grid connection.
            expected = [
                ident
                for entry, ident in entries
                if ref in (node(ident), entry) or ref in t.upstream(entry)
            ]
            grid = ref[0] == "node" and t.nodes[ref[1]].kind == "grid"
            assert t.sources(ref) == ([] if grid else expected), ref

    def test_an_rcbo_on_a_cycle_does_not_protect_itself(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        rcbo = s.device(row, 0, "rcbo", supply_device_id=2)
        breaker = s.device(row, 1, "breaker", supply_device_id=rcbo)
        t = s.topology()

        assert t.protects(rcbo) == [breaker]


class TestPhases:
    def test_an_inherited_phase_is_carried_back_through_a_rotated_link(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        feeder = s.device(row, 0, "isolator", span=2, phase="L3")
        fed = s.device(
            row, 2, "breaker", supply_device_id=feeder,
            supply_phase_map={"L1": "L2", "L2": "L3", "L3": "L1"},
        )  # fmt: skip
        t = s.topology()

        # The feeder's L3 arrives on what the fed side calls L2; in the site's terms, L3 again.
        # A rotation is not its own inverse, so this tells the map from its inverse.
        assert (t.printed_phase(fed), t.site_phase(fed)) == ("L2", "L3")

    def test_a_device_of_three_or_four_poles_without_a_phase_is_on_all_three(self) -> None:
        s = Installation()
        row = s.row(s.panel(), 18)
        feeder = s.device(row, 0, "isolator", span=2, phase="L2")
        four = s.device(row, 2, "rcd", span=4, poles=4, supply_device_id=feeder)
        behind = s.device(row, 6, "breaker", supply_device_id=four)
        three = s.device(row, 7, "breaker", span=3, poles=3, supply_device_id=feeder)
        two = s.device(row, 10, "rcd", span=2, poles=2, supply_device_id=feeder)
        t = s.topology()

        assert [t.printed_phase(i) for i in (four, three, two)] == ["3-phase", "3-phase", "L2"]
        assert t.site_phase(four) == "3-phase"
        # Behind a device on all three, nothing says which phase a single pole is on.
        assert t.printed_phase(behind) is None

    def test_a_three_phase_supply_is_not_inherited(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        feeder = s.device(row, 0, "rcd", span=4, phase="3-phase")
        fed = s.device(row, 4, "breaker", supply_device_id=feeder)

        assert s.topology().printed_phase(fed) is None

    def test_a_map_that_does_not_cover_the_phase_gives_no_phase(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        feeder = s.device(row, 0, "isolator", phase="L2")
        fed = s.device(row, 1, "breaker", supply_device_id=feeder, supply_phase_map={"L1": "L1"})
        below = s.device(row, 2, "breaker", phase="L3", supply_device_id=fed)
        t = s.topology()

        assert t.printed_phase(fed) is None
        assert t.site_phase(below) is None

    def test_a_node_between_stops_inheriting(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        feeder = s.device(row, 0, "isolator", phase="L2")
        switch = s.node("switch", supply_device_id=feeder)
        fed = s.device(row, 1, "breaker", supply_node_id=switch)

        assert s.topology().printed_phase(fed) is None

    def test_a_map_on_a_node_link_counts_for_the_site_phase(self) -> None:
        s = Installation(phase_names=["R", "S", "T"])
        grid = s.node("grid")
        rotated = {"R": "S", "S": "T", "T": "R"}
        switch = s.node("switch", supply_node_id=grid, supply_phase_map=rotated)
        row = s.row(s.panel())
        fed = s.device(row, 0, "breaker", phase="R", supply_node_id=switch)

        assert s.topology().site_phase(fed) == "S"

    def test_the_maps_of_every_link_on_the_way_up_apply_nearest_first(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        feeder = s.device(row, 0, "isolator", span=3, poles=3)
        rotated = {"L1": "L2", "L2": "L3", "L3": "L1"}
        swapped = {"L1": "L3", "L2": "L2", "L3": "L1"}
        middle = s.device(
            row, 3, "isolator", span=3, poles=3, supply_device_id=feeder, supply_phase_map=swapped
        )
        fed = s.device(row, 6, "breaker", phase="L1", supply_device_id=middle,
                       supply_phase_map=rotated)  # fmt: skip

        # Its own rotation first (L1 to L2), then the middle's swap (L2 stays L2); the other
        # way round, L1 would come out.
        assert s.topology().site_phase(fed) == "L2"


class TestColours:
    def test_the_palette_repeats_after_its_last_colour(self) -> None:
        s = Installation()
        row = s.row(s.panel(), modules=len(PALETTE) + 1)
        rcds = [s.device(row, i, "rcd") for i in range(len(PALETTE) + 1)]
        t = s.topology()

        assert t.colour(dev(rcds[-1])) == PALETTE[0]
        assert t.colour(dev(rcds[1])) == PALETTE[1]

    def test_the_palette_goes_by_rail_order_not_by_id(self) -> None:
        s = Installation()
        back, front = s.panel(), s.panel()
        # The front panel's cupboard comes first in the site's order.
        s.panels[0].cupboard_id, s.panels[1].cupboard_id = 2, 1
        upper, lower = s.row(back), s.row(back)
        # Made in the reverse of their rail order: the front panel's, then the back panel's
        # upper row left to right, then its lower row.
        rcds = [
            s.device(lower, 0, "rcd"),
            s.device(upper, 4, "rcd"),
            s.device(upper, 0, "rcd"),
            s.device(s.row(front), 0, "rcd"),
        ]
        t = s.topology()

        assert [t.colour(dev(i)) for i in reversed(rcds)] == list(PALETTE[:4])

    def test_an_rcbo_with_a_colour_of_its_own_gives_it_to_what_it_feeds(self) -> None:
        s = Installation()
        row = s.row(s.panel())
        rcbo = s.device(row, 0, "rcbo", colour="#abcdef")
        fed = s.device(row, 1, "breaker", supply_device_id=rcbo)
        t = s.topology()

        assert (t.group(dev(fed)), t.colour(dev(fed))) == (rcbo, "#abcdef")
        assert t.protects(rcbo) == [fed]


def test_an_rcd_protects_what_is_fed_through_a_node_behind_it() -> None:
    """RCD → a switch outside the panel → a breaker: the RCD still protects the breaker."""
    s = Installation()
    row = s.row(s.panel())
    rcd = s.device(row, 0, "rcd", span=2)
    switch = s.node("switch", supply_device_id=rcd)
    breaker = s.device(row, 2, "breaker", supply_node_id=switch)
    t = s.topology()

    assert (t.protecting_device(dev(breaker)), t.group(dev(breaker))) == (rcd, rcd)
    assert t.colour(dev(breaker)) == PALETTE[0]
    assert t.protects(rcd) == [breaker]


def test_what_an_rcd_protects_leaves_out_what_takes_no_part_in_protection() -> None:
    s = Installation()
    row = s.row(s.panel(), 18)
    rcd = s.device(row, 0, "rcd", span=2)
    fed = {"supply_device_id": rcd}
    isolator = s.device(row, 2, "isolator", **fed)
    breaker = s.device(row, 3, "breaker", **fed)
    rcbo = s.device(row, 4, "rcbo", **fed)
    inner = s.device(row, 5, "rcd", span=2, **fed)
    for position, kind in ((7, "spd"), (8, "meter"), (9, "terminal")):
        s.device(row, position, kind, **fed)
    behind_rcbo = s.device(row, 10, "breaker", supply_device_id=rcbo)
    behind_inner = s.device(row, 11, "breaker", supply_device_id=inner)
    t = s.topology()

    assert t.protects(rcd) == [isolator, breaker, rcbo, inner]
    assert t.protects(rcbo) == [behind_rcbo]
    assert t.protects(inner) == [behind_inner]
    assert (t.protecting_device(dev(rcbo)), t.group(dev(rcbo))) == (rcbo, rcbo)


def test_panels_number_apart_and_skip_empty_rows() -> None:
    s = Installation()
    first, second = s.panel(), s.panel("module")
    s.row(second, 6)
    rows = [s.row(first), s.row(second, 4), s.row(second, 6)]
    a = s.device(rows[0], 3, "breaker")
    b = s.device(rows[2], 0, "breaker")
    c = s.device(rows[1], 2, "rcbo")
    t = s.topology()

    assert [t.number(a), t.number(b), t.number(c)] == ["1", "11", "9"]
    assert [d.id for d in t.rail_order()] == [a, c, b]


class TestCupboards:
    """Panels with the same cupboard name number as one: every circuit and RCD in a cupboard has
    a number of its own, so the cupboard's door map names each one unambiguously."""

    def test_circuits_and_rcds_count_on_across_a_cupboards_panels(self) -> None:
        s = Installation()
        left, right = s.panel(cupboard="Meter cupboard"), s.panel(cupboard="Meter cupboard")
        left_row, right_row = s.row(left), s.row(right)
        rcd_a = s.device(left_row, 0, "rcd", span=2)
        a1 = s.device(left_row, 2, "breaker")
        a2 = s.device(left_row, 3, "rcbo")
        rcd_b = s.device(right_row, 0, "rcd", span=2)
        b1 = s.device(right_row, 2, "breaker")
        t = s.topology()

        assert [t.number(i) for i in (rcd_a, a1, a2, rcd_b, b1)] == [
            "RCD 1", "1", "2", "RCD 2", "3",
        ]  # fmt: skip

    def test_a_panel_of_its_own_or_of_another_cupboard_counts_apart(self) -> None:
        s = Installation()
        house = s.panel(cupboard="House")
        studio = s.panel()
        shed = s.panel(cupboard="Shed")
        more_house = s.panel(cupboard="House")
        rows = [s.row(panel) for panel in (house, studio, shed, more_house)]
        firsts = [s.device(row, 0, "rcd") for row in rows]
        seconds = [s.device(row, 1, "breaker") for row in rows]
        t = s.topology()

        assert [t.number(i) for i in firsts] == ["RCD 1", "RCD 1", "RCD 1", "RCD 2"]
        assert [t.number(i) for i in seconds] == ["1", "1", "1", "2"]

    def test_a_panel_numbering_by_module_starts_after_the_highest_number_before_it(self) -> None:
        s = Installation()
        first = s.panel("module", cupboard="Meter cupboard")
        second = s.panel("sequential", cupboard="Meter cupboard")
        third = s.panel("module", cupboard="Meter cupboard")
        first_rows = [s.row(first, 6), s.row(first, 6)]
        second_row, third_row = s.row(second), s.row(third, 8)
        # Module 9 of the first panel is its highest number, though modules 10-12 are free.
        a = s.device(first_rows[0], 1, "breaker")
        b = s.device(first_rows[1], 2, "breaker")
        c = s.device(second_row, 4, "breaker")
        d = s.device(second_row, 5, "breaker")
        e = s.device(third_row, 0, "breaker")
        f = s.device(third_row, 3, "rcbo")
        t = s.topology()

        assert [t.number(i) for i in (a, b, c, d, e, f)] == ["2", "9", "10", "11", "12", "15"]

    def test_a_cupboard_names_every_source_on_any_of_its_panels_paths(self) -> None:
        """A meter cupboard of two panels with the studio, a cupboard of its own, between them:
        grid → meter → the first panel's main switch → an inverter's breaker and the studio's
        feed; meter → the second panel's switch → a backup unit with a battery in it."""
        s = Installation()
        first = s.panel(cupboard="Meter cupboard")
        studio = s.panel()
        second = s.panel(cupboard="Meter cupboard")
        meter = s.node("meter", supply_node_id=s.node("grid"))
        row = s.row(first)
        main = s.device(row, 0, "isolator", span=2, supply_node_id=meter)
        pv = s.device(row, 2, "breaker", supply_device_id=main)
        feed = s.device(row, 3, "breaker", supply_device_id=main)
        s.device(s.row(studio), 0, "isolator", span=2, supply_device_id=feed)
        switch = s.device(s.row(second), 0, "isolator", span=2, supply_node_id=meter)
        backup = s.node("backup_unit", supply_device_id=switch)
        battery = s.node("battery", supply_node_id=backup)
        inverter = s.node("inverter", supply_device_id=pv)
        t = s.topology()

        assert list(t.cupboard_panels().values()) == [[first, second], [studio]]
        assert [t.warning_sources(p) for p in (first, second)] == [[inverter], [battery]]
        # The sticker belongs to the cupboard: one, naming both, in the site's order of nodes.
        assert t.cupboard_warning_sources([first, second]) == [battery, inverter]
        assert t.cupboard_needs_warning([first, second])
        assert [t.panel_backup_sourced(p) for p in (first, second)] == [False, True]
        assert t.cupboard_backup_sourced([first, second])
        assert (t.cupboard_needs_warning([studio]), t.cupboard_warning_sources([studio])) == (
            False,
            [],
        )
        assert not t.cupboard_backup_sourced([studio])

    def test_a_panel_with_no_circuits_moves_no_count_on(self) -> None:
        s = Installation()
        empty = s.panel("module", cupboard="C")
        full = s.panel(cupboard="C")
        s.row(empty, 12)
        s.device(s.row(empty, 4), 0, "isolator", span=4)
        breaker = s.device(s.row(full), 0, "breaker")
        t = s.topology()

        assert t.number(breaker) == "1"


class Watched:
    """A record that counts every read of its fields into ``reads``."""

    def __init__(self, record: object, reads: list[int]) -> None:
        self._record = record
        self._reads = reads

    def __getattr__(self, name: str) -> Any:
        """The record's field, counted."""
        self._reads[0] += 1
        return getattr(self._record, name)


class TestScale:
    """Deriving every value of a site reads each record a bounded number of times, however deep
    its supply chains run: the work grows with the site, not with its size times its depth."""

    #: The most reads of the site's records per device or node: about twice what it takes,
    #: and a tenth of what one walk up the chain for each element reads at this depth.
    READS_PER_ELEMENT = 100
    #: Devices in each site, half the most a site holds.
    SIZE = 1000

    @staticmethod
    def reads(s: Installation) -> float:
        """The reads of ``s``'s records, per device and node, that deriving everything the API
        answers takes, and laying out the wiring diagram."""
        count = [0]

        def watched[T](records: list[T]) -> list[T]:
            return [Watched(record, count) for record in records]  # type: ignore[misc]

        t = Topology(
            s.phase_names,
            watched(s.ordered_panels()),
            watched(s.rows),
            watched(s.devices),
            watched(s.nodes),
        )
        for device in t.rail_order():
            derived(t, dev(device.id))
        for item in s.nodes:
            derived(t, node(item.id))
        for panel in s.panels:
            panel_derived(t, panel.id)
        for panel_ids in t.cupboard_panels().values():
            t.cupboard_needs_warning(panel_ids)
            t.cupboard_warning_sources(panel_ids)
            t.cupboard_backup_sourced(panel_ids)
        layout(t)
        return count[0] / (len(s.devices) + len(s.nodes))

    def site(self, deep: bool) -> tuple[Installation, int]:
        """A site of ``SIZE`` devices over ten panels behind a backup unit, with a battery
        connected into its last device, and every third link crossing phases: one chain, each
        device fed from the one before (``deep``), or every device fed from the first. Returns
        the site and its last device."""
        s = Installation()
        grid = s.node("grid")
        backup = s.node("backup_unit", supply_node_id=grid)
        panels = [s.panel() for _ in range(10)]
        rotated = {"L1": "L2", "L2": "L3", "L3": "L1"}
        first = last = 0
        for index in range(self.SIZE):
            if index % 20 == 0:
                row = s.row(panels[index // 20 % 10], 20)
            supply = {"supply_device_id": last if deep else first} if index else {}
            last = s.device(
                row, index % 20, "rcd" if index == 0 else "breaker",
                phase="L1" if index == 0 else None,
                supply_node_id=None if index else backup,
                supply_phase_map=rotated if index % 3 == 1 else None,
                **supply,
            )  # fmt: skip
            first = first or last
        s.node("battery", supply_device_id=last)
        return s, last

    def test_a_chain_as_deep_as_the_site_costs_what_a_wide_site_does(self) -> None:
        deep, last = self.site(deep=True)
        wide, _ = self.site(deep=False)
        t = deep.topology()

        assert t.depth(dev(last)) == self.SIZE + 1
        assert t.protecting_device(dev(last)) == 1
        # 999 links, every third crossing phases: 333 rotations of L1, a whole number of turns.
        assert (t.printed_phase(last), t.site_phase(last)) == ("L1", "L1")
        assert t.sources(dev(1)) == [3]
        assert self.reads(deep) <= self.READS_PER_ELEMENT
        assert self.reads(wide) <= self.READS_PER_ELEMENT
