"""Sites, their history, undo and redo."""

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select

from ...history import (
    NothingToRedo,
    NothingToUndo,
    Recorder,
    redo,
    redoable,
    snapshot,
    undo,
    undoable,
)
from ...models import Change, Site, User
from ...state import SiteState, load_site
from ...validation import Invalid, check_phase_names
from ..deps import DbDep, PathId, Revision, SessionFirst, UserDep, get_or_404, take_turn
from ..editing import apply, check_revision, first_template, load, lock, lock_template
from ..schemas import MAX_INT, ChangeOut, ImportSummary, SiteDetail, SiteIn, SiteOut, SiteUpdate
from ..views import site_detail

router = APIRouter(tags=["sites"], route_class=SessionFirst)


async def _check(db: DbDep, body: SiteIn) -> None:
    """The site's phase names are usable and its template exists.

    The template is read under the write lock (``lock_template``), so it cannot be deleted
    before the site that names it is written.
    """
    check_phase_names(body.phase_names)
    if body.default_template_id is not None and (
        await lock_template(db, body.default_template_id) is None
    ):
        raise Invalid("template_not_found")


@router.get("/sites")
async def list_sites(db: DbDep) -> list[SiteOut]:
    """Every site, by name."""
    sites = await db.scalars(select(Site).order_by(Site.name, Site.id))
    return [SiteOut.model_validate(site) for site in sites]


@router.post("/sites", status_code=status.HTTP_201_CREATED)
async def create_site(body: SiteIn, user: UserDep, db: DbDep) -> SiteOut:
    """Add a site, with nothing in it yet, and the first template as its default when it names
    none."""
    await take_turn(db)
    await _check(db, body)
    if body.default_template_id is None:
        body = body.model_copy(update={"default_template_id": await first_template(db)})
    site = Site(**body.model_dump())
    db.add(site)
    await db.flush()
    Recorder(db, user, site).created("site", site)
    await db.flush()
    return SiteOut.model_validate(site)


@router.get("/sites/{site_id}")
async def get_site(site_id: PathId, db: DbDep) -> SiteDetail:
    """The whole site, with every derived value, for the editor."""
    return site_detail(await load_site(db, await get_or_404(db, Site, site_id)))


@router.put("/sites/{site_id}")
async def update_site(site_id: PathId, body: SiteUpdate, user: UserDep, db: DbDep) -> SiteOut:
    """Change a site's settings, from the revision read: 409 ``site_changed`` when the site
    has changed since.

    Renaming a phase renames it, by its place among the three, on every device and in every
    phase map, recorded with the site's change.
    """
    state = await load(db, site_id, body.revision)
    await _check(db, body)
    site = state.site
    recorder = Recorder(db, user, site)
    _rename_phases(state, recorder, dict(zip(site.phase_names, body.phase_names, strict=True)))
    before = snapshot(site)
    apply(site, body, skip={"revision"})
    recorder.updated("site", site, before)
    await db.flush()
    return SiteOut.model_validate(site)


