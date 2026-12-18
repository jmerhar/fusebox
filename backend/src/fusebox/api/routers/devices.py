"""The devices on a site's rows and the supply nodes outside its panels.

Every write carries the site's revision as its client read it (``Revision``), and is refused
with 409 ``site_changed`` when the site has changed since.
"""

from fastapi import APIRouter, status

from ...history import Recorder, snapshot
from ...models import Device, Node
from ...validation import check_device, check_room, check_supply, check_supply_phase
from ..deps import DbDep, PathId, Revision, SessionFirst, UserDep
from ..editing import apply, load, load_holding, remove
from ..schemas import DeviceDetail, DeviceIn, NodeDetail, NodeIn
from ..views import device_detail, node_detail

router = APIRouter(tags=["devices"], route_class=SessionFirst)


@router.post("/sites/{site_id}/devices", status_code=status.HTTP_201_CREATED)
async def create_device(
    site_id: PathId, body: DeviceIn, revision: Revision, user: UserDep, db: DbDep
) -> DeviceDetail:
    """Put a device on one of the site's rows; ``too_many_devices`` when the site holds as
    many as a site can."""
    state = await load(db, site_id, revision)
    check_room(state, Device)
    device = Device(site_id=site_id)
    apply(device, body)
    check_device(state, device)
    check_supply(state, device, None)
    check_supply_phase(state, device)
    db.add(device)
    await db.flush()
    Recorder(db, user, state.site).created("device", device)
    state.devices.append(device)
    return device_detail(state.topology(), device)


@router.put("/devices/{device_id}")
async def update_device(
    device_id: PathId, body: DeviceIn, revision: Revision, user: UserDep, db: DbDep
) -> DeviceDetail:
    """Change a device, move it along its rail or to another row, or change its supply."""
    state, device = await load_holding(db, Device, device_id, revision)
    before = snapshot(device)
    apply(device, body)
    check_device(state, device)
    check_supply(state, device, ("device", device.id))
    check_supply_phase(state, device, downstream=True)
    Recorder(db, user, state.site).updated("device", device, before)
    await db.flush()
    return device_detail(state.topology(), device)


@router.delete("/devices/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_device(device_id: PathId, revision: Revision, user: UserDep, db: DbDep) -> None:
    """Delete a device; whatever was fed from it loses its supply."""
    state, device = await load_holding(db, Device, device_id, revision)
    await remove(db, state, Recorder(db, user, state.site), devices=[device])


@router.post("/sites/{site_id}/nodes", status_code=status.HTTP_201_CREATED)
async def create_node(
    site_id: PathId, body: NodeIn, revision: Revision, user: UserDep, db: DbDep
) -> NodeDetail:
    """Add supply equipment outside the panels; ``too_many_nodes`` when the site holds as
    many as a site can."""
    state = await load(db, site_id, revision)
    check_room(state, Node)
    node = Node(site_id=site_id)
    apply(node, body)
    check_supply(state, node, None)
    db.add(node)
    await db.flush()
    Recorder(db, user, state.site).created("node", node)
    state.nodes.append(node)
    return node_detail(state.topology(), node)


@router.put("/nodes/{node_id}")
async def update_node(
    node_id: PathId, body: NodeIn, revision: Revision, user: UserDep, db: DbDep
) -> NodeDetail:
    """Change a node or its supply."""
    state, node = await load_holding(db, Node, node_id, revision)
    before = snapshot(node)
    apply(node, body)
    check_supply(state, node, ("node", node.id))
    Recorder(db, user, state.site).updated("node", node, before)
    await db.flush()
    return node_detail(state.topology(), node)


@router.delete("/nodes/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_node(node_id: PathId, revision: Revision, user: UserDep, db: DbDep) -> None:
    """Delete a node; whatever was fed from it, or connected into it, loses its supply."""
    state, node = await load_holding(db, Node, node_id, revision)
    await remove(db, state, Recorder(db, user, state.site), nodes=[node])
