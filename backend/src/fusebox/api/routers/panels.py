"""A site's panels and their rows.

Every write carries the site's revision as its client read it (``Revision``), and is refused
with 409 ``site_changed`` when the site has changed since. A cupboard's panels, and a panel's
rows, are numbered 0, 1, 2… in order: making, moving or deleting one renumbers the others in the
same batch, so no two share a position and undo puts them all back.
"""

from fastapi import APIRouter, status

from ...history import Recorder, snapshot
from ...models import Cupboard, Panel, Row
from ...state import SiteState
from ...validation import Invalid, check_room, check_row
from ..deps import DbDep, PathId, Revision, SessionFirst, UserDep
from ..editing import apply, arrange, load, load_holding, place, remove, renumber, reorder
from ..schemas import OrderIn, PanelDetail, PanelIn, PanelOut, RowIn, RowOut
from ..views import panel_detail

router = APIRouter(tags=["panels"], route_class=SessionFirst)


def cupboard_of(state: SiteState, cupboard_id: int) -> Cupboard:
    """The site's cupboard ``cupboard_id``: 422 ``unknown_cupboard`` when it has none."""
    cupboard = state.find(Cupboard, cupboard_id)
    if cupboard is None:
        raise Invalid("unknown_cupboard")
    return cupboard


@router.post("/sites/{site_id}/panels", status_code=status.HTTP_201_CREATED)
async def create_panel(
    site_id: PathId, body: PanelIn, revision: Revision, user: UserDep, db: DbDep
) -> PanelDetail:
    """Add a panel to a cupboard of the site, last unless a position is given, which moves the
    panels from there on down one. Without a cupboard, it goes in a new cupboard of its own,
    named after it, after the site's others. ``too_many_panels`` when the site holds as many as
    a site can; ``unknown_cupboard`` for a cupboard the site does not have."""
    state = await load(db, site_id, revision)
    check_room(state, Panel)
    recorder = Recorder(db, user, state.site)
    if body.cupboard_id is None:
        check_room(state, Cupboard)
        cupboard = Cupboard(site_id=site_id, name=body.name, position=len(state.cupboards))
        db.add(cupboard)
        await db.flush()
        recorder.created("cupboard", cupboard)
        state.cupboards.append(cupboard)
    else:
        cupboard = cupboard_of(state, body.cupboard_id)
    panel = Panel(site_id=site_id, cupboard_id=cupboard.id)
    apply(panel, body, skip={"position", "cupboard_id"})
    siblings = state.cupboard_panels(cupboard.id)
    position = len(siblings) if body.position is None else body.position
    arrange(recorder, "panel", siblings, panel, position)
    db.add(panel)
    await db.flush()
    recorder.created("panel", panel)
    state.panels.append(panel)
    return panel_detail(state, state.topology(), panel)


@router.put("/cupboards/{cupboard_id}/panels/order")
async def order_panels(
    cupboard_id: PathId, body: OrderIn, revision: Revision, user: UserDep, db: DbDep
) -> list[PanelOut]:
    """Put a cupboard's panels in a new order, as one change: ``ids`` names each of them once.

    422 ``bad_order`` when it leaves one out, names one twice, or names one of another cupboard.
    """
    state, cupboard = await load_holding(db, Cupboard, cupboard_id, revision)
    panels = state.cupboard_panels(cupboard.id)
    reorder(Recorder(db, user, state.site), "panel", panels, body.ids)
    await db.flush()
    return [PanelOut.model_validate(panel) for panel in sorted(panels, key=place)]


@router.put("/panels/{panel_id}")
async def update_panel(
    panel_id: PathId, body: PanelIn, revision: Revision, user: UserDep, db: DbDep
) -> PanelDetail:
    """Change a panel: its name, module width, numbering, cupboard or place among its
    cupboard's panels.

    A position moves it there, and the panels between move along one. A panel moved to another
    cupboard goes last there unless a position is given, and the panels it leaves move up one;
    its old cupboard stays, even with no panel left. ``unknown_cupboard`` for a cupboard the
    site does not have.
    """
    state, panel = await load_holding(db, Panel, panel_id, revision)
    recorder = Recorder(db, user, state.site)
    before = snapshot(panel)
    apply(panel, body, skip={"position", "cupboard_id"})
    if body.cupboard_id is not None and body.cupboard_id != panel.cupboard_id:
        cupboard = cupboard_of(state, body.cupboard_id)
        left = [other for other in state.cupboard_panels(panel.cupboard_id) if other is not panel]
        renumber(recorder, "panel", left)
        arrivals = state.cupboard_panels(cupboard.id)
        panel.cupboard_id = cupboard.id
        position = len(arrivals) if body.position is None else body.position
        arrange(recorder, "panel", arrivals, panel, position)
    elif body.position is not None:
        arrange(recorder, "panel", state.cupboard_panels(panel.cupboard_id), panel, body.position)
    recorder.updated("panel", panel, before)
    await db.flush()
    return panel_detail(state, state.topology(), panel)


