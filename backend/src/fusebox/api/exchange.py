"""A whole site exported as a document, and a document imported as a new site.

Exporting names the devices ``d1``, ``d2``… in rail order and the nodes ``n1``, ``n2``… in the
order they were made, so the same site always gives the same document, and a document exported,
imported and exported again comes back the same. Importing makes the site and everything in it
in one recorded batch, checked with the rules every other write is checked with; a rule broken
anywhere refuses the whole document with the rule's code and where it is broken.
"""

from collections.abc import Callable, Iterable, Sequence
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..history import Recorder
from ..models import (
    Base,
    Cupboard,
    Device,
    Node,
    Panel,
    Row,
    Site,
    StickerTemplate,
    User,
    WarningSticker,
)
from ..state import SiteState
from ..validation import (
    MAX_DEVICES,
    MAX_NODES,
    MAX_PANELS,
    Invalid,
    Lookup,
    check_device,
    check_phase_names,
    check_supply,
    check_supply_phase,
    check_template,
)
from .deps import take_turn
from .document import (
    FORMAT,
    VERSION,
    CupboardDocument,
    DeviceDocument,
    NodeDocument,
    PanelDocument,
    RowDocument,
    SiteDocument,
    SiteSettingsDocument,
    TemplateDocument,
)
from .editing import first_template, lock_template
from .schemas import (
    CupboardFields,
    DeviceFields,
    NodeFields,
    PanelFields,
    RowFields,
    SiteFields,
    StickerFields,
)

#: Where something is in a document, as FastAPI gives a field's location.
type Location = tuple[str | int, ...]


def fields(record: Base, model: type[BaseModel]) -> dict[str, object]:
    """``record``'s values for each of ``model``'s fields."""
    return {name: getattr(record, name) for name in model.model_fields}


def export_site(state: SiteState, template: StickerTemplate | None) -> SiteDocument:
    """The document for a site loaded whole, with its default sticker template, if any."""
    keys: dict[tuple[str, int], str] = {}
    for index, device in enumerate(state.topology().rail_order(), 1):
        keys["device", device.id] = f"d{index}"
    for index, node in enumerate(state.nodes, 1):
        keys["node", node.id] = f"n{index}"

    def supply(item: Device | Node) -> dict[str, object]:
        """The item's supply link, by key."""
        if item.supply_device_id is not None:
            key: str | None = keys["device", item.supply_device_id]
        elif item.supply_node_id is not None:
            key = keys["node", item.supply_node_id]
        else:
            key = None
        return {"supply": key, "supply_phase_map": item.supply_phase_map}

    def panel_document(panel: Panel) -> PanelDocument:
        """The panel with its rows and their devices."""
        return PanelDocument(
            **fields(panel, PanelFields),
            rows=[
                RowDocument(
                    **fields(row, RowFields),
                    devices=[
                        DeviceDocument(
                            key=keys["device", device.id],
                            **fields(device, DeviceFields),
                            **supply(device),
                        )
                        for device in state.row_devices(row.id)
                    ],
                )
                for row in state.panel_rows(panel.id)
            ],
        )

    cupboards = [
        CupboardDocument(
            **fields(cupboard, CupboardFields),
            stickers=[
                StickerFields(**fields(sticker, StickerFields))
                for sticker in state.cupboard_stickers(cupboard.id)
            ],
            panels=[panel_document(panel) for panel in state.cupboard_panels(cupboard.id)],
        )
        for cupboard in state.ordered_cupboards()
    ]
    nodes = [
        NodeDocument(key=keys["node", node.id], **fields(node, NodeFields), **supply(node))
        for node in state.nodes
    ]
    settings = SiteSettingsDocument(
        **fields(state.site, SiteFields),
        default_template=(
            TemplateDocument(**fields(template, TemplateDocument)) if template else None
        ),
    )
    return SiteDocument(
        format=FORMAT, version=VERSION, site=settings, cupboards=cupboards, nodes=nodes
    )


def at[**P](
    location: Location, check: Callable[P, None], *args: P.args, **kwargs: P.kwargs
) -> None:
    """Run ``check``, giving any rule it finds broken the ``location`` in the document."""
    try:
        check(*args, **kwargs)
    except Invalid as failure:
        raise Invalid(failure.code, at=location) from None


def check_keys(document: SiteDocument) -> None:
    """Every key names one device or node, and every supply link names a key in the document:
    ``duplicate_key`` and ``unknown_key``."""
    keys: set[str] = set()
    for location, item, _ in located(document):
        if item.key in keys:
            raise Invalid("duplicate_key", at=(*location, "key"))
        keys.add(item.key)
    for location, item, _ in located(document):
        if item.supply is not None and item.supply not in keys:
            raise Invalid("unknown_key", at=(*location, "supply"))


def located(
    document: SiteDocument,
) -> Iterable[tuple[Location, DeviceDocument | NodeDocument, tuple[int, int] | None]]:
    """Every device in rail order, then every node, each with where it is in the document and,
    for a device, the indexes of its panel among all the document's panels and of its row
    there."""
    for p, (location, panel) in enumerate(panels_of(document)):
        for r, row in enumerate(panel.rows):
            for d, device in enumerate(row.devices):
                yield (*location, "rows", r, "devices", d), device, (p, r)
    for n, node in enumerate(document.nodes):
        yield ("nodes", n), node, None


def panels_of(document: SiteDocument) -> Iterable[tuple[Location, PanelDocument]]:
    """Every panel in the document, cupboard by cupboard, with where it is."""
    for c, cupboard in enumerate(document.cupboards):
        for p, panel in enumerate(cupboard.panels):
            yield ("cupboards", c, "panels", p), panel


