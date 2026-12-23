"""A site's history: every change recorded with the record before and after, and undo.

A change is written in the same transaction as what it records, and holds the record's stored
columns (not its derived values), so undo can put them back exactly. The changes one request
makes share a batch, recorded in the order that lets undo revert them newest first: when
something is deleted, what was fed from it loses its supply before it goes, and of the devices
deleted together, those fed from another go before it.
"""

from __future__ import annotations

import copy
import uuid
from typing import Any

from sqlalchemy import func, inspect, select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import (
    Base,
    Change,
    Cupboard,
    Device,
    Node,
    Panel,
    Row,
    Site,
    StickerTemplate,
    User,
    WarningSticker,
    utcnow,
)

#: Each recorded entity's table.
MODELS: dict[str, type[Base]] = {
    "site": Site,
    "cupboard": Cupboard,
    "sticker": WarningSticker,
    "panel": Panel,
    "row": Row,
    "device": Device,
    "node": Node,
}
#: Columns kept apart from what a record holds, which a snapshot leaves out and undo leaves
#: alone: the ORM's timestamps, and the site's revision, which only ever counts up.
MAINTAINED = frozenset({"created_at", "updated_at", "revision"})


class NothingToUndo(Exception):
    """The site has no change left that undo can revert."""


class NothingToRedo(Exception):
    """The site has no undone change that redo can bring back."""


def snapshot(record: Base) -> dict[str, Any]:
    """``record``'s stored columns, as JSON, apart from the ones the ORM maintains."""
    return {
        attribute.key: copy.deepcopy(getattr(record, attribute.key))
        for attribute in inspect(record).mapper.column_attrs
        if attribute.key not in MAINTAINED
    }


class Recorder:
    """Records one request's changes to a site, as one batch, and marks the site changed when
    anything is recorded: its ``updated_at``, and its ``revision`` once for the batch."""

    def __init__(self, db: AsyncSession, user: User | None, site: Site) -> None:
        self.db = db
        self.user_id = user.id if user else None
        self.site = site
        self.batch = uuid.uuid4().hex
        self.counted = False
        self.first: Change | None = None

    def created(self, entity: str, record: Base) -> None:
        """Record that ``record`` was made; it must have its id."""
        self._add(entity, record, "create", None, snapshot(record))

    def updated(self, entity: str, record: Base, before: dict[str, Any]) -> None:
        """Record that ``record`` changed from ``before`` (its snapshot); nothing if it did not."""
        after = snapshot(record)
        if after != before:
            self._add(entity, record, "update", before, after)

    def deleted(self, entity: str, record: Base) -> None:
        """Record that ``record`` is about to be deleted."""
        self._add(entity, record, "delete", snapshot(record), None)

    def summarise(self, summary: dict[str, Any]) -> None:
        """Say what the whole batch did, on its first change, which the history shows in place
        of its changes; the batch must have one."""
        assert self.first is not None
        self.first.summary = summary

    def _add(
        self,
        entity: str,
        record: Base,
        action: str,
        before: dict[str, Any] | None,
        after: dict[str, Any] | None,
    ) -> None:
        """Add the change row."""
        self.site.updated_at = utcnow()
        if not self.counted:
            self.site.revision += 1
            self.counted = True
        change = Change(
            site_id=self.site.id,
            user_id=self.user_id,
            batch=self.batch,
            entity=entity,
            entity_id=record.id,  # type: ignore[attr-defined]
            action=action,
            before=before,
            after=after,
        )
        self.first = self.first or change
        self.db.add(change)


async def undoable(db: AsyncSession, site_id: int, limit: int | None = None) -> list[Change]:
    """The changes undo would revert next, newest first: the site's newest batch not yet undone,
    its first ``limit`` changes when given. Empty when nothing is left to undo but the site's own
    creation, where undo stops.
    """
    newest = await db.scalar(
        select(Change.batch)
        .where(Change.site_id == site_id, Change.undone.is_(False))
        .order_by(Change.id.desc())
        .limit(1)
    )
    if newest is None or await db.scalar(
        select(Change.id)
        .where(Change.batch == newest, Change.entity == "site", Change.action == "create")
        .limit(1)
    ):
        return []
    statement = select(Change).where(Change.batch == newest).order_by(Change.id.desc())
    if limit is not None:
        statement = statement.limit(limit)
    return list((await db.scalars(statement)).all())


