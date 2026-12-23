"""The database's tables, on jigkit's declarative base.

jigkit's base names every constraint deterministically, so migrations generated on different
machines agree; ``UtcDateTime`` keeps times timezone-aware in SQLite; the session and passkey
tables take their columns from jigkit's mixins and add who they belong to.

An installation is a ``Site``: its ``Cupboard``s, each cupboard's ``Panel``s and
``WarningSticker``s, each panel's ``Row``s (DIN rails), the ``Device``s on the rows, and the supply
equipment outside the panels as ``Node``s. A device has a physical
place (its row, module position and span) and, separately, an electrical supply: the one device
or node it is fed from, with an optional phase map. Nothing derived from that supply graph is
stored; ``topology.py`` computes it. Every change to a site is a ``Change`` row, written in the
same transaction, which is what undo reverts.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from jigkit.auth.passkeys import PasskeyMixin
from jigkit.auth.sessions import SessionMixin
from jigkit.models import Base, TimestampMixin, UtcDateTime, utcnow
from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

__all__ = [
    "DEFAULT_PHASE_NAMES",
    "Base",
    "Change",
    "Cupboard",
    "Device",
    "Node",
    "Panel",
    "Passkey",
    "Row",
    "Session",
    "Site",
    "StickerTemplate",
    "User",
    "WarningSticker",
    "utcnow",
]

#: The phase names a new site starts with.
DEFAULT_PHASE_NAMES = ["L1", "L2", "L3"]

#: Rows that undo can put back keep their ids for good: SQLite's AUTOINCREMENT never hands a
#: deleted row's id to a new one, so a change's ``entity_id`` names one thing only.
NEVER_REUSE_IDS = {"sqlite_autoincrement": True}


class User(TimestampMixin, Base):
    """Someone who logs in."""

    __tablename__ = "user"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    login: Mapped[str] = mapped_column(String(100), unique=True)
    password_hash: Mapped[str] = mapped_column(String(200))
    #: The handle their passkeys carry in place of anything that identifies them; made with the
    #: first passkey.
    webauthn_handle: Mapped[bytes | None] = mapped_column(
        LargeBinary(64), unique=True, nullable=True
    )


class Session(SessionMixin, Base):
    """A browser that is logged in."""

    __tablename__ = "session"

    user_id: Mapped[int] = mapped_column(ForeignKey("user.id", ondelete="CASCADE"), index=True)

    user: Mapped[User] = relationship(lazy="joined")


class Passkey(PasskeyMixin, Base):
    """A passkey someone logs in with instead of their password."""

    __tablename__ = "passkey"

    user_id: Mapped[int] = mapped_column(ForeignKey("user.id", ondelete="CASCADE"), index=True)

    user: Mapped[User] = relationship(lazy="joined")


class StickerTemplate(Base):
    """A sheet of sticker labels: its page size and the grid of labels on it, in millimetres.

    Shared by every site. The initial migration seeds Avery L7168.
    """

    __tablename__ = "sticker_template"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    page_width_mm: Mapped[float] = mapped_column(Float)
    page_height_mm: Mapped[float] = mapped_column(Float)
    label_width_mm: Mapped[float] = mapped_column(Float)
    label_height_mm: Mapped[float] = mapped_column(Float)
    columns: Mapped[int] = mapped_column(Integer)
    rows: Mapped[int] = mapped_column(Integer)
    margin_left_mm: Mapped[float] = mapped_column(Float)
    margin_top_mm: Mapped[float] = mapped_column(Float)
    gap_x_mm: Mapped[float] = mapped_column(Float)
    gap_y_mm: Mapped[float] = mapped_column(Float)


class Site(TimestampMixin, Base):
    """One installation, with its panels, supply nodes and history."""

    __tablename__ = "site"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    #: The three phases' names, in order; devices and phase maps name phases by these.
    phase_names: Mapped[list[str]] = mapped_column(JSON, default=lambda: list(DEFAULT_PHASE_NAMES))
    show_details: Mapped[bool] = mapped_column(Boolean, default=True)
    show_phase: Mapped[bool] = mapped_column(Boolean, default=True)
    show_rating: Mapped[bool] = mapped_column(Boolean, default=True)
    default_template_id: Mapped[int | None] = mapped_column(
        ForeignKey("sticker_template.id"), nullable=True, index=True
    )
    #: How far the sticker sheets are shifted right and down when printed, in millimetres, to
    #: make up for a printer's offset.
    nudge_x_mm: Mapped[float] = mapped_column(Float, default=0.0)
    nudge_y_mm: Mapped[float] = mapped_column(Float, default=0.0)
    #: Counts the batches of changes recorded to the site and its contents, and the undos; a
    #: client sends the revision it read with a change to the settings, so it cannot overwrite
    #: a change it has not seen.
    revision: Mapped[int] = mapped_column(Integer, default=0)


class Cupboard(Base):
    """A cupboard in a site, in order: the panels behind one door, which number their circuits
    as one and share a door map, and the warning stickers it carries."""

    __tablename__ = "cupboard"
    __table_args__ = NEVER_REUSE_IDS

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("site.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    position: Mapped[int] = mapped_column(Integer, default=0)


class WarningSticker(Base):
    """A second-power-source warning sticker of a cupboard, in order: a title and a text, as its
    owner writes them, one sticker for each (one per language, say)."""

    __tablename__ = "warning_sticker"
    __table_args__ = NEVER_REUSE_IDS

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    cupboard_id: Mapped[int] = mapped_column(
        ForeignKey("cupboard.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0)
    title: Mapped[str] = mapped_column(String(100), default="")
    text: Mapped[str] = mapped_column(Text, default="")
    #: Whether the print view prints it, as a row's ``print`` says for its labels.
    print: Mapped[bool] = mapped_column(Boolean, default=True)


class Panel(Base):
    """A board in a cupboard, in order."""

    __tablename__ = "panel"
    __table_args__ = NEVER_REUSE_IDS

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("site.id", ondelete="CASCADE"), index=True)
    cupboard_id: Mapped[int] = mapped_column(
        ForeignKey("cupboard.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    #: Its place among its cupboard's panels.
    position: Mapped[int] = mapped_column(Integer, default=0)
    module_width_mm: Mapped[float] = mapped_column(Float, default=17.5)
    #: "sequential" numbers circuits along the rails; "module" by their module position.
    numbering: Mapped[str] = mapped_column(String(20), default="sequential")


class Row(Base):
    """A DIN rail in a panel, in order, and the label zone under it."""

    __tablename__ = "row"
    __table_args__ = NEVER_REUSE_IDS

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    panel_id: Mapped[int] = mapped_column(ForeignKey("panel.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    modules: Mapped[int] = mapped_column(Integer)
    label_height_mm: Mapped[float] = mapped_column(Float, default=57.0)
    print: Mapped[bool] = mapped_column(Boolean, default=True)


class SupplyMixin:
    """What a device or node is fed from: one device or one node, or nothing.

    ``supply_phase_map`` stores None as SQL NULL (``none_as_null``), not JSON ``null``, so
    ``IS NULL`` finds it; so do ``Change.before`` and ``after``.

    ``supply_phase_map`` maps each of the site's phase names, as the fed element knows them, to
    the phase of its supply it is connected to. For a source node (an inverter, a battery…) the
    link means the element it is connected into.
    """

    supply_device_id: Mapped[int | None] = mapped_column(
        ForeignKey("device.id", ondelete="SET NULL", use_alter=True), nullable=True, index=True
    )
    supply_node_id: Mapped[int | None] = mapped_column(
        ForeignKey("node.id", ondelete="SET NULL"), nullable=True, index=True
    )
    supply_phase_map: Mapped[dict[str, str] | None] = mapped_column(
        JSON(none_as_null=True), nullable=True
    )


class Device(SupplyMixin, Base):
    """Something on a row: at a module position, so many modules wide."""

    __tablename__ = "device"
    __table_args__ = NEVER_REUSE_IDS

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("site.id", ondelete="CASCADE"), index=True)
    row_id: Mapped[int] = mapped_column(ForeignKey("row.id", ondelete="CASCADE"), index=True)
    #: The first module it occupies, counted from 0 at the rail's left end.
    position: Mapped[int] = mapped_column(Integer)
    span: Mapped[int] = mapped_column(Integer, default=1)
    kind: Mapped[str] = mapped_column(String(20))
    poles: Mapped[int] = mapped_column(Integer, default=1)
    rating: Mapped[str] = mapped_column(String(20), default="")
    sensitivity_ma: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rcd_type: Mapped[str | None] = mapped_column(String(2), nullable=True)
    make_model: Mapped[str] = mapped_column(String(100), default="")
    #: Typed by hand in place of the number its cupboard's numbering gives it.
    label: Mapped[str | None] = mapped_column(String(20), nullable=True)
    name: Mapped[str] = mapped_column(String(200), default="")
    details: Mapped[str] = mapped_column(Text, default="")
    #: One of the site's phase names or "3-phase", as printed in its own panel.
    phase: Mapped[str | None] = mapped_column(String(20), nullable=True)
    #: An RCD's or RCBO's band colour, in place of the palette's.
    colour: Mapped[str | None] = mapped_column(String(7), nullable=True)
    spd_type: Mapped[str | None] = mapped_column(String(3), nullable=True)
    spd_config: Mapped[str | None] = mapped_column(String(3), nullable=True)
    spd_signalling: Mapped[bool] = mapped_column(Boolean, default=False)


class Node(SupplyMixin, Base):
    """Supply equipment outside the panels: the grid connection, a meter, a backup unit…"""

    __tablename__ = "node"
    __table_args__ = NEVER_REUSE_IDS

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("site.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(200), default="")
    details: Mapped[str] = mapped_column(Text, default="")


class Change(Base):
    """One recorded change to a site, with the record as it was before and after.

    The changes one request makes share a ``batch``, which undo reverts as one.
    """

    __tablename__ = "change"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("site.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True
    )
    batch: Mapped[str] = mapped_column(String(32), index=True)
    at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    entity: Mapped[str] = mapped_column(String(20))
    entity_id: Mapped[int] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(10))
    before: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    after: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    undone: Mapped[bool] = mapped_column(Boolean, default=False)
    #: For an undone change: the site's newest change id when its batch was undone. Redo brings
    #: back only a batch whose mark is still the newest id, so any change made since ends it.
    undo_mark: Mapped[int | None] = mapped_column(Integer, nullable=True)
    #: What the whole batch did, in place of listing its changes, held by the batch's first
    #: change: an import's source and how many panels, devices and nodes it made.
    summary: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
