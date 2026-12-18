"""The rules a site's records keep, checked against the whole site before a change is saved.

Each failure is an ``Invalid`` carrying a stable code, which the API answers as a 422 with that
code as its ``detail``.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import TYPE_CHECKING

from .models import Device, Node, Row
from .state import SiteState
from .topology import PROTECTIVE_KINDS, THREE_PHASE, Ref

if TYPE_CHECKING:
    from .api.schemas import TemplateIn

#: Fields that only some kinds of device carry, and those kinds.
KIND_FIELDS: dict[str, frozenset[str]] = {
    "sensitivity_ma": PROTECTIVE_KINDS,
    "rcd_type": PROTECTIVE_KINDS,
    "colour": PROTECTIVE_KINDS,
    "spd_type": frozenset({"spd"}),
    "spd_config": frozenset({"spd"}),
    "spd_signalling": frozenset({"spd"}),
}


class Invalid(Exception):
    """A change that would break one of the rules; ``code`` says which, and ``at``, when given,
    where in the request's body, as a path of keys and list indexes like FastAPI's ``loc``."""

    def __init__(self, code: str, at: Sequence[str | int] | None = None) -> None:
        super().__init__(code)
        self.code = code
        self.at = list(at) if at is not None else None


def check_template(template: TemplateIn) -> None:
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


def check_supply(state: SiteState, item: Device | Node, ref: Ref | None) -> None:
    """``item``'s supply names at most one device or node, of its own site, with a phase map
    that permutes the site's phases, and leads to no cycle.

    ``ref`` is the item's own reference, or None for one not saved yet, which nothing can be
    fed from and so cannot close a cycle. ``item`` must already be among ``state``'s records
    when it has a ``ref``, so the cycle check sees its new supply.
    """
    if item.supply_device_id is not None and item.supply_node_id is not None:
        raise Invalid("supply_both")
    if item.supply_device_id is not None and item.supply_device_id not in {
        device.id for device in state.devices
    }:
        raise Invalid("supply_other_site")
    if item.supply_node_id is not None and item.supply_node_id not in {
        node.id for node in state.nodes
    }:
        raise Invalid("supply_other_site")
    phase_map = item.supply_phase_map
    if phase_map is not None:
        names = sorted(state.site.phase_names)
        fed = item.supply_device_id is not None or item.supply_node_id is not None
        if not fed or sorted(phase_map) != names or sorted(phase_map.values()) != names:
            raise Invalid("bad_phase_map")
    if ref is not None and state.topology().in_cycle(ref):
        raise Invalid("supply_cycle")


def check_device(state: SiteState, device: Device) -> None:
    """``device``'s fields suit its kind, its phase is one the site knows, and it sits on a row
    of its own site inside the row's modules without overlapping another device."""
    for field, kinds in KIND_FIELDS.items():
        if device.kind not in kinds and getattr(device, field) not in (None, False):
            raise Invalid("field_not_for_kind")
    if device.phase is not None and device.phase not in [*state.site.phase_names, THREE_PHASE]:
        raise Invalid("bad_phase")
    row = next((row for row in state.rows if row.id == device.row_id), None)
    if row is None:
        raise Invalid("row_other_site")
    if device.position + device.span > row.modules:
        raise Invalid("device_outside_row")
    for other in state.row_devices(row.id):
        if other is not device and (
            other.position < device.position + device.span
            and device.position < other.position + other.span
        ):
            raise Invalid("device_overlap")


def check_row(state: SiteState, row: Row) -> None:
    """Every device on ``row`` still fits inside its modules."""
    if any(device.position + device.span > row.modules for device in state.row_devices(row.id)):
        raise Invalid("device_outside_row")
