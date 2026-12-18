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

from collections.abc import Iterable, Mapping, Sequence
from typing import Literal, Protocol

#: One element of the supply graph.
type Ref = tuple[Literal["device", "node"], int]
#: A device's colour group: the id of the RCD or RCBO that heads it, or None outside any group.
type Group = int | None

#: A device's phase when it takes all three.
THREE_PHASE = "3-phase"
#: Devices that protect the circuits behind them, and give them their colour group.
PROTECTIVE_KINDS = frozenset({"rcd", "rcbo"})
#: Devices that take no part in protection, which no RCD or RCBO lists as protected.
UNPROTECTED_KINDS = frozenset({"spd", "meter", "terminal"})
#: Devices of this many poles or more take all three phases.
THREE_PHASE_POLES = 3
#: Devices the panel's numbering counts as circuits.
CIRCUIT_KINDS = frozenset({"breaker", "rcbo"})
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
    position: int
    numbering: str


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
    queries share. Supply links to an element the site does not hold are treated as no link,
    and a cycle in the links ends a walk where it closes, so a damaged graph still answers.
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
        self.panels = {panel.id: panel for panel in panels}
        self.rows = {row.id: row for row in rows}
        self.devices = {device.id: device for device in devices}
        self.nodes = {node.id: node for node in nodes}
        self._upstream: dict[Ref, list[Ref]] = {}
        self._order: list[DeviceLike] | None = None
        self._numbers: dict[int, str | None] | None = None
        self._entries: list[tuple[Ref, int]] | None = None
        self._children: dict[Ref, list[Ref]] | None = None
        self._behind: dict[Ref, set[Ref]] = {}
        self._sourced: set[int] | None = None

    def item(self, ref: Ref) -> Supplied:
        """The device or node ``ref`` names."""
        kind, ident = ref
        return self.devices[ident] if kind == "device" else self.nodes[ident]

    def parent(self, ref: Ref) -> Ref | None:
        """What ``ref`` is fed from (or, for a source, connected into), if anything."""
        item = self.item(ref)
        if item.supply_device_id is not None and item.supply_device_id in self.devices:
            return ("device", item.supply_device_id)
        if item.supply_node_id is not None and item.supply_node_id in self.nodes:
            return ("node", item.supply_node_id)
        return None

    def upstream(self, ref: Ref) -> list[Ref]:
        """The chain ``ref`` is fed through, nearest first, not counting ``ref`` itself.

        On a cycle the walk stops where it closes, so ``ref`` appears in its own chain exactly
        when it lies on one (``in_cycle``).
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

    def in_cycle(self, ref: Ref) -> bool:
        """Whether following ``ref``'s supply links leads back to it."""
        return ref in self.upstream(ref)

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
        for kind, ident in self.upstream(ref):
            if kind == "device" and self.devices[ident].kind in PROTECTIVE_KINDS:
                return ident
        return None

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
            rcds = [device.id for device in self.rail_order() if device.kind == "rcd"]
            return PALETTE[rcds.index(head.id) % len(PALETTE)]
        return RCBO_COLOUR

    def protects(self, device_id: int) -> list[int]:
        """The ids of the devices ``device_id`` protects, in rail order; empty unless it is an
        RCD or an RCBO.

        Those are the devices it is the nearest RCD or RCBO upstream of, an RCBO or an inner
        RCD among them, but not the kinds that take no part in protection
        (``UNPROTECTED_KINDS``). An RCBO's own circuit is not counted.
        """
        return [
            device.id
            for device in self.rail_order()
            if device.id != device_id
            and device.kind not in UNPROTECTED_KINDS
            and self.protector_upstream(("device", device.id)) == device_id
        ]

    def printed_phase(self, device_id: int) -> str | None:
        """The phase ``device_id`` is on as printed in its own panel.

        Its own phase when it has one; else "3-phase" when it has three or four poles; else the
        effective phase of the device it is fed from when that is a single phase (a breaker
        behind a 2-pole RCD on L3 is on L3), carried back through the link's phase map when the
        link has one. None when nothing says.
        """
        chain = [self.devices[device_id]]
        for kind, ident in self.upstream(("device", device_id)):
            if kind != "device":
                break
            chain.append(self.devices[ident])
        phases = [_own_phase(device) for device in chain]
        depth = next((i for i, phase in enumerate(phases) if phase is not None), None)
        if depth is None:
            return None
        phase = phases[depth]
        if depth == 0:
            return phase
        if phase not in self.phase_names:
            return None
        for child in reversed(chain[:depth]):
            if child.supply_phase_map:
                back = {parent: own for own, parent in child.supply_phase_map.items()}
                phase = back.get(phase)
                if phase is None:
                    return None
        return phase

    def site_phase(self, device_id: int) -> str | None:
        """``device_id``'s printed phase in the site's terms: mapped through the phase map of
        every supply link on the way up, each turning the fed side's phase into its supply's."""
        phase = self.printed_phase(device_id)
        if phase is None or phase == THREE_PHASE:
            return phase
        ref: Ref = ("device", device_id)
        for element in [ref, *self.upstream(ref)]:
            if self.parent(element) is None:
                break
            phase_map = self.item(element).supply_phase_map
            if phase_map:
                phase = phase_map.get(phase)
                if phase is None:
                    return None
        return phase

    def backed_up(self, ref: Ref) -> bool:
        """Whether a backup unit is upstream of ``ref``."""
        return any(
            kind == "node" and self.nodes[ident].kind == "backup_unit"
            for kind, ident in self.upstream(ref)
        )

    def second_source(self, ref: Ref) -> bool:
        """Whether ``ref`` can be live from a power source (an inverter, a battery…) with its
        supply switched off: whether any source is behind it (``sources``)."""
        return bool(self.sources(ref))

    def sources(self, ref: Ref) -> list[int]:
        """The ids of the source nodes ``ref`` can be live from with its supply switched off,
        in the site's order of nodes.

        A source is behind ``ref`` when it is connected into ``ref`` or anything in its
        upstream chain, and when ``ref`` lies on the source's path back towards the grid: its
        connection point and everything upstream of that, through any backup unit, which
        exports through the main switch while the grid is on.
        """
        return [
            node_id for entry, node_id in self._source_entries() if ref in self._behind_of(entry)
        ]

    def _source_entries(self) -> list[tuple[Ref, int]]:
        """Each source node that is connected into something, as (connection point, node id)."""
        if self._entries is None:
            self._entries = []
            for node in self.nodes.values():
                entry = self.parent(("node", node.id)) if node.kind in SOURCE_KINDS else None
                if entry is not None:
                    self._entries.append((entry, node.id))
        return self._entries

    def _behind_of(self, entry: Ref) -> set[Ref]:
        """What a source connected into ``entry`` is behind: ``entry``, everything upstream of it
        and everything fed through it. Gathered once for each connection point, so naming the
        sources of every element costs one set lookup per source."""
        if entry not in self._behind:
            fed = {entry}
            waiting = [entry]
            while waiting:
                for child in self.children(waiting.pop()):
                    if child not in fed:
                        fed.add(child)
                        waiting.append(child)
            self._behind[entry] = fed.union(self.upstream(entry))
        return self._behind[entry]

    def _panel_devices(self, panel_id: int) -> list[Ref]:
        """The devices in a panel, in rail order."""
        return [
            ("device", device.id)
            for device in self.rail_order()
            if self.rows[device.row_id].panel_id == panel_id
        ]

    def warning_sources(self, panel_id: int) -> list[int]:
        """The ids of the source nodes behind anything in a panel, in the site's order of
        nodes: what its second-power-source warning names."""
        behind = {node_id for ref in self._panel_devices(panel_id) for node_id in self.sources(ref)}
        return [node_id for node_id in self.nodes if node_id in behind]

    def has_source(self) -> bool:
        """Whether the site has a power source (an inverter, a battery…), connected or not."""
        return any(node.kind in SOURCE_KINDS for node in self.nodes.values())

    def needs_warning(self, panel_id: int) -> bool:
        """Whether a panel needs the second-power-source warning: any device in it has one."""
        return bool(self.warning_sources(panel_id))

    def panel_backed_up(self, panel_id: int) -> bool:
        """Whether a backup unit is upstream of anything in a panel."""
        return any(self.backed_up(ref) for ref in self._panel_devices(panel_id))

    def panel_backup_sourced(self, panel_id: int) -> bool:
        """Whether a backup unit that has a source is upstream of anything in a panel: one
        with a source connected into it or into anything downstream of it, which keeps the
        panel live with the grid supply switched off."""
        sourced = self._sourced_backups()
        return any(
            kind == "node" and ident in sourced
            for ref in self._panel_devices(panel_id)
            for kind, ident in self.upstream(ref)
        )

    def _sourced_backups(self) -> set[int]:
        """The ids of the backup units with a source connected into them or into anything they
        feed: those on a source's path back towards the grid."""
        if self._sourced is None:
            paths: set[Ref] = set()
            for entry, _ in self._source_entries():
                paths.add(entry)
                paths.update(self.upstream(entry))
            self._sourced = {
                ident
                for ident, node in self.nodes.items()
                if node.kind == "backup_unit" and ("node", ident) in paths
            }
        return self._sourced

    def rail_order(self) -> list[DeviceLike]:
        """Every device in physical order: panels in order, then their rows, then left to right."""
        if self._order is None:

            def place(device: DeviceLike) -> tuple[int, ...]:
                """Where a device sits, as a key that sorts in rail order."""
                row = self.rows[device.row_id]
                panel = self.panels[row.panel_id]
                return (panel.position, panel.id, row.position, row.id, device.position, device.id)

            self._order = sorted(self.devices.values(), key=place)
        return self._order

    def number(self, device_id: int) -> str | None:
        """The number ``device_id``'s panel gives it, or None for a kind that is not numbered.

        Each panel numbers apart. Breakers and RCBOs count 1, 2, 3… in rail order under
        "sequential" numbering, or by their module position counted across the panel's rows
        (1-based, each row starting where the rows before it end) under "module". RCDs are "RCD
        1", "RCD 2"… in rail order. Other kinds go by their name.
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
        """Every device's number, panel by panel."""
        numbers: dict[int, str | None] = {}
        for panel in self.panels.values():
            rows = sorted(
                (row for row in self.rows.values() if row.panel_id == panel.id),
                key=lambda row: (row.position, row.id),
            )
            offsets: dict[int, int] = {}
            offset = 0
            for row in rows:
                offsets[row.id] = offset
                offset += row.modules
            circuits = rcds = 0
            for device in self.rail_order():
                if device.row_id not in offsets:
                    continue
                if device.kind in CIRCUIT_KINDS:
                    circuits += 1
                    if panel.numbering == "module":
                        numbers[device.id] = str(offsets[device.row_id] + device.position + 1)
                    else:
                        numbers[device.id] = str(circuits)
                elif device.kind == "rcd":
                    rcds += 1
                    numbers[device.id] = f"RCD {rcds}"
                else:
                    numbers[device.id] = None
        return numbers


def _own_phase(device: DeviceLike) -> str | None:
    """The phase a device says it is on without its supply: its own, else "3-phase" for one of
    three or four poles, else None."""
    if device.phase is None and device.poles >= THREE_PHASE_POLES:
        return THREE_PHASE
    return device.phase
