"""Sticker templates: sheets of labels, shared by every site."""

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import exists, select

from ...models import Site, StickerTemplate
from ...validation import Invalid
from ..deps import DbDep, PathId, get_or_404
from ..editing import apply, lock_template, not_found
from ..schemas import TemplateIn, TemplateOut

router = APIRouter(prefix="/templates", tags=["templates"])


def _check(body: TemplateIn) -> None:
    """The grid of labels, with its margins and gaps, fits on the page."""
    width = body.margin_left_mm + body.columns * body.label_width_mm
    height = body.margin_top_mm + body.rows * body.label_height_mm
    width += (body.columns - 1) * body.gap_x_mm
    height += (body.rows - 1) * body.gap_y_mm
    # A hundredth of a millimetre's slack for sheets measured to the edge.
    if width > body.page_width_mm + 0.01 or height > body.page_height_mm + 0.01:
        raise Invalid("template_does_not_fit")


@router.get("")
async def list_templates(db: DbDep) -> list[TemplateOut]:
    """Every template, by name."""
    statement = select(StickerTemplate).order_by(StickerTemplate.name, StickerTemplate.id)
    rows = await db.scalars(statement)
    return [TemplateOut.model_validate(row) for row in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_template(body: TemplateIn, db: DbDep) -> TemplateOut:
    """Add a sheet by its dimensions."""
    _check(body)
    template = StickerTemplate()
    apply(template, body)
    db.add(template)
    await db.flush()
    return TemplateOut.model_validate(template)


@router.put("/{template_id}")
async def update_template(template_id: PathId, body: TemplateIn, db: DbDep) -> TemplateOut:
    """Change a template."""
    template = await get_or_404(db, StickerTemplate, template_id)
    _check(body)
    apply(template, body)
    await db.flush()
    return TemplateOut.model_validate(template)


async def _in_use(db: DbDep, template_id: int) -> bool:
    """Whether a site has the template as its default."""
    return bool(await db.scalar(select(exists().where(Site.default_template_id == template_id))))


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_template(template_id: PathId, db: DbDep) -> None:
    """Delete a template; 409 ``template_in_use`` while a site has it as its default.

    The check and the deletion run under the write lock that site writes take, so a site
    cannot take the template as its default in between.
    """
    template = await lock_template(db, template_id)
    if template is None:
        raise not_found()
    if await _in_use(db, template_id):
        raise HTTPException(status.HTTP_409_CONFLICT, "template_in_use")
    await db.delete(template)
