"""A site's records as the API answers them, with the values ``topology`` derives."""

from ..models import Device, Node, Panel
from ..state import SiteState
from ..topology import Topology
from .schemas import (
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


def device_detail(topology: Topology, device: Device) -> DeviceDetail:
    """A device with its derived values."""
    ref = ("device", device.id)
    return DeviceDetail(
        **DeviceOut.model_validate(device).model_dump(),
        protecting_device_id=topology.protecting_device(ref),
        group=topology.group(ref),
        group_colour=topology.colour(ref),
        backed_up=topology.backed_up(ref),
        second_source=topology.second_source(ref),
        number=topology.number(device.id),
        display_label=topology.label(device.id),
        printed_phase=topology.printed_phase(device.id),
        site_phase=topology.site_phase(device.id),
        protects=topology.protects(device.id),
    )


def node_detail(topology: Topology, node: Node) -> NodeDetail:
    """A node with its derived values."""
    ref = ("node", node.id)
    return NodeDetail(
        **NodeOut.model_validate(node).model_dump(),
        protecting_device_id=topology.protecting_device(ref),
        group=topology.group(ref),
        group_colour=topology.colour(ref),
        backed_up=topology.backed_up(ref),
        second_source=topology.second_source(ref),
    )


def panel_detail(state: SiteState, topology: Topology, panel: Panel) -> PanelDetail:
    """A panel with its rows in order and whether it needs the warning."""
    return PanelDetail(
        **PanelOut.model_validate(panel).model_dump(),
        needs_warning=topology.needs_warning(panel.id),
        warning_sources=topology.warning_sources(panel.id),
        backed_up=topology.panel_backed_up(panel.id),
        backup_sourced=topology.panel_backup_sourced(panel.id),
        rows=[RowOut.model_validate(row) for row in state.panel_rows(panel.id)],
    )


def site_detail(state: SiteState) -> SiteDetail:
    """The whole site: settings, panels in order, devices in rail order, and nodes."""
    topology = state.topology()
    return SiteDetail(
        **SiteOut.model_validate(state.site).model_dump(),
        panels=[panel_detail(state, topology, panel) for panel in state.panels],
        devices=[device_detail(topology, device) for device in topology.rail_order()],
        nodes=[node_detail(topology, node) for node in state.nodes],
    )
