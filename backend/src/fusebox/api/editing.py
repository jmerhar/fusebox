"""What the routers that change a site share: locking and loading it, applying a body, and
deleting.

Writes to one site run one at a time. A write's first statement takes SQLite's write lock
(``lock``), before it reads anything it checks, so it validates against the state it commits
on: a second write to any site waits for the first to commit, then reads what that left. It
waits in the process, for its turn (``deps.take_turn``), which ``lock`` takes first. A
write also carries the site's revision as its client read it, compared under the lock, so a
client working from an outdated copy is refused instead of overwriting what it has not seen.
"""

from collections.abc import Iterable

from fastapi import HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from ..history import Recorder, snapshot
from ..models import (
    Base,
    Cupboard,
    Device,
    Node,
    Panel,
    Row,
    Site,
    StickerTemplate,
    WarningSticker,
)
from ..state import SiteState, load_site
from ..validation import Invalid
from .deps import not_found, take_turn


async def lock(db: AsyncSession, site_id: int) -> Site:
    """Take the database's write lock for this transaction, and return the site as it stands.

    The statement changes nothing, and is a write only so that SQLite takes its lock: any other
    write waits here until this transaction ends. 404 when the site is not there.
    """
    await take_turn(db)
    taken = await db.execute(text("UPDATE site SET id = id WHERE id = :id"), {"id": site_id})
    if taken.rowcount == 0:  # type: ignore[attr-defined]
        raise not_found()
    return await db.get_one(Site, site_id)


async def lock_template(db: AsyncSession, template_id: int) -> StickerTemplate | None:
    """Take the database's write lock, as ``lock`` does, through a sticker template, and return
    the template, or None when it is not there.

    A template is shared by every site, so a write that checks one (a site taking it as its
    default, or the template's deletion checking no site has it) reads it under the lock: the
    template cannot be deleted between the check and the write that relies on it.
    """
    await take_turn(db)
    statement = text("UPDATE sticker_template SET id = id WHERE id = :id")
    taken = await db.execute(statement, {"id": template_id})
    if taken.rowcount == 0:  # type: ignore[attr-defined]
        return None
    return await db.get_one(StickerTemplate, template_id)


async def first_template(db: AsyncSession) -> int | None:
    """The template a new site takes when it names none, made or imported: the one with the
    lowest id, the seeded Avery L7168 while it exists; None when there is no template.

    It is taken under the write lock (``lock_template``), so it cannot be deleted before the
    site is written. One deleted between reading it and taking the lock gives way to the
    lowest id left, read again under the lock.
    """
    while (first := await db.scalar(select(func.min(StickerTemplate.id)))) is not None:
        if await lock_template(db, first) is not None:
            return first
    return None


def check_revision(site: Site, revision: int) -> None:
    """409 ``site_changed`` when ``site`` has changed since its client read it at ``revision``."""
    if site.revision != revision:
        raise HTTPException(status.HTTP_409_CONFLICT, "site_changed")


async def _load_locked(db: AsyncSession, site_id: int) -> SiteState:
    """The whole site, under the write lock, whatever its revision; a 404 when it is not there."""
    return await load_site(db, await lock(db, site_id))


async def load(db: AsyncSession, site_id: int, revision: int) -> SiteState:
    """The whole site, under the write lock, as its client read it at ``revision``: a 404 when
    it is not there, a 409 ``site_changed`` when it has changed since."""
    state = await _load_locked(db, site_id)
    check_revision(state.site, revision)
    return state


async def load_holding[T: (Cupboard, WarningSticker, Panel, Row, Device, Node)](
    db: AsyncSession, model: type[T], ident: int, revision: int
) -> tuple[SiteState, T]:
    """The whole site that holds a cupboard, sticker, panel, row, device or node, under the
    write lock, and that
    record, as the client read the site at ``revision``: a 404 when either is not there, a 409
    ``site_changed`` when the site has changed since.

    Only the site's id is read before the lock, and a record never moves to another site, so
    the record returned is the one the locked load found. A record deleted meanwhile is not
    found, whatever the revision.
    """
    if model is Row:
        owner = select(Panel.site_id).join(Row, Row.panel_id == Panel.id).where(Row.id == ident)
    elif model is WarningSticker:
        owner = (
            select(Cupboard.site_id)
            .join(WarningSticker, WarningSticker.cupboard_id == Cupboard.id)
            .where(WarningSticker.id == ident)
        )
    else:
        owner = select(model.site_id).where(model.id == ident)  # type: ignore[attr-defined]
    site_id = await db.scalar(owner)
    if site_id is None:
        raise not_found()
    state = await _load_locked(db, site_id)
    record = state.find(model, ident)
    if record is None:
        raise not_found()
    check_revision(state.site, revision)
    return state, record


def apply(record: Base, body: BaseModel, *, skip: Iterable[str] = ()) -> None:
    """Set ``record``'s columns from every field of ``body`` but those in ``skip``."""
    for key, value in body.model_dump(exclude=set(skip)).items():
        setattr(record, key, value)


#: The records kept in order among their siblings by a position.
type Ordered = Cupboard | WarningSticker | Panel | Row


def place(record: Ordered) -> tuple[int, int]:
    """Where a cupboard, sticker, panel or row comes among its siblings, as a key that sorts
    them in order."""
    return (record.position, record.id)


def renumber(
    recorder: Recorder,
    entity: str,
    records: Iterable[Ordered],
    *,
    unrecorded: Ordered | None = None,
) -> None:
    """Number ``records``' positions from 0 in the order given, and record each one that moved,
    apart from ``unrecorded``, whose caller records it with the rest of its change."""
    for position, record in enumerate(records):
        before = snapshot(record)
        record.position = position
        if record is not unrecorded:
            recorder.updated(entity, record, before)


def arrange(
    recorder: Recorder,
    entity: str,
    siblings: Iterable[Ordered],
    record: Ordered,
    position: int,
) -> None:
    """Put ``record`` at ``position`` among ``siblings`` (past the last, last), and number them
    all from 0, so no two share a position; record each sibling that moved.

    ``record`` may be among ``siblings`` or new. Its own position is set for its caller to
    record with the rest of its change.
    """
    order = [sibling for sibling in sorted(siblings, key=place) if sibling is not record]
    order.insert(min(position, len(order)), record)
    renumber(recorder, entity, order, unrecorded=record)


def reorder(recorder: Recorder, entity: str, records: Iterable[Ordered], ids: list[int]) -> None:
    """Put ``records`` in the order of ``ids``, numbering their positions from 0, and record
    each one that moved.

    ``ids`` must name each of ``records`` exactly once: 422 ``bad_order`` otherwise.
    """
    by_id = {record.id: record for record in records}
    if len(ids) != len(by_id) or set(ids) != set(by_id):
        raise Invalid("bad_order")
    renumber(recorder, entity, [by_id[ident] for ident in ids])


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
    doomed_devices.sort(key=lambda device: -topology.depth(("device", device.id)))
    for entity, item in [
        *(("device", device) for device in doomed_devices),
        *(("node", node) for node in doomed_nodes),
    ]:
        recorder.deleted(entity, item)
        await db.delete(item)
        await db.flush()
    state.devices = [device for device in state.devices if device.id not in device_ids]
    state.nodes = [node for node in state.nodes if node.id not in node_ids]
