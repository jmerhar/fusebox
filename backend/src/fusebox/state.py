"""A site loaded whole: its settings, cupboards, warning stickers, panels, rows, devices and
nodes.

A site is small (a few panels, at most 2000 devices and 200 nodes), so a write loads all of it,
checks the change against the whole, and answers with derived values that may have moved
anywhere in it.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Cupboard, Device, Node, Panel, Row, Site, WarningSticker
from .topology import Topology


@dataclass
class SiteState:
    """One site's rows, as the session holds them: changing one changes what is saved."""

    site: Site
    cupboards: list[Cupboard]
    stickers: list[WarningSticker]
    panels: list[Panel]
    rows: list[Row]
    devices: list[Device]
    nodes: list[Node]

    def topology(self) -> Topology:
        """The derived values of the site as it stands, including any unsaved change."""
        return Topology(
            self.site.phase_names, self.ordered_panels(), self.rows, self.devices, self.nodes
        )

    def ordered_cupboards(self) -> list[Cupboard]:
        """The site's cupboards, in order."""
        return sorted(self.cupboards, key=lambda cupboard: (cupboard.position, cupboard.id))

    def ordered_panels(self) -> list[Panel]:
        """The site's panels, cupboard by cupboard and in order within each."""
        place = {cupboard.id: index for index, cupboard in enumerate(self.ordered_cupboards())}
        return sorted(
            self.panels,
            key=lambda panel: (place.get(panel.cupboard_id, 0), panel.position, panel.id),
        )

    def cupboard_panels(self, cupboard_id: int) -> list[Panel]:
        """A cupboard's panels, in order."""
        return sorted(
            (panel for panel in self.panels if panel.cupboard_id == cupboard_id),
            key=lambda panel: (panel.position, panel.id),
        )

    def cupboard_stickers(self, cupboard_id: int) -> list[WarningSticker]:
        """A cupboard's warning stickers, in order."""
        return sorted(
            (sticker for sticker in self.stickers if sticker.cupboard_id == cupboard_id),
            key=lambda sticker: (sticker.position, sticker.id),
        )

    def find[T: (Cupboard, WarningSticker, Panel, Row, Device, Node)](
        self, model: type[T], ident: int
    ) -> T | None:
        """The site's record of ``model`` with id ``ident``, or None."""
        records: dict[type, list] = {
            Cupboard: self.cupboards,
            WarningSticker: self.stickers,
            Panel: self.panels,
            Row: self.rows,
            Device: self.devices,
            Node: self.nodes,
        }
        return next((record for record in records[model] if record.id == ident), None)

    def panel_rows(self, panel_id: int) -> list[Row]:
        """A panel's rows, in order."""
        return sorted(
            (row for row in self.rows if row.panel_id == panel_id),
            key=lambda row: (row.position, row.id),
        )

    def row_devices(self, row_id: int) -> list[Device]:
        """The devices on a row, left to right."""
        return sorted(
            (device for device in self.devices if device.row_id == row_id),
            key=lambda device: (device.position, device.id),
        )


async def load_site(db: AsyncSession, site: Site) -> SiteState:
    """Everything in ``site``, cupboards, panels and rows in order."""
    cupboards = (
        await db.scalars(
            select(Cupboard)
            .where(Cupboard.site_id == site.id)
            .order_by(Cupboard.position, Cupboard.id)
        )
    ).all()
    stickers = (
        await db.scalars(
            select(WarningSticker)
            .join(Cupboard, WarningSticker.cupboard_id == Cupboard.id)
            .where(Cupboard.site_id == site.id)
            .order_by(WarningSticker.position, WarningSticker.id)
        )
    ).all()
    panels = (
        await db.scalars(
            select(Panel).where(Panel.site_id == site.id).order_by(Panel.position, Panel.id)
        )
    ).all()
    rows = (
        await db.scalars(
            select(Row)
            .join(Panel, Row.panel_id == Panel.id)
            .where(Panel.site_id == site.id)
            .order_by(Row.position, Row.id)
        )
    ).all()
    devices = (await db.scalars(select(Device).where(Device.site_id == site.id))).all()
    nodes = (await db.scalars(select(Node).where(Node.site_id == site.id).order_by(Node.id))).all()
    state = SiteState(
        site, list(cupboards), list(stickers), list(panels), list(rows), list(devices), list(nodes)
    )
    state.panels = state.ordered_panels()
    return state