async def undo(db: AsyncSession, site: Site) -> list[Change]:
    """Revert the newest batch of ``site``'s changes not yet undone (``undoable``), and mark it
    undone.

    Undo records nothing new; the batch's changes are marked undone and stay in the history,
    with the site's newest change id as their ``undo_mark`` for redo, and the site's revision
    counts the undo. The site's own creation is where undo stops (``NothingToUndo``); deleting a
    site removes it and its history.
    """
    batch = await undoable(db, site.id)
    if not batch:
        raise NothingToUndo
    mark = await db.scalar(select(func.max(Change.id)).where(Change.site_id == site.id))
    for change in batch:
        await _revert(db, change)
        change.undone = True
        change.undo_mark = mark
        await db.flush()
    site.updated_at = utcnow()
    site.revision += 1
    return list(batch)


async def redoable(db: AsyncSession, site_id: int, limit: int | None = None) -> list[Change]:
    """The changes redo would bring back next, newest first: of the batches undone since the
    site's newest change was made (their ``undo_mark`` is still its newest change id), the one
    undone last, which is the oldest, as undo goes from the newest back; its first ``limit``
    changes when given. Empty when nothing was undone, or something was changed since.
    """
    newest = await db.scalar(select(func.max(Change.id)).where(Change.site_id == site_id))
    oldest = await db.scalar(
        select(Change.batch)
        .where(Change.site_id == site_id, Change.undone.is_(True), Change.undo_mark == newest)
        .order_by(Change.id)
        .limit(1)
    )
    if oldest is None:
        return []
    statement = select(Change).where(Change.batch == oldest).order_by(Change.id.desc())
    if limit is not None:
        statement = statement.limit(limit)
    return list((await db.scalars(statement)).all())


async def redo(db: AsyncSession, site: Site) -> list[Change]:
    """Bring back the batch of ``site``'s changes undone last (``redoable``), in the order it was
    first made, and mark it done again; ``NothingToRedo`` when there is none.

    Like undo it records nothing new, and the site's revision counts it.
    """
    batch = await redoable(db, site.id)
    if not batch:
        raise NothingToRedo
    for change in reversed(batch):
        await _reapply(db, change)
        change.undone = False
        change.undo_mark = None
        await db.flush()
    site.updated_at = utcnow()
    site.revision += 1
    return list(batch)


async def _reapply(db: AsyncSession, change: Change) -> None:
    """Make the record ``change`` touched as it was after it."""
    model = MODELS[change.entity]
    if change.action == "delete":
        await db.delete(await db.get_one(model, change.entity_id))
        return
    after = await _without_lost_template(db, change.after or {})
    if change.action == "create":
        db.add(model(**after))
        return
    record = await db.get_one(model, change.entity_id)
    for key, value in after.items():
        setattr(record, key, value)


async def _revert(db: AsyncSession, change: Change) -> None:
    """Put the record ``change`` touched back as it was before it."""
    model = MODELS[change.entity]
    if change.action == "create":
        await db.delete(await db.get_one(model, change.entity_id))
        return
    before = await _without_lost_template(db, change.before or {})
    if change.action == "delete":
        db.add(model(**before))
        return
    record = await db.get_one(model, change.entity_id)
    for key, value in before.items():
        setattr(record, key, value)


async def _without_lost_template(db: AsyncSession, state: dict[str, Any]) -> dict[str, Any]:
    """A record's stored state to put back, its sticker template left unset when the template
    has been deleted since: templates are shared and keep no history."""
    result = dict(state)
    template_id = result.get("default_template_id")
    if template_id is not None and await db.get(StickerTemplate, template_id) is None:
        result["default_template_id"] = None
    return result
