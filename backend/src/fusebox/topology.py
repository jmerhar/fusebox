"""Everything derived from a site's layout and supply graph, computed in this one place.

A device's physical place (panel, row, module position) and its electrical supply (the device or
node it is fed from) are stored; what follows from them is never stored, so it cannot go stale:
which RCD protects a circuit and the colour of its label band, its phase in the site's terms,
whether it is backed up or has a second power source behind it, what an RCD protects, each
circuit's number, and the shape of the graph the wiring diagram is drawn from (what each element
feeds, which links are cables between places, which cross phases). The functions here are pure:
they read objects already loaded, the database rows or anything shaped like them, and touch
nothing else.

Elements of the supply graph are named by ``Ref``: ``("device", id)`` or ``("node", id)``, since
devices and nodes number their ids apart.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping, Sequence
from functools import cached_property
from typing import Literal, Protocol

#: One element of the supply graph.
type Ref = tuple[Literal["device", "node"], int]
#: A device's colour group: the id of the RCD or RCBO that heads it, or None outside any group.
type Group = int | None
#: How ``Topology._fold`` works out an element's value: from the element, what feeds it, and the
#: value of that (None for both at the top of a chain).
type Step[T] = Callable[[Ref, Ref | None, T | None], T]

#: A device's phase when it takes all three.
THREE_PHASE = "3-phase"
#: Devices that protect the circuits behind them, and give them their colour group.
PROTECTIVE_KINDS = frozenset({"rcd", "rcbo"})
#: Devices that take no part in protection, which no RCD or RCBO lists as protected.
UNPROTECTED_KINDS = frozenset({"spd", "meter", "terminal"})
#: Devices of this many poles or more take all three phases.
THREE_PHASE_POLES = 3
#: Devices a cupboard's numbering counts as circuits.
CIRCUIT_KINDS = frozenset({"breaker", "rcbo"})
#: The letter of the reference designation (IEC 81346) a cupboard gives devices that are not
#: circuits or RCDs, counted on per letter: "Q1" for the first isolator, "P1" for the first meter.
DESIGNATION_LETTERS = {"isolator": "Q", "meter": "P", "spd": "F", "terminal": "X"}
#: Nodes that generate or store power; their supply link is what they are connected into.
SOURCE_KINDS = frozenset({"inverter", "microinverters", "battery", "generator"})
#: RCD band colours, handed out by each RCD's order in the site and repeating after the last.
#: Mid-tone, so a label's black text stays legible on every one of them in print.
PALETTE = (
    "#e8a33d",
    "#5b8fd1",
    "#62b06f",
    "#e06c75",
    "#a07cc5",
    "#4cb8b3",
    "#e58fc0",
    "#b38b5d",
)
#: The band of an RCBO's group, unless the RCBO has a colour of its own.
RCBO_COLOUR = "#a3a8ae"


class PanelLike(Protocol):
    """What the topology reads from a panel."""

    id: int
    numbering: str
    #: The cupboard it is in, which numbers its panels' circuits as one.
    cupboard_id: int


class RowLike(Protocol):
    """What the topology reads from a row."""

    id: int
    panel_id: int
    position: int
    modules: int


class Supplied(Protocol):
    """What the topology reads from anything with a supply link."""

    id: int
    kind: str
    name: str
    supply_device_id: int | None
    supply_node_id: int | None
    supply_phase_map: Mapping[str, str] | None


class DeviceLike(Supplied, Protocol):
    """What the topology reads from a device."""

    row_id: int
    position: int
    poles: int
    label: str | None
    phase: str | None
    colour: str | None


class Topology:
    """A site's derived values, over its loaded panels, rows, devices and nodes.

    Built once per read of a site and queried for each element; it holds the lookups the
    queries share. What one element's value takes from what feeds it is worked out once per
    element and kept (``_fold``), so deriving every value of a site costs time in proportion to
    its size, however deep its supply chains run. Supply links to an element the site does not
    hold are treated as no link, and a cycle in the links ends a walk where it closes, so a
    damaged graph still answers.
    """

    def __init__(
        self,
        phase_names: Sequence[str],
        panels: Iterable[PanelLike],
        rows: Iterable[RowLike],
        devices: Iterable[DeviceLike],
        nodes: Iterable[Supplied],
    ) -> None:
        self.phase_names = list(phase_names)
        #: The panels in the site's order (cupboard by cupboard), which rail order follows.
        self.panels = {panel.id: panel for panel in panels}
        self._panel_place = {ident: place for place, ident in enumerate(self.panels)}
        self.rows = {row.id: row for row in rows}
        self.devices = {device.id: device for device in devices}
        self.nodes = {node.id: node for node in nodes}
        self._parents: dict[Ref, Ref | None] = {}
        self._upstream: dict[Ref, list[Ref]] = {}
        self._downstream: dict[Ref, frozenset[Ref]] = {}
        self._depths: dict[Ref, int] = {}
        self._protectors: dict[Ref, int | None] = {}
        self._backed: dict[Ref, bool] = {}
        self._phases: dict[Ref, str | None] = {}
        self._site_maps: dict[Ref, dict[str, str | None] | None] = {}
        self._order: list[DeviceLike] | None = None
        self._numbers: dict[int, str | None] | None = None
        self._children: dict[Ref, list[Ref]] | None = None

    def item(self, ref: Ref) -> Supplied:
        """The device or node ``ref`` names."""
        kind, ident = ref
        return self.devices[ident] if kind == "device" else self.nodes[ident]

    def parent(self, ref: Ref) -> Ref | None:
        """What ``ref`` is fed from (or, for a source, connected into), if anything."""
        if ref not in self._parents:
            item = self.item(ref)
            found: Ref | None = None
            if item.supply_device_id is not None and item.supply_device_id in self.devices:
                found = ("device", item.supply_device_id)
            elif item.supply_node_id is not None and item.supply_node_id in self.nodes:
                found = ("node", item.supply_node_id)
            self._parents[ref] = found
        return self._parents[ref]

    def upstream(self, ref: Ref) -> list[Ref]:
        """The chain ``ref`` is fed through, nearest first, not counting ``ref`` itself.

        On a cycle the walk stops where it closes, so ``ref`` appears in its own chain exactly
        when it lies on one (``in_cycles``). It takes time in proportion to the chain's length;
        the queries that every element is asked go through ``_fold`` instead.
        """
        if ref not in self._upstream:
            chain: list[Ref] = []
            seen: set[Ref] = set()
            current = self.parent(ref)
            while current is not None and current not in seen:
                seen.add(current)
                chain.append(current)
                current = self.parent(current)
            self._upstream[ref] = chain
        return self._upstream[ref]

    @cached_property
    def in_cycles(self) -> frozenset[Ref]:
        """Every device and node whose supply links lead back to it, found in one walk over
        the site, each link followed once."""
        refs: list[Ref] = [("device", ident) for ident in self.devices]
        refs.extend(("node", ident) for ident in self.nodes)
        walking, done = 1, 2
        seen: dict[Ref, int] = {}
        found: set[Ref] = set()
        for start in refs:
            walk: list[Ref] = []
            ref: Ref | None = start
            while ref is not None and ref not in seen:
                seen[ref] = walking
                walk.append(ref)
                ref = self.parent(ref)
            if ref is not None and seen[ref] == walking:
                found.update(walk[walk.index(ref) :])
            for walked in walk:
                seen[walked] = done
        return frozenset(found)

    def _fold[T](self, cache: dict[Ref, T], ref: Ref, step: Step[T]) -> T:
        """``ref``'s value in ``cache``: ``step`` of ``ref``, what feeds it, and that one's
        value (None for both at the top of a chain).

        The values are worked out from the top of ``ref``'s chain down and kept for every
        element on the way, so each element is worked out once, whichever is asked first. An
        element on a cycle takes the value its own walk (``upstream``) folds to, from where the
        walk closes, as though nothing fed the element there.
        """
        path: list[Ref] = []
        current: Ref | None = ref
        while current is not None and current not in cache:
            if current in self.in_cycles:
                chain = [current, *self.upstream(current)]
                value = step(chain[-1], None, None)
                for index in range(len(chain) - 2, -1, -1):
                    value = step(chain[index], chain[index + 1], value)
                cache[current] = value
                break
            path.append(current)
            current = self.parent(current)
        for element in reversed(path):
            parent = self.parent(element)
            cache[element] = step(element, parent, None if parent is None else cache[parent])
        return cache[ref]

    def depth(self, ref: Ref) -> int:
        """How many elements ``ref`` is fed through: the length of its ``upstream`` chain."""

        def step(_element: Ref, parent: Ref | None, above: int | None) -> int:
            """One more than what feeds it, which is 0 at the top."""
            return 0 if parent is None or above is None else above + 1

        return self._fold(self._depths, ref, step)

    def children(self, ref: Ref) -> list[Ref]:
        """What is fed from ``ref`` or connected into it: its devices in rail order, then its
        nodes by id."""
        if self._children is None:
            self._children = {}
            elements: list[Ref] = [
                *(("device", device.id) for device in self.rail_order()),
                *(("node", ident) for ident in sorted(self.nodes)),
            ]
            for element in elements:
                parent = self.parent(element)
                if parent is not None:
                    self._children.setdefault(parent, []).append(element)
        return self._children.get(ref, [])

    def downstream(self, ref: Ref) -> frozenset[Ref]:
        """Everything fed through ``ref``, however far down: what is fed from it or connected
        into it, what is fed from those, and so on; ``ref`` itself only when it is on a cycle."""
        if ref not in self._downstream:
            found: set[Ref] = set()
            waiting = [ref]
            while waiting:
                for child in self.children(waiting.pop()):
                    if child not in found:
                        found.add(child)
                        waiting.append(child)
            self._downstream[ref] = frozenset(found)
        return self._downstream[ref]

    def is_feed(self, ref: Ref) -> bool:
        """Whether ``ref``'s supply link is a cable between two places rather than wiring
        inside one panel: a node is at either end, or the two devices are in different
        panels. False without a supply."""
        parent = self.parent(ref)
        if parent is None:
            return False
        if ref[0] == "node" or parent[0] == "node":
            return True
        return self.panel_of(ref[1]) != self.panel_of(parent[1])

    def panel_of(self, device_id: int) -> int:
        """The id of the panel ``device_id`` is in."""
        return self.rows[self.devices[device_id].row_id].panel_id

    def crossed_phases(self, ref: Ref) -> list[tuple[str, str]]:
        """Where ``ref``'s supply link crosses phases: each of the site's phases, in order,
        that its phase map connects to a different phase of the supply, as (own, supply).
        Empty without a supply, without a map, or for a map that changes nothing."""
        phase_map = self.item(ref).supply_phase_map
        if self.parent(ref) is None or not phase_map:
            return []
        return [
            (own, phase_map[own])
            for own in self.phase_names
            if own in phase_map and phase_map[own] != own
        ]

    def protector_upstream(self, ref: Ref) -> int | None:
        """The id of the nearest RCD or RCBO upstream of ``ref``, not counting ``ref`` itself,
        or None when there is none."""

        def step(_element: Ref, parent: Ref | None, above: int | None) -> int | None:
            """What feeds it when that is an RCD or RCBO, else the nearest one above that."""
            if parent is None or parent[0] != "device":
                return above
            return parent[1] if self.devices[parent[1]].kind in PROTECTIVE_KINDS else above

        return self._fold(self._protectors, ref, step)

    def protecting_device(self, ref: Ref) -> int | None:
        """The id of the RCD or RCBO that protects ``ref``: an RCBO itself, else the nearest one
        upstream, or None when nothing upstream is one."""
        if ref[0] == "device" and self.devices[ref[1]].kind == "rcbo":
            return ref[1]
        return self.protector_upstream(ref)

    def group(self, ref: Ref) -> Group:
        """The colour group ``ref`` belongs to: the id of the RCD or RCBO that heads it.

        An RCD or an RCBO heads its own group, so its label carries that group's colour;
        anything else is in its protecting device's group, or in none (None).
        """
        if ref[0] == "device" and self.devices[ref[1]].kind in PROTECTIVE_KINDS:
            return ref[1]
        return self.protecting_device(ref)

    def colour(self, ref: Ref) -> str | None:
        """The label band colour of ``ref``'s group, or None when it is in none.

        The group's head decides it: its own colour when it has one, else for an RCD the
        palette's colour by the RCD's place in rail order among the site's RCDs, and for an
        RCBO ``RCBO_COLOUR``.
        """
        group = self.group(ref)
        if group is None:
            return None
        head = self.devices[group]
        if head.colour:
            return head.colour
        if head.kind == "rcd":
            return PALETTE[self._rcd_places[head.id] % len(PALETTE)]
        return RCBO_COLOUR

    @cached_property
    def _rcd_places(self) -> dict[int, int]:
        """Each RCD's place in rail order among the site's RCDs, from 0, by its id."""
        rcds = (device.id for device in self.rail_order() if device.kind == "rcd")
        return {ident: place for place, ident in enumerate(rcds)}

    def protects(self, device_id: int) -> list[int]:
        """The ids of the devices ``device_id`` protects, in rail order; empty unless it is an
        RCD or an RCBO.

        Those are the devices it is the nearest RCD or RCBO upstream of, an RCBO or an inner
        RCD among them, but not the kinds that take no part in protection
        (``UNPROTECTED_KINDS``). An RCBO's own circuit is not counted.
        """
        return list(self._protected.get(device_id, ()))

    @cached_property
    def _protected(self) -> dict[int, list[int]]:
        """What each RCD and RCBO protects (``protects``), gathered in one pass over the site."""
        protected: dict[int, list[int]] = {}
        for device in self.rail_order():
            if device.kind in UNPROTECTED_KINDS:
                continue
            protector = self.protector_upstream(("device", device.id))
            if protector is not None and protector != device.id:
                protected.setdefault(protector, []).append(device.id)
        return protected

    def printed_phase(self, device_id: int) -> str | None:
        """The phase ``device_id`` is on as printed in its own panel.

        Its own phase when it has one; else "3-phase" when it has three or four poles; else the
        effective phase of the device it is fed from when that is a single phase (a breaker
        behind a 2-pole RCD on L3 is on L3), carried back through the link's phase map when the
        link has one. None when nothing says.
        """

        def step(element: Ref, parent: Ref | None, above: str | None) -> str | None:
            """A device's own phase, else the one it takes from the device it is fed from."""
            if element[0] == "node":
                return None
            device = self.devices[element[1]]
            own = _own_phase(device)
            if own is not None:
                return own
            if parent is None or parent[0] == "node" or above is None:
                return None
            if _own_phase(self.devices[parent[1]]) is not None and above not in self.phase_names:
                return None
            if device.supply_phase_map:
                back = {supply: fed for fed, supply in device.supply_phase_map.items()}
                return back.get(above)
            return above

        return self._fold(self._phases, ("device", device_id), step)

    def site_phase(self, device_id: int) -> str | None:
        """``device_id``'s printed phase in the site's terms: mapped through the phase map of
        every supply link on the way up, each turning the fed side's phase into its supply's."""
        phase = self.printed_phase(device_id)
        if phase is None or phase == THREE_PHASE:
            return phase

        def step(
            element: Ref, parent: Ref | None, above: dict[str, str | None] | None
        ) -> dict[str, str | None] | None:
            """Each phase of ``element``'s in the site's terms, through its own link's map and
            every one above it: None when no link on the way has a map, and a phase a map on
            the way does not cover comes out as None."""
            phase_map = self.item(element).supply_phase_map
            if parent is None or not phase_map:
                return above
            if above is None:
                return dict(phase_map.items())
            return {fed: above.get(supply) for fed, supply in phase_map.items()}

        mapping = self._fold(self._site_maps, ("device", device_id), step)
        return phase if mapping is None else mapping.get(phase)

    def backed_up(self, ref: Ref) -> bool:
        """Whether a backup unit is upstream of ``ref``."""

        def step(_element: Ref, parent: Ref | None, above: bool | None) -> bool:
            """Whether what feeds it is a backup unit, or has one upstream."""
            if parent is None:
                return False
            return (parent[0] == "node" and self.nodes[parent[1]].kind == "backup_unit") or bool(
                above
            )

        return self._fold(self._backed, ref, step)

    def second_source(self, ref: Ref) -> bool:
        """Whether ``ref`` can be live from a power source (an inverter, a battery…) with its
        supply switched off: whether it lies on a source's path (``sources``)."""
        return bool(self.sources(ref))

    def sources(self, ref: Ref) -> list[int]:
        """The ids of the source nodes on whose path back towards the grid ``ref`` lies, in
        the site's order of nodes: the source itself, its connection point and everything
        upstream of that, through any backup unit, which does not cut that path. A source counts
        only once it is connected into something.

        Something fed from a point on the path, away from it, is not on it, nor is what a
        backup unit on the path supplies: its own feed isolates it from the grid and the source
        alike. A grid connection, where the path ends, is the grid's side and never has one.
        """
        return list(self._sources.get(ref, ()))

    @cached_property
    def _paths(self) -> list[tuple[int, list[Ref]]]:
        """Each source node connected into something, with its path back towards the grid:
        the source, then its upstream chain, nearest first, each element once."""
        paths: list[tuple[int, list[Ref]]] = []
        for node in self.nodes.values():
            ref: Ref = ("node", node.id)
            if node.kind in SOURCE_KINDS and self.parent(ref) is not None:
                paths.append((node.id, list(dict.fromkeys([ref, *self.upstream(ref)]))))
        return paths

    def _is_grid(self, ref: Ref) -> bool:
        """Whether ``ref`` is a grid connection."""
        return ref[0] == "node" and self.nodes[ref[1]].kind == "grid"

    @cached_property
    def _sources(self) -> dict[Ref, list[int]]:
        """The sources on each element's path (``sources``), gathered once for the site."""
        found: dict[Ref, list[int]] = {}
        for node_id, path in self._paths:
            for ref in path:
                if not self._is_grid(ref):
                    found.setdefault(ref, []).append(node_id)
        return found

    @cached_property
    def _kept_live(self) -> frozenset[Ref]:
        """What lies on a source's path upstream of a backup unit on that path, which keeps it
        live from the source with the grid switched off."""
        found: set[Ref] = set()
        for _, path in self._paths:
            for index, ref in enumerate(path):
                if ref[0] == "node" and self.nodes[ref[1]].kind == "backup_unit":
                    found.update(path[index + 1 :])
                    break
        return frozenset(found)

    @cached_property
    def _panel_devices(self) -> dict[int, list[Ref]]:
        """The devices in each panel, in rail order, by the panel's id."""
        devices: dict[int, list[Ref]] = {}
        for device in self.rail_order():
            devices.setdefault(self.panel_of(device.id), []).append(("device", device.id))
        return devices

    def warning_sources(self, panel_id: int) -> list[int]:
        """The ids of the source nodes on whose path anything in a panel lies, in the site's
        order of nodes."""
        return self.cupboard_warning_sources([panel_id])

    def cupboard_warning_sources(self, panel_ids: Iterable[int]) -> list[int]:
        """The ids of the source nodes on whose path anything in a cupboard's panels lies, in
        the site's order of nodes: what its second-power-source warning names."""
        behind = {
            node_id
            for panel_id in panel_ids
            for ref in self._panel_devices.get(panel_id, ())
            for node_id in self._sources.get(ref, ())
        }
        return [node_id for node_id in self.nodes if node_id in behind]

    def has_source(self) -> bool:
        """Whether the site has a power source (an inverter, a battery…), connected or not."""
        return any(node.kind in SOURCE_KINDS for node in self.nodes.values())

    def needs_warning(self, panel_id: int) -> bool:
        """Whether anything in a panel lies on a source's path, so that switching off its own
        supply does not make it dead."""
        return bool(self.warning_sources(panel_id))

    def cupboard_needs_warning(self, panel_ids: Iterable[int]) -> bool:
        """Whether a cupboard needs the second-power-source warning, which belongs to the
        cupboard rather than to each of its panels: anything in them lies on a source's path."""
        return bool(self.cupboard_warning_sources(panel_ids))

    def panel_backed_up(self, panel_id: int) -> bool:
        """Whether a backup unit is upstream of anything in a panel."""
        return any(self.backed_up(ref) for ref in self._panel_devices.get(panel_id, ()))

    def panel_backup_sourced(self, panel_id: int) -> bool:
        """Whether anything in a panel lies on a source's path upstream of a backup unit on
        that path: switching off the grid supply leaves it live, kept so by the backup unit."""
        return self.cupboard_backup_sourced([panel_id])

    def cupboard_backup_sourced(self, panel_ids: Iterable[int]) -> bool:
        """Whether anything in a cupboard's panels lies on a source's path upstream of a backup
        unit on that path (``panel_backup_sourced``)."""
        return any(
            ref in self._kept_live
            for panel_id in panel_ids
            for ref in self._panel_devices.get(panel_id, ())
        )

    def rail_order(self) -> list[DeviceLike]:
        """Every device in physical order: panels in order, then their rows, then left to right."""
        if self._order is None:

            def place(device: DeviceLike) -> tuple[int, ...]:
                """Where a device sits, as a key that sorts in rail order."""
                row = self.rows[device.row_id]
                panel = self.panels[row.panel_id]
                return (
                    self._panel_place[panel.id],
                    row.position,
                    row.id,
                    device.position,
                    device.id,
                )

            self._order = sorted(self.devices.values(), key=place)
        return self._order

    def cupboard_panels(self) -> dict[int, list[int]]:
        """Each cupboard's id, in the site's order, with the ids of its panels in order."""
        found: dict[int, list[int]] = {}
        for panel in self.panels.values():
            found.setdefault(panel.cupboard_id, []).append(panel.id)
        return found

    def cupboard_of(self, panel_id: int) -> int:
        """The id of a panel's cupboard."""
        return self.panels[panel_id].cupboard_id

    def number(self, device_id: int) -> str | None:
        """The number ``device_id``'s cupboard gives it, or None for a kind that is not numbered.

        Each cupboard numbers apart, its panels in the site's order, so every number in a
        cupboard is its own. Breakers and RCBOs count on in rail order under a panel's
        "sequential" numbering, or by their module position counted across the panel's rows
        (1-based, each row starting where the rows before it end) under "module"; either way a
        panel's numbers start after the highest number given in the cupboard's panels before it.
        RCDs are "RCD 1", "RCD 2"… in rail order across the cupboard. Isolators, meters, surge
        protectors and terminal blocks take a reference designation in rail order across the
        cupboard, a letter for their kind and a number counting each letter on ("Q1", "P1",
        `DESIGNATION_LETTERS`). Devices of the kind "other" go by their name.
        """
        if self._numbers is None:
            self._numbers = self._number_all()
        return self._numbers[device_id]

    def label(self, device_id: int) -> str:
        """What a device's label says: its own label if typed, else its number, else its name."""
        device = self.devices[device_id]
        if device.label is not None:
            return device.label
        return self.number(device_id) or device.name

    def _number_all(self) -> dict[int, str | None]:
        """Every device's number, in one pass along the rails, each cupboard counting apart.

        Rail order takes the panels in the site's order, so a panel's devices come after those
        of the cupboard's panels before it: ``highest`` holds the highest circuit number its
        cupboard has given when its panel starts (``start``), ``rcds`` its RCDs so far, and
        ``designated`` how many of each designation letter it has given.
        """
        offsets: dict[int, int] = {}
        filled: dict[int, int] = {}
        for row in sorted(self.rows.values(), key=lambda row: (row.position, row.id)):
            offsets[row.id] = filled.get(row.panel_id, 0)
            filled[row.panel_id] = offsets[row.id] + row.modules
        highest: dict[str | int, int] = {}
        rcds: dict[str | int, int] = {}
        designated: dict[tuple[str | int, str], int] = {}
        start: dict[int, int] = {}
        numbers: dict[int, str | None] = {}
        for device in self.rail_order():
            panel = self.panels[self.rows[device.row_id].panel_id]
            cupboard = self.cupboard_of(panel.id)
            if device.kind in CIRCUIT_KINDS:
                base = start.setdefault(panel.id, highest.get(cupboard, 0))
                if panel.numbering == "module":
                    number = base + offsets[device.row_id] + device.position + 1
                else:
                    number = highest.get(cupboard, 0) + 1
                highest[cupboard] = max(highest.get(cupboard, 0), number)
                numbers[device.id] = str(number)
            elif device.kind == "rcd":
                rcds[cupboard] = rcds.get(cupboard, 0) + 1
                numbers[device.id] = f"RCD {rcds[cupboard]}"
            elif device.kind in DESIGNATION_LETTERS:
                letter = DESIGNATION_LETTERS[device.kind]
                count = designated[cupboard, letter] = designated.get((cupboard, letter), 0) + 1
                numbers[device.id] = f"{letter}{count}"
            else:
                numbers[device.id] = None
        return numbers


def _own_phase(device: DeviceLike) -> str | None:
    """The phase a device says it is on without its supply: its own, else "3-phase" for one of
    three or four poles, else None."""
    if device.phase is None and device.poles >= THREE_PHASE_POLES:
        return THREE_PHASE
    return device.phase
