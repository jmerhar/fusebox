"""A site's cupboards and their warning stickers.

Every write carries the site's revision as its client read it (``Revision``), and is refused
with 409 ``site_changed`` when the site has changed since. A site's cupboards, and a cupboard's
stickers, are numbered 0, 1, 2… in order: making, moving or deleting one renumbers the others in
the same batch, so no two share a position and undo puts them all back.
"""

from fastapi import APIRouter, status

from ...history import Recorder, snapshot
from ...models import Cupboard, WarningSticker
from ...validation import Invalid, check_room
from ..deps import DbDep, PathId, Revision, SessionFirst, UserDep
from ..editing import apply, arrange, load, load_holding, place, renumber, reorder
from ..schemas import CupboardIn, CupboardOut, OrderIn, StickerIn, StickerOut

router = APIRouter(tags=["cupboards"], route_class=SessionFirst)


@router.post("/sites/{site_id}/cupboards", status_code=status.HTTP_201_CREATED)
async def create_cupboard(
    site_id: PathId, body: CupboardIn, revision: Revision, user: UserDep, db: DbDep
) -> CupboardOut:
    """Add a cupboard to a site, last unless a position is given, which moves the cupboards
    from there on along one; ``too_many_cupboards`` when the site holds as many as it can."""
    state = await load(db, site_id, revision)
    check_room(state, Cupboard)
    recorder = Recorder(db, user, state.site)
    cupboard = Cupboard(site_id=site_id)
    apply(cupboard, body, skip={"position"})
    position = len(state.cupboards) if body.position is None else body.position
    arrange(recorder, "cupboard", state.cupboards, cupboard, position)
    db.add(cupboard)
    await db.flush()
    recorder.created("cupboard", cupboard)
    return CupboardOut.model_validate(cupboard)


@router.put("/sites/{site_id}/cupboards/order")
async def order_cupboards(
    site_id: PathId, body: OrderIn, revision: Revision, user: UserDep, db: DbDep
) -> list[CupboardOut]:
    """Put a site's cupboards in a new order, as one change: ``ids`` names each of them once.

    422 ``bad_order`` when it leaves one out, names one twice, or names one of another site.
    """
    state = await load(db, site_id, revision)
    reorder(Recorder(db, user, state.site), "cupboard", state.cupboards, body.ids)
    await db.flush()
    return [CupboardOut.model_validate(each) for each in sorted(state.cupboards, key=place)]


@router.put("/cupboards/{cupboard_id}")
async def update_cupboard(
    cupboard_id: PathId, body: CupboardIn, revision: Revision, user: UserDep, db: DbDep
) -> CupboardOut:
    """Change a cupboard: its name or place among the site's cupboards. A position moves it
    there, and the cupboards between move along one."""
    state, cupboard = await load_holding(db, Cupboard, cupboard_id, revision)
    recorder = Recorder(db, user, state.site)
    before = snapshot(cupboard)
    apply(cupboard, body, skip={"position"})
    if body.position is not None:
        arrange(recorder, "cupboard", state.cupboards, cupboard, body.position)
    recorder.updated("cupboard", cupboard, before)
    await db.flush()
    return CupboardOut.model_validate(cupboard)


@router.delete("/cupboards/{cupboard_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_cupboard(
    cupboard_id: PathId, revision: Revision, user: UserDep, db: DbDep
) -> None:
    """Delete a cupboard with its warning stickers; the cupboards after it move up one. 422
    ``cupboard_not_empty`` while a panel is in it."""
    state, cupboard = await load_holding(db, Cupboard, cupboard_id, revision)
    if state.cupboard_panels(cupboard.id):
        raise Invalid("cupboard_not_empty")
    recorder = Recorder(db, user, state.site)
    renumber(recorder, "cupboard", [each for each in state.cupboards if each is not cupboard])
    for sticker in state.cupboard_stickers(cupboard.id):
        recorder.deleted("sticker", sticker)
        await db.delete(sticker)
    await db.flush()
    recorder.deleted("cupboard", cupboard)
    await db.delete(cupboard)


@router.post("/cupboards/{cupboard_id}/stickers", status_code=status.HTTP_201_CREATED)
async def create_sticker(
    cupboard_id: PathId, body: StickerIn, revision: Revision, user: UserDep, db: DbDep
) -> StickerOut:
    """Add a warning sticker to a cupboard, after the others unless a position is given;
    ``too_many_stickers`` when the cupboard has as many as a cupboard can."""
    state, cupboard = await load_holding(db, Cupboard, cupboard_id, revision)
    check_room(state, WarningSticker, cupboard.id)
    recorder = Recorder(db, user, state.site)
    sticker = WarningSticker(cupboard_id=cupboard.id)
    apply(sticker, body, skip={"position"})
    siblings = state.cupboard_stickers(cupboard.id)
    position = len(siblings) if body.position is None else body.position
    arrange(recorder, "sticker", siblings, sticker, position)
    db.add(sticker)
    await db.flush()
    recorder.created("sticker", sticker)
    return StickerOut.model_validate(sticker)


@router.put("/cupboards/{cupboard_id}/stickers/order")
async def order_stickers(
    cupboard_id: PathId, body: OrderIn, revision: Revision, user: UserDep, db: DbDep
) -> list[StickerOut]:
    """Put a cupboard's warning stickers in a new order, as one change: ``ids`` names each of
    them once; 422 ``bad_order`` otherwise."""
    state, cupboard = await load_holding(db, Cupboard, cupboard_id, revision)
    stickers = state.cupboard_stickers(cupboard.id)
    reorder(Recorder(db, user, state.site), "sticker", stickers, body.ids)
    await db.flush()
    return [StickerOut.model_validate(each) for each in sorted(stickers, key=place)]


@router.put("/stickers/{sticker_id}")
async def update_sticker(
    sticker_id: PathId, body: StickerIn, revision: Revision, user: UserDep, db: DbDep
) -> StickerOut:
    """Change a warning sticker: its title, text or place among its cupboard's stickers."""
    state, sticker = await load_holding(db, WarningSticker, sticker_id, revision)
    recorder = Recorder(db, user, state.site)
    before = snapshot(sticker)
    apply(sticker, body, skip={"position"})
    if body.position is not None:
        siblings = state.cupboard_stickers(sticker.cupboard_id)
        arrange(recorder, "sticker", siblings, sticker, body.position)
    recorder.updated("sticker", sticker, before)
    await db.flush()
    return StickerOut.model_validate(sticker)


@router.delete("/stickers/{sticker_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_sticker(sticker_id: PathId, revision: Revision, user: UserDep, db: DbDep) -> None:
    """Delete a warning sticker; the stickers after it in its cupboard move up one."""
    state, sticker = await load_holding(db, WarningSticker, sticker_id, revision)
    recorder = Recorder(db, user, state.site)
    others = [each for each in state.cupboard_stickers(sticker.cupboard_id) if each is not sticker]
    renumber(recorder, "sticker", others)
    recorder.deleted("sticker", sticker)
    await db.delete(sticker)
