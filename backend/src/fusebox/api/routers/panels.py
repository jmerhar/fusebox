"""A site's panels and their rows.

Every write carries the site's revision as its client read it (``Revision``), and is refused
with 409 ``site_changed`` when the site has changed since.
"""

from fastapi import APIRouter, status

from ...history import Recorder, snapshot
from ...models import Panel, Row
from ...validation import check_row
from ..deps import DbDep, PathId, Revision, UserDep
from ..editing import after_last, apply, load, load_holding, remove, reorder
from ..schemas import OrderIn, PanelDetail, PanelIn, PanelOut, RowIn, RowOut
from ..views import panel_detail

router = APIRouter(tags=["panels"])


@router.post("/sites/{site_id}/panels", status_code=status.HTTP_201_CREATED)
async def create_panel(
    site_id: PathId, body: PanelIn, revision: Revision, user: UserDep, db: DbDep
) -> PanelDetail:
    """Add a panel to a site, last unless a position is given."""
    state = await load(db, site_id, revision)
    panel = Panel(site_id=site_id)
    apply(panel, body, skip={"position"})
    panel.position = (
        after_last(other.position for other in state.panels)
        if body.position is None
        else body.position
    )
    db.add(panel)
    await db.flush()
    Recorder(db, user, state.site).created("panel", panel)
    state.panels.append(panel)
    return panel_detail(state, state.topology(), panel)


@router.put("/sites/{site_id}/panels/order")
async def order_panels(
    site_id: PathId, body: OrderIn, revision: Revision, user: UserDep, db: DbDep
) -> list[PanelOut]:
    """Put a site's panels in a new order, as one change: ``ids`` names each of them once.

    422 ``bad_order`` when it leaves one out, names one twice, or names one of another site.
    """
    state = await load(db, site_id, revision)
    reorder(Recorder(db, user, state.site), "panel", state.panels, body.ids)
    await db.flush()
    return [PanelOut.model_validate(panel) for panel in sorted(state.panels, key=_place)]


@router.put("/panels/{panel_id}")
async def update_panel(
    panel_id: PathId, body: PanelIn, revision: Revision, user: UserDep, db: DbDep
) -> PanelDetail:
    """Change a panel: its name, place among the site's panels, module width or numbering."""
    state, panel = await load_holding(db, Panel, panel_id, revision)
    before = snapshot(panel)
    apply(panel, body, skip={"position"} if body.position is None else ())
    Recorder(db, user, state.site).updated("panel", panel, before)
    await db.flush()
    return panel_detail(state, state.topology(), panel)


@router.delete("/panels/{panel_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_panel(panel_id: PathId, revision: Revision, user: UserDep, db: DbDep) -> None:
    """Delete a panel with its rows and the devices on them; whatever else they fed loses its
    supply."""
    state, panel = await load_holding(db, Panel, panel_id, revision)
    recorder = Recorder(db, user, state.site)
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
    """Add a row to a panel, under the others unless a position is given."""
    state, panel = await load_holding(db, Panel, panel_id, revision)
    row = Row(panel_id=panel.id)
    apply(row, body, skip={"position"})
    row.position = (
        after_last(other.position for other in state.panel_rows(panel.id))
        if body.position is None
        else body.position
    )
    db.add(row)
    await db.flush()
    Recorder(db, user, state.site).created("row", row)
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
    return [RowOut.model_validate(row) for row in sorted(rows, key=_place)]


@router.put("/rows/{row_id}")
async def update_row(
    row_id: PathId, body: RowIn, revision: Revision, user: UserDep, db: DbDep
) -> RowOut:
    """Change a row: its place in the panel, modules, label height, or whether it prints.

    It cannot shrink past a device on it: 422 ``device_outside_row``.
    """
    state, row = await load_holding(db, Row, row_id, revision)
    before = snapshot(row)
    apply(row, body, skip={"position"} if body.position is None else ())
    check_row(state, row)
    Recorder(db, user, state.site).updated("row", row, before)
    await db.flush()
    return RowOut.model_validate(row)


@router.delete("/rows/{row_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_row(row_id: PathId, revision: Revision, user: UserDep, db: DbDep) -> None:
    """Delete a row and the devices on it; whatever else they fed loses its supply."""
    state, row = await load_holding(db, Row, row_id, revision)
    recorder = Recorder(db, user, state.site)
    await remove(db, state, recorder, state.row_devices(row.id))
    recorder.deleted("row", row)
    await db.delete(row)


def _place(record: Panel | Row) -> tuple[int, int]:
    """Where a panel or row comes among its siblings."""
    return (record.position, record.id)