@router.delete("/panels/{panel_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_panel(panel_id: PathId, revision: Revision, user: UserDep, db: DbDep) -> None:
    """Delete a panel with its rows and the devices on them; whatever else they fed loses its
    supply. The panels after it in its cupboard move up one; the cupboard stays."""
    state, panel = await load_holding(db, Panel, panel_id, revision)
    recorder = Recorder(db, user, state.site)
    others = [other for other in state.cupboard_panels(panel.cupboard_id) if other is not panel]
    renumber(recorder, "panel", others)
    rows = state.panel_rows(panel.id)
    row_ids = {row.id for row in rows}
    await remove(db, state, recorder, [d for d in state.devices if d.row_id in row_ids])
    for item in rows:
        recorder.deleted("row", item)
        await db.delete(item)
    await db.flush()
    recorder.deleted("panel", panel)
    await db.delete(panel)


@router.post("/panels/{panel_id}/rows", status_code=status.HTTP_201_CREATED)
async def create_row(
    panel_id: PathId, body: RowIn, revision: Revision, user: UserDep, db: DbDep
) -> RowOut:
    """Add a row to a panel, under the others unless a position is given, which moves the rows
    from there on down one; ``too_many_rows`` when the panel holds as many as a panel can."""
    state, panel = await load_holding(db, Panel, panel_id, revision)
    check_room(state, Row, panel.id)
    recorder = Recorder(db, user, state.site)
    row = Row(panel_id=panel.id)
    apply(row, body, skip={"position"})
    siblings = state.panel_rows(panel.id)
    arrange(
        recorder, "row", siblings, row, len(siblings) if body.position is None else body.position
    )
    db.add(row)
    await db.flush()
    recorder.created("row", row)
    return RowOut.model_validate(row)


@router.put("/panels/{panel_id}/rows/order")
async def order_rows(
    panel_id: PathId, body: OrderIn, revision: Revision, user: UserDep, db: DbDep
) -> list[RowOut]:
    """Put a panel's rows in a new order, as one change: ``ids`` names each of them once.

    422 ``bad_order`` when it leaves one out, names one twice, or names one of another panel.
    """
    state, panel = await load_holding(db, Panel, panel_id, revision)
    rows = state.panel_rows(panel.id)
    reorder(Recorder(db, user, state.site), "row", rows, body.ids)
    await db.flush()
    return [RowOut.model_validate(row) for row in sorted(rows, key=place)]


@router.put("/rows/{row_id}")
async def update_row(
    row_id: PathId, body: RowIn, revision: Revision, user: UserDep, db: DbDep
) -> RowOut:
    """Change a row: its place in the panel, modules, label height, or whether it prints.

    A position moves it there, and the rows between move along one. It cannot shrink past a
    device on it: 422 ``device_outside_row``.
    """
    state, row = await load_holding(db, Row, row_id, revision)
    recorder = Recorder(db, user, state.site)
    before = snapshot(row)
    apply(row, body, skip={"position"})
    check_row(state, row)
    if body.position is not None:
        arrange(recorder, "row", state.panel_rows(row.panel_id), row, body.position)
    recorder.updated("row", row, before)
    await db.flush()
    return RowOut.model_validate(row)


@router.delete("/rows/{row_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_row(row_id: PathId, revision: Revision, user: UserDep, db: DbDep) -> None:
    """Delete a row and the devices on it; whatever else they fed loses its supply. The rows
    under it move up one."""
    state, row = await load_holding(db, Row, row_id, revision)
    recorder = Recorder(db, user, state.site)
    renumber(
        recorder, "row", [other for other in state.panel_rows(row.panel_id) if other is not row]
    )
    await remove(db, state, recorder, state.row_devices(row.id))
    recorder.deleted("row", row)
    await db.delete(row)
