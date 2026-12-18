"""The application as a whole: the health check, the write guard and the built interface."""

from pathlib import Path

import httpx
from helpers import Builder

from fusebox.api.app import create_app
from fusebox.config import Settings

BASE_URL = "http://fusebox.test"


async def test_the_health_check_queries_the_database(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/health")

    assert response.status_code == 200
    assert response.json()["database"] == "connected"


async def test_the_manifest_adds_the_app_to_a_home_screen_in_english(new_client) -> None:
    async with new_client() as browser:
        response = await browser.get("/manifest.webmanifest", headers={"Accept-Language": "pt-PT"})

    assert response.status_code == 200
    assert response.json()["name"] == "Fusebox"
    assert response.json()["lang"] == "en"
    assert response.json()["icons"][0]["src"] == "/icons/icon-192.png"


async def test_a_write_without_the_header_is_refused(new_client, user) -> None:
    async with new_client(write_header=False) as browser:
        response = await browser.post("/api/sites", json={"name": "x"})

    assert (response.status_code, response.json()["detail"]) == (403, "missing_write_header")


async def test_the_built_interface_is_served_beside_the_api(data_dir: Path) -> None:
    web = data_dir / "web"
    web.mkdir()
    (web / "index.html").write_text("<html>Fusebox</html>")
    app = create_app(Settings(data_dir=data_dir, static_dir=web))
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url=BASE_URL) as browser:
        response = await browser.get("/sites/1")

    assert response.text == "<html>Fusebox</html>"


def test_the_schema_export_builds_the_app(tmp_path: Path) -> None:
    from fusebox.api.schema import build_app

    assert "/api/sites" in build_app(tmp_path).openapi()["paths"]


class TestBodiesThatFailValidation:
    """A body FastAPI cannot validate is refused with 422 and each error's type, location and
    message, whatever it holds: not the input, which JSON may not carry or nest that deep."""

    async def post(
        self, client: httpx.AsyncClient, path: str, body: str, params: dict | None = None
    ) -> httpx.Response:
        """POST ``body``, raw JSON text, to ``path`` with the query ``params``."""
        headers = {"content-type": "application/json"}
        return await client.post(path, content=body.encode(), headers=headers, params=params)

    async def test_a_number_json_cannot_carry(self, client, user) -> None:
        site = await Builder.new(client)
        response = await self.post(
            client,
            f"/api/sites/{site.site_id}/panels",
            '{"name": "P", "module_width_mm": NaN}',
            await site.at(),
        )
        assert response.status_code == 422
        assert response.json() == {
            "detail": [
                {
                    "type": "less_than_equal",
                    "loc": ["body", "module_width_mm"],
                    "msg": "Input should be less than or equal to 100",
                }
            ]
        }
        response = await self.post(
            client,
            "/api/sites/import",
            '{"format": "fusebox-site", "version": 1, "site": {"name": "S"}, '
            '"panels": [{"name": "P", "module_width_mm": Infinity}]}',
        )
        assert response.status_code == 422
        [error] = response.json()["detail"]
        assert (error["loc"], set(error)) == (
            ["body", "panels", 0, "module_width_mm"],
            {"type", "loc", "msg"},
        )

    async def test_nesting_too_deep_to_encode(self, client, user) -> None:
        site = await Builder.new(client)
        deep = '{"a": ' * 1000 + "1" + "}" * 1000
        response = await self.post(
            client,
            f"/api/sites/{site.site_id}/nodes",
            f'{{"kind": "grid", "supply_phase_map": {deep}}}',
            await site.at(),
        )
        assert response.status_code == 422
        assert [error["loc"] for error in response.json()["detail"]] == [
            ["body", "supply_phase_map", "a"]
        ]
        response = await self.post(
            client,
            "/api/sites/import",
            f'{{"format": "fusebox-site", "version": 1, "site": {{"name": "S"}}, "x": {deep}}}',
        )
        assert response.status_code == 422
        assert [error["loc"] for error in response.json()["detail"]] == [["body", "x"]]


async def test_a_body_that_cannot_be_read_is_refused_with_a_code(client, user) -> None:
    site = await Builder.new(client)
    headers = {"content-type": "application/json"}
    url = f"/api/sites/{site.site_id}/panels"
    # Not UTF-8, so not JSON text at all.
    response = await client.post(
        url, content=b'{"name": "\xff"}', headers=headers, params=await site.at()
    )
    assert (response.status_code, response.json()) == (400, {"detail": "unreadable_body"})
    # Every other HTTP error answers as FastAPI does.
    response = await client.post("/api/sites/99/panels", json={"name": "P"}, params={"revision": 0})
    assert (response.status_code, response.json()) == (404, {"detail": "not_found"})
