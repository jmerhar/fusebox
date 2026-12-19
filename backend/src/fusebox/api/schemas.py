"""Every request and response body. The interface's TypeScript types are generated from these
through the OpenAPI schema (`make openapi`), so a change here shows up there as a type error."""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from ..models import DEFAULT_PHASE_NAMES
from ..validation import MAX_PANELS, MAX_ROWS, MAX_STICKERS

#: The largest id or position the API takes: well inside the integers SQLite stores, so a
#: number past it is refused as invalid instead of failing when it is bound.
MAX_INT = 2**31 - 1
#: The furthest the printer nudge shifts a sheet either way, in millimetres.
MAX_NUDGE_MM = 20.0


class Out(BaseModel):
    """A response read straight from a table's row."""

    model_config = ConfigDict(from_attributes=True)


class In(BaseModel):
    """A request body, taken strictly: a number only as a JSON number and a switch only as
    true or false, so text such as "12" or "true", or a number for a switch, is refused with
    422 rather than converted. A float takes a whole number too. A field it does not have is
    refused rather than dropped."""

    model_config = ConfigDict(strict=True, extra="forbid")


#: A name, kept without the spaces around it, which do not count against its length; only
#: spaces is no name, and refused.
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
#: Text kept without the spaces around it, which do not count against its length.
Trimmed = Annotated[str, StringConstraints(strip_whitespace=True)]


class SetupState(BaseModel):
    """Whether the first account still has to be made."""

    required: bool


class SetupIn(In):
    name: Name = Field(max_length=100)
    login: Name = Field(max_length=100)
    password: str = Field(max_length=200)


class LoginIn(In):
    login: str = Field(max_length=100)
    password: str = Field(max_length=200)


class Me(BaseModel):
    """The user logged in, as the interface sees them."""

    id: int
    name: str
    login: str


class MeUpdate(In):
    name: Name = Field(max_length=100)


class PasswordChange(In):
    current: str = Field(max_length=200)
    new: str = Field(max_length=200)


class SessionOut(Out):
    id: int
    created_at: datetime
    last_seen_at: datetime
    user_agent: str
    current: bool = False


class PasskeyOut(Out):
    id: int
    label: str
    created_at: datetime
    last_used_at: datetime | None


class PasskeyIn(In):
    """A passkey to add: the authenticator's answer, as the browser serialises it."""

    label: Name = Field(max_length=100)
    credential: dict[str, Any]


class PasskeyLogin(In):
    credential: dict[str, Any]


# Sites, their panels, rows, devices and supply nodes.

#: The kinds of device a row holds.
DeviceKind = Literal["breaker", "rcd", "rcbo", "spd", "isolator", "meter", "terminal", "other"]
#: The kinds of supply equipment outside the panels.
NodeKind = Literal[
    "grid",
    "meter",
    "backup_unit",
    "inverter",
    "microinverters",
    "battery",
    "generator",
    "switch",
    "other",
]
Numbering = Literal["sequential", "module"]
RcdType = Literal["AC", "A", "F", "B"]
SpdType = Literal["1", "2", "1+2", "3"]
SpdConfig = Literal["1+1", "3+1", "4+0"]
#: A colour as "#rrggbb".
Colour = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]
PhaseName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]


class SiteFields(In):
    """A site's own settings: what ``SiteIn`` takes apart from its sticker template, and what an
    exported site carries."""

    name: Name = Field(max_length=200)
    #: The three phases' names, in order. Renaming one renames it on every device and phase map.
    phase_names: list[PhaseName] = Field(
        default_factory=lambda: list(DEFAULT_PHASE_NAMES), min_length=3, max_length=3
    )
    show_details: bool = True
    show_phase: bool = True
    show_rating: bool = True
    #: The printer nudge: how far the sticker sheets print shifted right and down, in mm.
    nudge_x_mm: float = Field(0.0, ge=-MAX_NUDGE_MM, le=MAX_NUDGE_MM)
    nudge_y_mm: float = Field(0.0, ge=-MAX_NUDGE_MM, le=MAX_NUDGE_MM)


class SiteIn(SiteFields):
    """A site's settings, as made or changed."""

    default_template_id: int | None = Field(None, ge=1, le=MAX_INT)


class SiteUpdate(SiteIn):
    """A site's settings as changed, from the revision the client read."""

    #: The site's ``revision`` as read; a site changed since is refused with 409
    #: ``site_changed``.
    revision: int = Field(ge=0, le=MAX_INT)


