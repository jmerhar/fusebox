"""A site loaded whole: its settings, panels, rows, devices and nodes.

A site is small (a few panels, at most 2000 devices and 200 nodes), so a write loads all of it,
checks the change against the whole, and answers with derived values that may have moved
anywhere in it.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Device, Node, Panel, Row, Site
from .topology import Topology


@dataclass
class SiteState:
    """One site's rows, as the session holds them: changing one changes what is saved."""

    site: Site
    panels: list[Panel]
    rows: list[Row]
    devices: list[Device]
    nodes: list[Node]

    def topology(self) -> Topology:
        """The derived values of the site as it stands, including any unsaved change."""
        return Topology(self.site.phase_names, self.panels, self.rows, self.devices, self.nodes)

    def find[T: (Panel, Row, Device, Node)](self, model: type[T], ident: int) -> T | None:
        """The site's panel, row, device or node (by ``model``) with id ``ident``, or None."""
        records = {Panel: self.panels, Row: self.rows, Device: self.devices, Node: self.nodes}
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
    """Everything in ``site``, panels and rows in order."""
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
    return SiteState(site, list(panels), list(rows), list(devices), list(nodes))
