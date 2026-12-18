"""The devices on a site's rows and the supply nodes outside its panels."""

from fastapi import APIRouter, status

from ...history import Recorder, snapshot
from ...models import Device, Node
from ...validation import check_device, check_supply
from ..deps import DbDep, UserDep, get_or_404
from ..editing import apply, load, remove
from ..schemas import DeviceDetail, DeviceIn, NodeDetail, NodeIn
from ..views import device_detail, node_detail

router = APIRouter(tags=["devices"])


@router.post("/sites/{site_id}/devices", status_code=status.HTTP_201_CREATED)
async def create_device(site_id: int, body: DeviceIn, user: UserDep, db: DbDep) -> DeviceDetail:
    """Put a device on one of the site's rows."""
    state = await load(db, site_id)
    device = Device(site_id=site_id)
    apply(device, body)
    check_device(state, device)
    check_supply(state, device, None)
    db.add(device)
    await db.flush()
    Recorder(db, user, state.site).created("device", device)
    state.devices.append(device)
    return device_detail(state.topology(), device)


@router.put("/devices/{device_id}")
async def update_device(device_id: int, body: DeviceIn, user: UserDep, db: DbDep) -> DeviceDetail:
    """Change a device, move it along its rail or to another row, or change its supply."""
    found = await get_or_404(db, Device, device_id)
    state = await load(db, found.site_id)
    device = next(device for device in state.devices if device.id == device_id)
    before = snapshot(device)
    apply(device, body)
    check_device(state, device)
    check_supply(state, device, ("device", device.id))
    Recorder(db, user, state.site).updated("device", device, before)
    await db.flush()
    return device_detail(state.topology(), device)


@router.delete("/devices/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_device(device_id: int, user: UserDep, db: DbDep) -> None:
    """Delete a device; whatever was fed from it loses its supply."""
    found = await get_or_404(db, Device, device_id)
    state = await load(db, found.site_id)
    await remove(db, state, Recorder(db, user, state.site), devices=[found])


@router.post("/sites/{site_id}/nodes", status_code=status.HTTP_201_CREATED)
async def create_node(site_id: int, body: NodeIn, user: UserDep, db: DbDep) -> NodeDetail:
    """Add supply equipment outside the panels."""
    state = await load(db, site_id)
    node = Node(site_id=site_id)
    apply(node, body)
    check_supply(state, node, None)
    db.add(node)
    await db.flush()
    Recorder(db, user, state.site).created("node", node)
    state.nodes.append(node)
    return node_detail(state.topology(), node)


@router.put("/nodes/{node_id}")
async def update_node(node_id: int, body: NodeIn, user: UserDep, db: DbDep) -> NodeDetail:
    """Change a node or its supply."""
    found = await get_or_404(db, Node, node_id)
    state = await load(db, found.site_id)
    node = next(node for node in state.nodes if node.id == node_id)
    before = snapshot(node)
    apply(node, body)
    check_supply(state, node, ("node", node.id))
    Recorder(db, user, state.site).updated("node", node, before)
    await db.flush()
    return node_detail(state.topology(), node)


@router.delete("/nodes/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_node(node_id: int, user: UserDep, db: DbDep) -> None:
    """Delete a node; whatever was fed from it, or connected into it, loses its supply."""
    found = await get_or_404(db, Node, node_id)
    state = await load(db, found.site_id)
    await remove(db, state, Recorder(db, user, state.site), nodes=[found])
