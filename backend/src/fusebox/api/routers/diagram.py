"""A site's single-line wiring diagram, laid out from its supply graph."""

from fastapi import APIRouter

from ...diagram import Diagram, Rect, layout
from ...models import Site
from ...state import load_site
from ...topology import Ref
from ..deps import DbDep, PathId, SessionFirst, get_or_404
from ..schemas import (
    CrossedPhase,
    DiagramBox,
    DiagramEdge,
    DiagramOut,
    DiagramPoint,
    DiagramRect,
    DiagramRef,
    DiagramRegion,
)

router = APIRouter(tags=["diagram"], route_class=SessionFirst)


@router.get("/sites/{site_id}/diagram")
async def get_diagram(site_id: PathId, db: DbDep) -> DiagramOut:
    """The site's diagram: every element connected to a grid connection with its box, every
    supply link between them as a line, the regions a backup unit keeps supplied, and what is
    not connected."""
    state = await load_site(db, await get_or_404(db, Site, site_id))
    return diagram_out(layout(state.topology()))


def diagram_out(diagram: Diagram) -> DiagramOut:
    """A laid-out diagram as the API answers it."""
    return DiagramOut(
        width=diagram.width,
        height=diagram.height,
        boxes=[
            DiagramBox(ref=_ref(box.ref), rect=_rect(box.rect), placement=box.placement)
            for box in diagram.boxes
        ],
        edges=[
            DiagramEdge(
                parent=_ref(edge.parent),
                child=_ref(edge.child),
                kind=edge.kind,
                points=[DiagramPoint(x=x, y=y) for x, y in edge.points],
                crossed=[CrossedPhase(own=own, supply=supply) for own, supply in edge.crossed],
                label=_rect(edge.label) if edge.label else None,
            )
            for edge in diagram.edges
        ],
        regions=[
            DiagramRegion(backup_unit_id=region.backup_unit, rect=_rect(region.rect))
            for region in diagram.regions
        ],
        unconnected=[_ref(ref) for ref in diagram.unconnected],
        power_sources=diagram.power_sources,
    )


def _ref(ref: Ref) -> DiagramRef:
    """An element's reference as the API names it."""
    return DiagramRef(type=ref[0], id=ref[1])


def _rect(rect: Rect) -> DiagramRect:
    """A rectangle as the API answers it."""
    return DiagramRect(x=rect.x, y=rect.y, width=rect.width, height=rect.height)