async def _matching(db: AsyncSession, template: TemplateDocument) -> int | None:
    """The id of the first sticker template with exactly ``template``'s name and dimensions."""
    same = select(StickerTemplate.id).where(
        *(getattr(StickerTemplate, name) == value for name, value in template.model_dump().items())
    )
    return await db.scalar(same.order_by(StickerTemplate.id).limit(1))


async def find_template(db: AsyncSession, template: TemplateDocument | None) -> int | None:
    """The id of a sticker template with exactly ``template``'s name and dimensions, added when
    there is none; for no template, the one a new site takes (``first_template``).

    A template found is taken under the write lock (``lock_template``), so it cannot be deleted
    before the site that names it is written; one deleted since it was found is added again.
    """
    if template is None:
        return await first_template(db)
    at(("site", "default_template"), check_template, template)
    found = await _matching(db, template)
    if found is not None and await lock_template(db, found) is not None:
        return found
    added = StickerTemplate(**template.model_dump())
    db.add(added)
    await db.flush()
    return added.id


async def import_site(
    db: AsyncSession,
    user: User,
    document: SiteDocument,
    source: Literal["document", "prototype"] = "document",
) -> SiteState:
    """Make a new site from ``document``, recorded as one batch summed up by where it came from
    (``source``) and what it made, and return it loaded whole.

    Every record is made before any is checked, so the checks see the whole site as the
    document describes it; a broken rule raises ``Invalid`` with where it is broken, and the
    request's transaction, rolled back, leaves nothing behind. A document holding more devices
    or nodes than a site can is refused before anything is made.
    """
    panels = [panel for _, panel in panels_of(document)]
    if len(panels) > MAX_PANELS:
        raise Invalid("too_many_panels", at=("cupboards",))
    if sum(len(row.devices) for panel in panels for row in panel.rows) > MAX_DEVICES:
        raise Invalid("too_many_devices", at=("cupboards",))
    if len(document.nodes) > MAX_NODES:
        raise Invalid("too_many_nodes", at=("nodes",))
    check_keys(document)
    at(("site", "phase_names"), check_phase_names, document.site.phase_names)
    await take_turn(db)
    site = Site(
        **document.site.model_dump(exclude={"default_template"}),
        default_template_id=await find_template(db, document.site.default_template),
    )
    db.add(site)
    await db.flush()
    state = SiteState(site, [], [], [], [], [], [])

    for c, cupboard_document in enumerate(document.cupboards):
        state.cupboards.append(Cupboard(site_id=site.id, position=c, name=cupboard_document.name))
    db.add_all(state.cupboards)
    await db.flush()
    for cupboard, cupboard_document in zip(state.cupboards, document.cupboards, strict=True):
        for s, sticker in enumerate(cupboard_document.stickers):
            state.stickers.append(
                WarningSticker(cupboard_id=cupboard.id, position=s, **sticker.model_dump())
            )
        for p, panel_document in enumerate(cupboard_document.panels):
            state.panels.append(
                Panel(
                    site_id=site.id,
                    cupboard_id=cupboard.id,
                    position=p,
                    **panel_document.model_dump(exclude={"rows"}),
                )
            )
    db.add_all(state.stickers)
    db.add_all(state.panels)
    await db.flush()
    row_at: dict[tuple[int, int], Row] = {}
    for p, (panel, panel_document) in enumerate(zip(state.panels, panels, strict=True)):
        for r, row_document in enumerate(panel_document.rows):
            row_at[p, r] = Row(
                panel_id=panel.id, position=r, **row_document.model_dump(exclude={"devices"})
            )
    state.rows.extend(row_at.values())
    db.add_all(state.rows)
    await db.flush()

    items: list[tuple[Location, Device | Node, DeviceDocument | NodeDocument]] = []
    for location, item_document, place in located(document):
        values = item_document.model_dump(exclude={"key", "supply", "supply_phase_map"})
        if place is None:
            node = Node(site_id=site.id, **values)
            state.nodes.append(node)
            items.append((location, node, item_document))
        else:
            device = Device(site_id=site.id, row_id=row_at[place].id, **values)
            state.devices.append(device)
            items.append((location, device, item_document))
    db.add_all(item for _, item, _ in items)
    await db.flush()

    by_key = {item_document.key: item for _, item, item_document in items}
    for _, item, item_document in items:
        supply = item_document.supply
        target = by_key[supply] if supply is not None else None
        item.supply_device_id = target.id if isinstance(target, Device) else None
        item.supply_node_id = target.id if isinstance(target, Node) else None
        item.supply_phase_map = item_document.supply_phase_map
    lookup = Lookup(state)
    for location, item, _ in items:
        if isinstance(item, Device):
            at(location, check_device, state, item, lookup)
            at(location, check_supply, state, item, ("device", item.id), lookup)
            at(location, check_supply_phase, state, item, lookup)
        else:
            at(location, check_supply, state, item, ("node", item.id), lookup)
    await db.flush()

    recorder = Recorder(db, user, site)
    recorded: Sequence[tuple[str, Iterable[Base]]] = (
        ("site", [site]),
        ("cupboard", state.cupboards),
        ("sticker", state.stickers),
        ("panel", state.panels),
        ("row", state.rows),
        ("node", state.nodes),
        ("device", state.devices),
    )
    for entity, records in recorded:
        for record in records:
            recorder.created(entity, record)
    recorder.summarise(
        {
            "source": source,
            "panels": len(state.panels),
            "devices": len(state.devices),
            "nodes": len(state.nodes),
        }
    )
    await db.flush()
    return state