class SiteOut(Out):
    """A site's settings."""

    id: int
    name: str
    phase_names: list[str]
    show_details: bool
    show_phase: bool
    show_rating: bool
    default_template_id: int | None
    nudge_x_mm: float
    nudge_y_mm: float
    #: Counts every batch of changes to the site or anything in it, and every undo.
    revision: int
    created_at: datetime
    updated_at: datetime


class CupboardFields(In):
    """A cupboard apart from its place among the site's cupboards."""

    name: Name = Field(max_length=100)


class CupboardIn(CupboardFields):
    """A cupboard, as made or changed."""

    #: Where it goes among the site's cupboards, the others moving along; past the last is last.
    #: None puts a new one last and leaves one in place.
    position: int | None = Field(None, ge=0, le=MAX_INT)


class CupboardOut(Out):
    """A cupboard of a site."""

    id: int
    site_id: int
    name: str
    position: int


class StickerFields(In):
    """A warning sticker apart from its place among its cupboard's stickers."""

    title: Trimmed = Field("", max_length=100)
    #: As much as a sticker holds legibly, with room to spare.
    text: Trimmed = Field("", max_length=1000)
    #: Whether the print view prints it.
    print: bool = True


class StickerIn(StickerFields):
    """A warning sticker, as made or changed."""

    #: Where it goes among the cupboard's stickers, the others moving along; past the last is
    #: last. None puts a new one last and leaves one in place.
    position: int | None = Field(None, ge=0, le=MAX_INT)


class StickerOut(Out):
    """A cupboard's second-power-source warning sticker."""

    id: int
    cupboard_id: int
    position: int
    title: str
    text: str
    print: bool


class PanelFields(In):
    """A panel apart from its cupboard and its place among the cupboard's panels."""

    name: Name = Field(max_length=100)
    module_width_mm: float = Field(17.5, gt=0, le=100)
    numbering: Numbering = "sequential"


class PanelIn(PanelFields):
    """A panel, as made or changed."""

    #: The cupboard it is in. None makes a new panel a cupboard of its own, named after it, and
    #: leaves a panel being changed where it is.
    cupboard_id: int | None = Field(None, ge=1, le=MAX_INT)
    #: Where it goes among its cupboard's panels, the others moving along; past the last is
    #: last. None puts a new one (or one moved to another cupboard) last and leaves one in place.
    position: int | None = Field(None, ge=0, le=MAX_INT)


class RowFields(In):
    """A row apart from its place in the panel."""

    modules: int = Field(ge=1, le=200)
    label_height_mm: float = Field(57.0, gt=0, le=300)
    print: bool = True


class RowIn(RowFields):
    """A row, as made or changed."""

    #: Where it goes among the panel's rows, the others moving along; past the last is last.
    #: None puts a new one last and leaves one in place.
    position: int | None = Field(None, ge=0, le=MAX_INT)


class OrderIn(In):
    """A new order for a site's cupboards, a cupboard's panels or stickers, or a panel's rows:
    each of their ids once, first to last."""

    ids: list[Annotated[int, Field(ge=1, le=MAX_INT)]] = Field(
        max_length=max(MAX_PANELS, MAX_ROWS, MAX_STICKERS)
    )


class RowOut(Out):
    """A DIN rail in a panel, and the label zone under it."""

    id: int
    panel_id: int
    position: int
    modules: int
    label_height_mm: float
    print: bool


class PanelOut(Out):
    """A panel of a site."""

    id: int
    site_id: int
    name: str
    cupboard_id: int
    #: Its place among its cupboard's panels.
    position: int
    module_width_mm: float
    numbering: Numbering


class PanelDetail(PanelOut):
    """A panel with its rows, and whether anything in it lies on a power source's path back to
    the grid; the warning sticker is its cupboard's (``SiteDetail.cupboards``)."""

    needs_warning: bool
    #: The ids of the source nodes (inverters, batteries…) on whose path back to the grid
    #: anything in it lies, so that switching off its supply does not make it dead, in the
    #: site's order of nodes; the warning names them.
    warning_sources: list[int]
    #: Whether a backup unit is upstream of anything in it.
    backed_up: bool
    #: Whether anything in it lies on a source's path upstream of a backup unit on that path:
    #: switching off the grid supply leaves the panel live, kept so by the backup unit.
    backup_sourced: bool
    rows: list[RowOut]


class CupboardDetail(CupboardOut):
    """A cupboard with its panels and warning stickers, and whether it needs the
    second-power-source warning, which belongs to the cupboard (beside its main switch or on its
    door) rather than to each of its panels."""

    #: Its panels' ids, in order.
    panel_ids: list[int]
    #: Its warning stickers, in order.
    stickers: list[StickerOut]
    needs_warning: bool
    #: The ids of the source nodes on whose path back to the grid anything in it lies, in the
    #: site's order of nodes; the warning names them.
    warning_sources: list[int]
    #: Whether anything in it lies on a source's path upstream of a backup unit on that path:
    #: switching off the grid supply leaves it live, kept so by the backup unit.
    backup_sourced: bool


