"""Small helpers the API tests share."""

from collections.abc import Awaitable
from typing import Any

import httpx


async def ok(request: Awaitable[httpx.Response], status: int = 200) -> Any:
    """The JSON body of a response that must have ``status``."""
    response = await request
    assert response.status_code == status, response.text
    return response.json() if response.content else None


async def refused(request: Awaitable[httpx.Response], status: int, detail: str) -> None:
    """Assert a request is refused with ``status`` and the code ``detail``."""
    response = await request
    assert (response.status_code, response.json().get("detail")) == (status, detail), response.text


#: The query of a write to a record that is not there, which is not found whatever revision it
#: carries.
ANY_REVISION = {"revision": 0}


async def at(client: httpx.AsyncClient, site_id: int) -> dict[str, int]:
    """The query a write to a site's panels, rows, devices or nodes carries: the site's
    revision as it stands now."""
    return {"revision": (await ok(client.get(f"/api/sites/{site_id}")))["revision"]}


class Builder:
    """Builds a site through the API, as the interface would, returning each record made."""

    def __init__(self, client: httpx.AsyncClient, site_id: int) -> None:
        self.client = client
        self.site_id = site_id
        #: The cupboards made through ``cupboard``, by name.
        self.cupboards: dict[str, dict] = {}

    @classmethod
    async def new(cls, client: httpx.AsyncClient, name: str = "Test house", **fields: Any):
        """A new site, and a builder for it."""
        site = await ok(client.post("/api/sites", json={"name": name, **fields}), 201)
        return cls(client, site["id"])

    async def cupboard(self, name: str = "Cupboard", **fields: Any) -> dict:
        """The cupboard of that name made through this builder, made when it is first named."""
        if name not in self.cupboards:
            body = {"name": name, **fields}
            url = f"/api/sites/{self.site_id}/cupboards"
            made = await ok(self.client.post(url, json=body, params=await self.at()), 201)
            self.cupboards[name] = made
        return self.cupboards[name]

    async def panel(self, name: str = "Panel", cupboard: str | None = None, **fields: Any) -> dict:
        """Add a panel: in the cupboard named ``cupboard`` (see ``cupboard``), else in one of
        its own."""
        body = {"name": name, **fields}
        if cupboard is not None:
            body["cupboard_id"] = (await self.cupboard(cupboard))["id"]
        url = f"/api/sites/{self.site_id}/panels"
        return await ok(self.client.post(url, json=body, params=await self.at()), 201)

    async def sticker(self, cupboard_id: int, **fields: Any) -> dict:
        """Add a warning sticker to a cupboard."""
        url = f"/api/cupboards/{cupboard_id}/stickers"
        return await ok(self.client.post(url, json=fields, params=await self.at()), 201)

    async def row(self, panel_id: int, modules: int = 12, **fields: Any) -> dict:
        """Add a row to a panel."""
        body = {"modules": modules, **fields}
        url = f"/api/panels/{panel_id}/rows"
        return await ok(self.client.post(url, json=body, params=await self.at()), 201)

    async def device(self, row_id: int, position: int, kind: str = "breaker", **fields) -> dict:
        """Put a device on a row."""
        body = {"row_id": row_id, "position": position, "kind": kind, **fields}
        url = f"/api/sites/{self.site_id}/devices"
        return await ok(self.client.post(url, json=body, params=await self.at()), 201)

    async def node(self, kind: str, **fields: Any) -> dict:
        """Add a supply node."""
        body = {"kind": kind, **fields}
        url = f"/api/sites/{self.site_id}/nodes"
        return await ok(self.client.post(url, json=body, params=await self.at()), 201)

    async def put(self, client: httpx.AsyncClient | None = None, **fields: Any) -> httpx.Response:
        """PUT the site's settings as ``fields``, from the revision it is at now, through
        ``client`` (the builder's own by default)."""
        browser = client or self.client
        revision = (await ok(browser.get(f"/api/sites/{self.site_id}")))["revision"]
        body = {"revision": revision, **fields}
        return await browser.put(f"/api/sites/{self.site_id}", json=body)

    async def at(self) -> dict[str, int]:
        """The query a write to the site's records carries: its revision as it stands now."""
        return await at(self.client, self.site_id)

    async def get(self) -> dict:
        """The whole site."""
        return await ok(self.client.get(f"/api/sites/{self.site_id}"))

    async def changes(self) -> list[dict]:
        """The site's changes, newest first."""
        return await ok(self.client.get(f"/api/sites/{self.site_id}/changes"))

    async def undo(self, status: int = 200) -> Any:
        """Undo the newest change, from the revision the site is at now."""
        url = f"/api/sites/{self.site_id}/undo"
        return await ok(self.client.post(url, params=await self.at()), status)

    async def redo(self, status: int = 200) -> Any:
        """Redo the change undone last, from the revision the site is at now."""
        url = f"/api/sites/{self.site_id}/redo"
        return await ok(self.client.post(url, params=await self.at()), status)
