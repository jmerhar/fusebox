"""A site's records as the API answers them, with the values ``topology`` derives."""

from typing import Any

from ..models import Device, Node, Panel
from ..state import SiteState
from ..topology import Ref, Topology
from .schemas import (
    CupboardDetail,
    DeviceDetail,
    DeviceOut,
    NodeDetail,
    NodeOut,
    PanelDetail,
    PanelOut,
    RowOut,
    SiteDetail,
    SiteOut,
)


def derived(topology: Topology, ref: Ref) -> dict[str, Any]:
    """The values derived for a device or node, named as DeviceDetail and NodeDetail name them."""
    values: dict[str, Any] = {
        "protecting_device_id": topology.protecting_device(ref),
        "group": topology.group(ref),
        "group_colour": topology.colour(ref),
        "backed_up": topology.backed_up(ref),
        "second_source": topology.second_source(ref),
    }
    if ref[0] == "device":
        values |= {
            "number": topology.number(ref[1]),
            "display_label": topology.label(ref[1]),
            "printed_phase": topology.printed_phase(ref[1]),
            "site_phase": topology.site_phase(ref[1]),
            "protects": topology.protects(ref[1]),
        }
    return values


def panel_derived(topology: Topology, panel_id: int) -> dict[str, Any]:
    """The values derived for a panel, named as PanelDetail names them."""
    return {
        "needs_warning": topology.needs_warning(panel_id),
        "warning_sources": topology.warning_sources(panel_id),
        "backed_up": topology.panel_backed_up(panel_id),
        "backup_sourced": topology.panel_backup_sourced(panel_id),
    }


def cupboard_detail(topology: Topology, panel_ids: list[int]) -> CupboardDetail:
    """A cupboard, given as its panels' ids in the site's order, with its warning."""
    return CupboardDetail(
        name=topology.panels[panel_ids[0]].cupboard,
        panel_ids=panel_ids,
        needs_warning=topology.cupboard_needs_warning(panel_ids),
        warning_sources=topology.cupboard_warning_sources(panel_ids),
        backup_sourced=topology.cupboard_backup_sourced(panel_ids),
    )


def device_detail(topology: Topology, device: Device) -> DeviceDetail:
    """A device with its derived values."""
    return DeviceDetail(
        **DeviceOut.model_validate(device).model_dump(), **derived(topology, ("device", device.id))
    )


def node_detail(topology: Topology, node: Node) -> NodeDetail:
    """A node with its derived values."""
    return NodeDetail(
        **NodeOut.model_validate(node).model_dump(), **derived(topology, ("node", node.id))
    )


def panel_detail(state: SiteState, topology: Topology, panel: Panel) -> PanelDetail:
    """A panel with its rows in order and its derived values."""
    return PanelDetail(
        **PanelOut.model_validate(panel).model_dump(),
        **panel_derived(topology, panel.id),
        rows=[RowOut.model_validate(row) for row in state.panel_rows(panel.id)],
    )


def site_detail(state: SiteState) -> SiteDetail:
    """The whole site: settings, panels in order, cupboards, devices in rail order, and nodes."""
    topology = state.topology()
    return SiteDetail(
        **SiteOut.model_validate(state.site).model_dump(),
        panels=[panel_detail(state, topology, panel) for panel in state.panels],
        cupboards=[cupboard_detail(topology, ids) for ids in topology.cupboards()],
        devices=[device_detail(topology, device) for device in topology.rail_order()],
        nodes=[node_detail(topology, node) for node in state.nodes],
    )