class SupplyIn(In):
    """What a device or node is fed from: a device or a node of the same site, or nothing."""

    supply_device_id: int | None = Field(None, ge=1, le=MAX_INT)
    supply_node_id: int | None = Field(None, ge=1, le=MAX_INT)
    #: Each of the site's phase names, as the fed side knows them, to its supply's phase.
    supply_phase_map: dict[str, str] | None = None


class DeviceFields(In):
    """A device apart from its row and its supply: its place along the rail and what it is."""

    #: The first module it occupies, counted from 0 at the rail's left end.
    position: int = Field(ge=0, le=MAX_INT)
    span: int = Field(1, ge=1, le=200)
    kind: DeviceKind
    poles: int = Field(1, ge=1, le=4)
    rating: str = Field("", max_length=20)
    #: RCDs and RCBOs only.
    sensitivity_ma: int | None = Field(None, ge=1, le=10_000)
    #: RCDs and RCBOs only.
    rcd_type: RcdType | None = None
    make_model: str = Field("", max_length=100)
    #: Printed in place of the number its cupboard's numbering gives; blank means that number.
    label: str | None = Field(None, max_length=20)
    name: str = Field("", max_length=200)
    details: str = Field("", max_length=2000)
    #: One of the site's phase names or "3-phase", as printed in its own panel.
    phase: str | None = Field(None, max_length=20)
    #: RCDs and RCBOs only: the colour of their group's label band.
    colour: Colour | None = None
    #: The surge protector fields, for an SPD only.
    spd_type: SpdType | None = None
    spd_config: SpdConfig | None = None
    spd_signalling: bool = False

    @field_validator("label")
    @classmethod
    def _blank_is_none(cls, value: str | None) -> str | None:
        """A label of only spaces is no label: the device takes its number."""
        return (value.strip() or None) if value is not None else None


class DeviceIn(SupplyIn, DeviceFields):
    """A device, as made or changed: its place on a row, what it is, and its supply."""

    row_id: int = Field(ge=1, le=MAX_INT)


class DeviceOut(Out):
    """A device as stored."""

    id: int
    site_id: int
    row_id: int
    position: int
    span: int
    kind: DeviceKind
    poles: int
    rating: str
    sensitivity_ma: int | None
    rcd_type: RcdType | None
    make_model: str
    label: str | None
    name: str
    details: str
    phase: str | None
    colour: str | None
    spd_type: SpdType | None
    spd_config: SpdConfig | None
    spd_signalling: bool
    supply_device_id: int | None
    supply_node_id: int | None
    supply_phase_map: dict[str, str] | None


class Derived(BaseModel):
    """What the supply graph says about a device or node (``topology.py`` computes it)."""

    protecting_device_id: int | None
    #: The id of the RCD or RCBO heading its colour group (its own, for an RCD or RCBO); None
    #: when it is in none.
    group: int | None
    #: The label band colour of its group; None when it is in none.
    group_colour: str | None
    backed_up: bool
    second_source: bool


class DeviceDetail(DeviceOut, Derived):
    """A device with the values derived from its panel and its supply."""

    #: The number its cupboard's numbering gives it; None for kinds that go by their name.
    number: str | None
    #: What its label says: its own label, else its number, else its name.
    display_label: str
    #: Its phase as printed in its panel, its own or inherited from a single-phase supply.
    printed_phase: str | None
    #: Its phase in the site's terms, through every phase map on the way up.
    site_phase: str | None
    #: For an RCD or RCBO, the devices it protects, in rail order: those it is the nearest RCD
    #: or RCBO upstream of, apart from surge protectors, meters and terminal blocks.
    protects: list[int]


class NodeFields(In):
    """Supply equipment apart from its supply."""

    kind: NodeKind
    name: str = Field("", max_length=200)
    details: str = Field("", max_length=2000)


class NodeIn(SupplyIn, NodeFields):
    """Supply equipment outside the panels, as made or changed."""


class NodeOut(Out):
    """Supply equipment as stored."""

    id: int
    site_id: int
    kind: NodeKind
    name: str
    details: str
    supply_device_id: int | None
    supply_node_id: int | None
    supply_phase_map: dict[str, str] | None


class NodeDetail(NodeOut, Derived):
    """A node with the values derived from its supply."""


