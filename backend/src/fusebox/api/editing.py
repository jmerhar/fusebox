"""What the routers that change a site share: loading it, applying a body, and deleting."""

from collections.abc import Iterable

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from ..history import Recorder, snapshot
from ..models import Base, Device, Node, Site
from ..state import SiteState, load_site
from .deps import get_or_404


async def load(db: AsyncSession, site_id: int) -> SiteState:
    """The whole site, or a 404."""
    return await load_site(db, await get_or_404(db, Site, site_id))


def apply(record: Base, body: BaseModel, *, skip: Iterable[str] = ()) -> None:
    """Set ``record``'s columns from every field of ``body`` but those in ``skip``."""
    for key, value in body.model_dump(exclude=set(skip)).items():
        setattr(record, key, value)


def after_last(positions: Iterable[int]) -> int:
    """The position after the last of ``positions``, or 0 when there are none."""
    return max(positions, default=-1) + 1


async def remove(
    db: AsyncSession,
    state: SiteState,
    recorder: Recorder,
    devices: Iterable[Device] = (),
    nodes: Iterable[Node] = (),
) -> None:
    """Delete ``devices`` and ``nodes``, recording it, after cutting what is fed from them.

    Whatever else was fed from one of them loses its supply and phase map, recorded first, so
    undo restores the supply after the deleted record. Of the devices, those deeper in the
    supply graph go first, so one fed from another is deleted, and recorded, before it.
    """
    doomed_devices = list(devices)
    doomed_nodes = list(nodes)
    device_ids = {device.id for device in doomed_devices}
    node_ids = {node.id for node in doomed_nodes}
    survivors: list[tuple[str, Device | Node]] = [
        *(("device", device) for device in state.devices if device.id not in device_ids),
        *(("node", node) for node in state.nodes if node.id not in node_ids),
    ]
    for entity, item in survivors:
        if item.supply_device_id in device_ids or item.supply_node_id in node_ids:
            before = snapshot(item)
            item.supply_device_id = item.supply_node_id = item.supply_phase_map = None
            recorder.updated(entity, item, before)
    await db.flush()
    topology = state.topology()
    doomed_devices.sort(key=lambda device: -len(topology.upstream(("device", device.id))))
    for entity, item in [
        *(("device", device) for device in doomed_devices),
        *(("node", node) for node in doomed_nodes),
    ]:
        recorder.deleted(entity, item)
        await db.delete(item)
        await db.flush()
    state.devices = [device for device in state.devices if device.id not in device_ids]
    state.nodes = [node for node in state.nodes if node.id not in node_ids]
