"""The rules a site's records keep, checked against the whole site before a change is saved.

Each failure is an ``Invalid`` carrying a stable code, which the API answers as a 422 with that
code as its ``detail``.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from functools import cached_property
from typing import Protocol

from .models import Cupboard, Device, Node, Panel, Row, WarningSticker
from .state import SiteState
from .topology import PROTECTIVE_KINDS, THREE_PHASE, THREE_PHASE_POLES, Ref, Topology

#: The most devices and the most supply nodes a site holds, each far more than a house has.
MAX_DEVICES = 2000
MAX_NODES = 200
#: The most panels a site holds, and the most rows a panel holds.
MAX_PANELS = 100
MAX_ROWS = 50
#: The cupboards a site holds, as many as its panels can fill.
MAX_CUPBOARDS = MAX_PANELS
#: The warning stickers one cupboard carries (one per language, say).
MAX_STICKERS = 5

#: Fields that only some kinds of device carry, and those kinds.
KIND_FIELDS: dict[str, frozenset[str]] = {
    "sensitivity_ma": PROTECTIVE_KINDS,
    "rcd_type": PROTECTIVE_KINDS,
    "colour": PROTECTIVE_KINDS,
    "spd_type": frozenset({"spd"}),
    "spd_config": frozenset({"spd"}),
    "spd_signalling": frozenset({"spd"}),
}


class TemplateLike(Protocol):
    """What the template check reads from a sheet of labels, in millimetres."""

    page_width_mm: float
    page_height_mm: float
    label_width_mm: float
    label_height_mm: float
    columns: int
    rows: int
    margin_left_mm: float
    margin_top_mm: float
    gap_x_mm: float
    gap_y_mm: float


class Invalid(Exception):
    """A change that would break one of the rules; ``code`` says which, and ``at``, when given,
    where in the request's body, as a path of keys and list indexes like FastAPI's ``loc``."""

    def __init__(self, code: str, at: Sequence[str | int] | None = None) -> None:
        super().__init__(code)
        self.code = code
        self.at = list(at) if at is not None else None


class Lookup:
    """What the checks ask of a site loaded whole, each part gathered the first time it is
    asked for, so checking many records gathers it once. It holds while the site's records
    and their supplies stay as they were when it was first asked."""

    def __init__(self, state: SiteState) -> None:
        self.state = state

    @cached_property
    def devices(self) -> dict[int, Device]:
        """The site's devices by id."""
        return {device.id: device for device in self.state.devices}

    @cached_property
    def node_ids(self) -> frozenset[int]:
        """The ids of the site's nodes."""
        return frozenset(node.id for node in self.state.nodes)

    @cached_property
    def rows(self) -> dict[int, Row]:
        """The site's rows by id."""
        return {row.id: row for row in self.state.rows}

    @cached_property
    def on_row(self) -> dict[int, list[Device]]:
        """The devices on each of the site's rows, by the row's id."""
        devices: dict[int, list[Device]] = defaultdict(list)
        for device in self.state.devices:
            devices[device.row_id].append(device)
        return devices

    @cached_property
    def topology(self) -> Topology:
        """The site's derived values."""
        return self.state.topology()


def check_room(
    state: SiteState,
    model: type[Cupboard | WarningSticker | Panel | Row | Device | Node],
    owner_id: int | None = None,
) -> None:
    """The site has room for one more cupboard (``too_many_cupboards``), sticker in the cupboard
    ``owner_id`` (``too_many_stickers``), panel (``too_many_panels``), row in the panel
    ``owner_id`` (``too_many_rows``), device (``too_many_devices``) or node
    (``too_many_nodes``)."""
    if model is Cupboard and len(state.cupboards) >= MAX_CUPBOARDS:
        raise Invalid("too_many_cupboards")
    if (
        model is WarningSticker
        and owner_id is not None
        and len(state.cupboard_stickers(owner_id)) >= MAX_STICKERS
    ):
        raise Invalid("too_many_stickers")
    if model is Panel and len(state.panels) >= MAX_PANELS:
        raise Invalid("too_many_panels")
    if model is Row and owner_id is not None and len(state.panel_rows(owner_id)) >= MAX_ROWS:
        raise Invalid("too_many_rows")
    if model is Device and len(state.devices) >= MAX_DEVICES:
        raise Invalid("too_many_devices")
    if model is Node and len(state.nodes) >= MAX_NODES:
        raise Invalid("too_many_nodes")


def check_template(template: TemplateLike) -> None:
    """The grid of labels, with its margins and gaps, fits on the page."""
    width = template.margin_left_mm + template.columns * template.label_width_mm
    height = template.margin_top_mm + template.rows * template.label_height_mm
    width += (template.columns - 1) * template.gap_x_mm
    height += (template.rows - 1) * template.gap_y_mm
    # A hundredth of a millimetre's slack for sheets measured to the edge.
    if width > template.page_width_mm + 0.01 or height > template.page_height_mm + 0.01:
        raise Invalid("template_does_not_fit")