class SiteDetail(SiteOut):
    """A whole site in one answer: its settings, panels with their rows, its cupboards, devices
    in rail order, and nodes, each with its derived values."""

    panels: list[PanelDetail]
    #: The site's cupboards, in order; ``panels`` follow them, cupboard by cupboard.
    cupboards: list[CupboardDetail]
    devices: list[DeviceDetail]
    nodes: list[NodeDetail]


class TemplateIn(In):
    """A sheet of sticker labels by its dimensions, in millimetres; the labels must fit the page."""

    name: Name = Field(max_length=100)
    page_width_mm: float = Field(gt=0, le=2000)
    page_height_mm: float = Field(gt=0, le=2000)
    label_width_mm: float = Field(gt=0, le=2000)
    label_height_mm: float = Field(gt=0, le=2000)
    columns: int = Field(ge=1, le=50)
    rows: int = Field(ge=1, le=50)
    margin_left_mm: float = Field(0, ge=0, le=2000)
    margin_top_mm: float = Field(0, ge=0, le=2000)
    gap_x_mm: float = Field(0, ge=0, le=2000)
    gap_y_mm: float = Field(0, ge=0, le=2000)


class TemplateOut(Out):
    """A sheet of sticker labels."""

    id: int
    name: str
    page_width_mm: float
    page_height_mm: float
    label_width_mm: float
    label_height_mm: float
    columns: int
    rows: int
    margin_left_mm: float
    margin_top_mm: float
    gap_x_mm: float
    gap_y_mm: float


class ImportSummary(BaseModel):
    """What an import made: where it came from (an exported document, or the earlier label
    maker's data file) and how many panels, devices and pieces of supply equipment."""

    source: Literal["document", "prototype"]
    panels: int
    devices: int
    nodes: int


class ChangeOut(Out):
    """One recorded change: the record as stored before and after it, None where it did not
    exist."""

    id: int
    site_id: int
    user_id: int | None
    #: Who made it, while their account exists.
    user_name: str | None = None
    #: Shared by the changes one request made, which undo reverts together.
    batch: str
    at: datetime
    entity: Literal["site", "cupboard", "sticker", "panel", "row", "device", "node"]
    entity_id: int
    action: Literal["create", "update", "delete"]
    before: dict[str, Any] | None
    after: dict[str, Any] | None
    undone: bool
    #: What the whole batch did, the same on each of its changes, which the history shows in
    #: place of them; None for a batch that is not summed up (all but an import).
    summary: ImportSummary | None = None


# The wiring diagram (``diagram.py`` lays it out).


class DiagramRef(BaseModel):
    """An element of the supply graph: a device or a node, by id."""

    type: Literal["device", "node"]
    id: int


class DiagramRect(BaseModel):
    """A rectangle in the diagram: its top-left corner and size, in CSS pixels."""

    x: float
    y: float
    width: float
    height: float


class DiagramPoint(BaseModel):
    """A point of a line in the diagram, in CSS pixels."""

    x: float
    y: float


class DiagramBox(BaseModel):
    """Where an element is drawn."""

    ref: DiagramRef
    rect: DiagramRect
    #: "tree" on its row, "stack" hung in its parent's column of leaves, "beside" a source in
    #: the column beside what it is connected into.
    placement: Literal["tree", "stack", "beside"]


class CrossedPhase(BaseModel):
    """A phase a feed crosses: the fed side's phase and the supply's phase it is wired to."""

    own: str
    supply: str


class DiagramEdge(BaseModel):
    """The line of one supply link, from what feeds to what is fed."""

    parent: DiagramRef
    child: DiagramRef
    #: "cable" between two places (a node at either end, or two panels), "wire" inside a
    #: panel, "source" for a power source's connection.
    kind: Literal["wire", "cable", "source"]
    points: list[DiagramPoint]
    #: The phases the link crosses, in the site's phase order; empty when it crosses none.
    crossed: list[CrossedPhase]
    #: The room kept beside the line for saying which phases it crosses, when it crosses any.
    label: DiagramRect | None


class DiagramRegion(BaseModel):
    """A shaded rectangle over part of what a backup unit keeps supplied."""

    backup_unit_id: int
    rect: DiagramRect


class DiagramOut(BaseModel):
    """A site's single-line diagram, laid out: everything connected to a grid connection is
    drawn, and everything else listed in ``unconnected``, devices in rail order then nodes."""

    width: float
    height: float
    boxes: list[DiagramBox]
    edges: list[DiagramEdge]
    regions: list[DiagramRegion]
    unconnected: list[DiagramRef]
    #: Whether the site has a power source, connected or not: parts of it can then be live with
    #: the grid switched off, marked or not.
    power_sources: bool
