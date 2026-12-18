"""A whole site exported as a document, and imported from one as a new site."""

from fastapi import APIRouter, status

from ...models import Site, StickerTemplate
from ...state import load_site
from ..deps import DbDep, PathId, UserDep, get_or_404
from ..document import ImportResult, SiteDocument
from ..exchange import export_site, import_site
from ..schemas import SiteOut

router = APIRouter(tags=["exchange"])


@router.get("/sites/{site_id}/export")
async def export(site_id: PathId, db: DbDep) -> SiteDocument:
    """The whole site as a document, without database ids, which imports as a copy of it."""
    site = await get_or_404(db, Site, site_id)
    template = (
        await db.get(StickerTemplate, site.default_template_id)
        if site.default_template_id is not None
        else None
    )
    return export_site(await load_site(db, site), template)


@router.post("/sites/import", status_code=status.HTTP_201_CREATED)
async def import_document(body: SiteDocument, user: UserDep, db: DbDep) -> ImportResult:
    """Make a new site from an exported document, checked as every other write is: a broken
    rule refuses the whole document with its code and ``at``, where it is broken."""
    state = await import_site(db, user, body)
    return ImportResult(site=SiteOut.model_validate(state.site), report=[])