def check_phase_names(names: Sequence[str]) -> None:
    """Three names that differ in more than case, none of them the word for all three phases
    in any case."""
    folded = [name.casefold() for name in names]
    if len(set(folded)) != len(folded) or THREE_PHASE in folded:
        raise Invalid("bad_phase_names")


def check_supply(
    state: SiteState, item: Device | Node, ref: Ref | None, lookup: Lookup | None = None
) -> None:
    """``item``'s supply names at most one device or node, of its own site and not a surge
    protector, which takes no part in supply, with a phase map that permutes the site's
    phases, and leads to no cycle.

    ``ref`` is the item's own reference, or None for one not saved yet, which nothing can be
    fed from and so cannot close a cycle. ``item`` must already be among ``state``'s records
    when it has a ``ref``, so the cycle check sees its new supply. ``lookup``, when given, is
    the site's, shared between the checks of many records.
    """
    lookup = lookup or Lookup(state)
    if item.supply_device_id is not None and item.supply_node_id is not None:
        raise Invalid("supply_both")
    if item.supply_device_id is not None and item.supply_device_id not in lookup.devices:
        raise Invalid("supply_other_site")
    if item.supply_node_id is not None and item.supply_node_id not in lookup.node_ids:
        raise Invalid("supply_other_site")
    if item.supply_device_id is not None and lookup.devices[item.supply_device_id].kind == "spd":
        raise Invalid("supply_is_spd")
    phase_map = item.supply_phase_map
    if phase_map is not None:
        names = sorted(state.site.phase_names)
        fed = item.supply_device_id is not None or item.supply_node_id is not None
        if not fed or sorted(phase_map) != names or sorted(phase_map.values()) != names:
            raise Invalid("bad_phase_map")
    if ref is not None and ref in lookup.topology.in_cycles:
        raise Invalid("supply_cycle")


def check_device(state: SiteState, device: Device, lookup: Lookup | None = None) -> None:
    """``device``'s fields suit its kind, its phase is one the site knows and suits its poles
    ("3-phase" with three or four, a single phase with one or two), and it sits on a row of its
    own site inside the row's modules without overlapping another device. ``lookup``, when
    given, is the site's, shared between the checks of many records."""
    lookup = lookup or Lookup(state)
    for field, kinds in KIND_FIELDS.items():
        if device.kind not in kinds and getattr(device, field) not in (None, False):
            raise Invalid("field_not_for_kind")
    if device.phase is not None and device.phase not in [*state.site.phase_names, THREE_PHASE]:
        raise Invalid("bad_phase")
    if device.phase is not None and (device.phase == THREE_PHASE) != (
        device.poles >= THREE_PHASE_POLES
    ):
        raise Invalid("phase_poles")
    row = lookup.rows.get(device.row_id)
    if row is None:
        raise Invalid("row_other_site")
    if device.position + device.span > row.modules:
        raise Invalid("device_outside_row")
    for other in lookup.on_row[row.id]:
        if other is not device and (
            other.position < device.position + device.span
            and device.position < other.position + other.span
        ):
            raise Invalid("device_overlap")


def check_supply_phase(
    state: SiteState, device: Device, lookup: Lookup | None = None, *, downstream: bool = False
) -> None:
    """``device``'s own single phase, when it has one, is the one the device it is fed from is
    on, carried through the link's phase map: ``supply_phase_mismatch`` otherwise. A supply on
    all three phases, or on none known, takes any. With ``downstream``, so is each device fed
    through ``device``, whose supply may take its phase from it.

    ``device`` must already be among ``state``'s records for ``downstream``. ``lookup``, when
    given, is the site's, shared between the checks of many records.
    """
    lookup = lookup or Lookup(state)
    topology = lookup.topology
    devices = [device]
    if downstream:
        fed = topology.downstream(("device", device.id))
        devices.extend(lookup.devices[ident] for kind, ident in fed if kind == "device")
    for each in devices:
        supply = lookup.devices.get(each.supply_device_id or 0)
        if each.phase in (None, THREE_PHASE) or supply is None:
            continue
        theirs = topology.printed_phase(supply.id)
        ours = (each.supply_phase_map or {}).get(each.phase, each.phase)
        if theirs not in (None, THREE_PHASE) and ours != theirs:
            raise Invalid("supply_phase_mismatch")


def check_row(state: SiteState, row: Row) -> None:
    """Every device on ``row`` still fits inside its modules."""
    if any(device.position + device.span > row.modules for device in state.row_devices(row.id)):
        raise Invalid("device_outside_row")