@router.delete("/sites/{site_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_site(site_id: PathId, db: DbDep) -> None:
    """Delete a site with everything in it and its history. This cannot be undone."""
    await take_turn(db)
    await db.delete(await get_or_404(db, Site, site_id))


@router.get("/sites/{site_id}/changes")
async def list_changes(
    site_id: PathId,
    db: DbDep,
    before: int | None = Query(
        None, ge=1, le=MAX_INT, description="Only changes older than this change's id."
    ),
    limit: int = Query(50, ge=1, le=200),
) -> list[ChangeOut]:
    """A site's changes, newest first, a page at a time: pass the last one's id as ``before``
    for the next page."""
    await get_or_404(db, Site, site_id)
    statement = (
        select(Change, User.name)
        .outerjoin(User, Change.user_id == User.id)
        .where(Change.site_id == site_id)
        .order_by(Change.id.desc())
        .limit(limit)
    )
    if before is not None:
        statement = statement.where(Change.id < before)
    rows = (await db.execute(statement)).all()
    return await _answers(db, [(change, name) for change, name in rows])


@router.get("/sites/{site_id}/undo")
async def next_undo(
    site_id: PathId, db: DbDep, limit: int = Query(50, ge=1, le=200)
) -> list[ChangeOut]:
    """The changes undo would revert next, newest first: the site's newest batch not yet undone,
    up to ``limit`` of them. Empty when nothing is left to undo but the site's own creation."""
    await get_or_404(db, Site, site_id)
    changes = await undoable(db, site_id, limit)
    return await _answers(db, await _named(db, changes))


@router.post("/sites/{site_id}/undo")
async def undo_change(site_id: PathId, revision: Revision, db: DbDep) -> list[ChangeOut]:
    """Revert the site's newest change not yet undone: everything one request changed.

    It carries the site's revision as read, so it reverts the change its client saw as newest:
    409 ``site_changed`` when the site has changed since. The changes come back marked undone.
    409 ``nothing_to_undo`` when only the site's own creation is left.
    """
    site = await lock(db, site_id)
    check_revision(site, revision)
    try:
        changes = await undo(db, site)
    except NothingToUndo:
        raise HTTPException(status.HTTP_409_CONFLICT, "nothing_to_undo") from None
    return await _answers(db, await _named(db, changes))


@router.get("/sites/{site_id}/redo")
async def next_redo(
    site_id: PathId, db: DbDep, limit: int = Query(50, ge=1, le=200)
) -> list[ChangeOut]:
    """The changes redo would bring back next, newest first: the batch undone last, up to
    ``limit`` of them. Empty when nothing was undone, or something was changed since."""
    await get_or_404(db, Site, site_id)
    changes = await redoable(db, site_id, limit)
    return await _answers(db, await _named(db, changes))


@router.post("/sites/{site_id}/redo")
async def redo_change(site_id: PathId, revision: Revision, db: DbDep) -> list[ChangeOut]:
    """Bring back the batch undone last, as it was made, if nothing was changed since.

    It carries the site's revision as read: 409 ``site_changed`` when the site has changed since.
    The changes come back no longer undone. 409 ``nothing_to_redo`` when there is none.
    """
    site = await lock(db, site_id)
    check_revision(site, revision)
    try:
        changes = await redo(db, site)
    except NothingToRedo:
        raise HTTPException(status.HTTP_409_CONFLICT, "nothing_to_redo") from None
    return await _answers(db, await _named(db, changes))


async def _named(db: DbDep, changes: list[Change]) -> list[tuple[Change, str | None]]:
    """Changes, each with the name of who made it; None where the account is gone."""
    user_ids = {change.user_id for change in changes if change.user_id is not None}
    names = dict((await db.execute(select(User.id, User.name).where(User.id.in_(user_ids)))).all())
    return [(change, names.get(change.user_id)) for change in changes]


async def _answers(db: DbDep, changes: list[tuple[Change, str | None]]) -> list[ChangeOut]:
    """Changes as answered, each with who made it and its batch's summary, which only the
    batch's first change holds, so a page of a batch's later changes carries it too."""
    batches = {change.batch for change, _ in changes}
    summaries = dict(
        (
            await db.execute(
                select(Change.batch, Change.summary).where(
                    Change.batch.in_(batches), Change.summary.is_not(None)
                )
            )
        ).all()
    )
    return [
        ChangeOut.model_validate(change).model_copy(
            update={
                "user_name": name,
                "summary": ImportSummary.model_validate(summaries[change.batch])
                if change.batch in summaries
                else None,
            }
        )
        for change, name in changes
    ]


def _rename_phases(state: SiteState, recorder: Recorder, names: dict[str, str]) -> None:
    """Rename phases on every device and phase map: ``names`` maps each old name to its new."""
    for entity, item in [
        *(("device", device) for device in state.devices),
        *(("node", node) for node in state.nodes),
    ]:
        before = snapshot(item)
        if entity == "device" and item.phase in names:  # type: ignore[union-attr]
            item.phase = names[item.phase]  # type: ignore[union-attr]
        if item.supply_phase_map:
            item.supply_phase_map = {
                names.get(own, own): names.get(theirs, theirs)
                for own, theirs in item.supply_phase_map.items()
            }
        recorder.updated(entity, item, before)
