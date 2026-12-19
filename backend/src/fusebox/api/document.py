"""The format a whole site is exported in and imported from.

A document holds no database ids: cupboards hold their warning stickers and panels, panels their
rows and rows their devices, in order, so a place in a list is a position, and a supply link names
the device or node it is fed from by a ``key`` local to the document. Each record carries the same
fields, with the same limits, as the API takes when it is made one at a time, so a document is valid
exactly when building the site through the API would be. The site's sticker template, shared between
sites and numbered apart on each server, travels by its name and dimensions.
"""

from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    Field,
    StringConstraints,
    ValidationInfo,
    field_validator,
)
from pydantic_core import PydanticCustomError

from ..validation import MAX_CUPBOARDS, MAX_PANELS, MAX_ROWS, MAX_STICKERS
from .schemas import (
    CupboardFields,
    DeviceFields,
    In,
    NodeFields,
    PanelFields,
    RowFields,
    SiteFields,
    SiteOut,
    StickerFields,
    TemplateIn,
)

#: What a document says it is, and the version of its format.
FORMAT = "fusebox-site"
VERSION = 2
#: The largest body an import takes, in bytes: a document at every limit with each text field
#: full of four-byte characters, the most any character takes in UTF-8, and the prototype's
#: largest file, fit with room to spare.
MAX_IMPORT_BYTES = 24 * 2**20

#: A device's or node's name within one document; devices and nodes share the names.
Key = Annotated[str, StringConstraints(min_length=1, max_length=50)]


class Keyed(In):
    """A device or node, named for the supply links in the document that point to it."""

    key: Key


class Supplied(In):
    """What a device or node is fed from: the key of a device or node in the same document."""

    supply: Key | None = None
    #: Each of the site's phase names, as the fed side knows them, to its supply's phase.
    supply_phase_map: dict[str, str] | None = None


class DeviceDocument(Supplied, DeviceFields, Keyed):
    """A device on a row: its position along the rail, what it is, and its supply."""


class RowDocument(RowFields):
    """A row, with its devices from left to right."""

    devices: list[DeviceDocument] = Field(default_factory=list, max_length=200)


class PanelDocument(PanelFields):
    """A panel, with its rows from top to bottom."""

    rows: list[RowDocument] = Field(default_factory=list, max_length=MAX_ROWS)


class CupboardDocument(CupboardFields):
    """A cupboard, with its warning stickers and its panels, in order."""

    stickers: list[StickerFields] = Field(default_factory=list, max_length=MAX_STICKERS)
    panels: list[PanelDocument] = Field(default_factory=list, max_length=MAX_PANELS)


class NodeDocument(Supplied, NodeFields, Keyed):
    """Supply equipment outside the panels."""


class TemplateDocument(TemplateIn):
    """A sticker template by its name and dimensions: importing reuses one with the same name
    and dimensions, and adds it when there is none; the same dimensions under another name are
    another template."""


class SiteSettingsDocument(SiteFields):
    """A site's settings, with its default sticker template, if it has one."""

    default_template: TemplateDocument | None = None


class SiteDocument(In):
    """A whole site, as exported and imported."""

    format: Literal["fusebox-site"]
    version: Literal[2]
    site: SiteSettingsDocument
    #: Holding at most ``validation.MAX_PANELS`` panels in all, which the import checks.
    cupboards: list[CupboardDocument] = Field(default_factory=list, max_length=MAX_CUPBOARDS)
    #: As many as a site holds (``validation.MAX_NODES``), which the import checks.
    nodes: list[NodeDocument] = Field(default_factory=list)

    @field_validator("format", "version", mode="before")
    @classmethod
    def _as_written(cls, value: object, info: ValidationInfo) -> object:
        """The format and version only as written, not a value that converts to them, such as
        ``true`` or ``1.0`` for the version."""
        expected: object = FORMAT if info.field_name == "format" else VERSION
        if type(value) is not type(expected):
            raise PydanticCustomError(
                "literal_error", "Input should be {expected}", {"expected": repr(expected)}
            )
        return value


class PrototypeIn(In):
    """A data.js from the earlier single-page label maker (the prototype), as text, and the name
    of the site to make from it."""

    text: str = Field(max_length=2_000_000)
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] = (
        "Imported site"
    )


class ImportResult(BaseModel):
    """The site an import made, and what it could not carry over, one sentence each."""

    site: SiteOut
    report: list[str]
