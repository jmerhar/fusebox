"""The application as a whole: the health check, the write guard and the built interface."""

import json
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
from conftest import L7168
from helpers import Builder
from pydantic import BaseModel

from fusebox.api.app import MAX_BODY_BYTES, BodyLimit, create_app
from fusebox.api.document import FORMAT, MAX_IMPORT_BYTES, VERSION, PrototypeIn
from fusebox.api.prototype import max_length
from fusebox.api.schemas import (
    DeviceFields,
    NodeFields,
    PanelFields,
    PhaseName,
    SiteFields,
    TemplateIn,
)
from fusebox.auth import SESSION_COOKIE
from fusebox.config import Settings
from fusebox.validation import MAX_DEVICES, MAX_NODES

BASE_URL = "http://fusebox.test"
JSON = {"content-type": "application/json"}
#: The most panels a document holds.
MAX_PANELS = 100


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


class TestBodyLimits:
    """A body larger than its route takes is refused without being read whole, and a route
    behind a session reads none without one."""

    async def test_a_body_past_the_limit_is_refused_with_a_code(self, client, user) -> None:
        body = b'{"name": "' + b"a" * MAX_BODY_BYTES + b'"}'
        response = await client.post("/api/sites", content=body, headers=JSON)
        assert (response.status_code, response.json()) == (413, {"detail": "body_too_large"})

        # Sent in parts with no length given, it is refused once the parts pass the limit.
        async def parts() -> AsyncIterator[bytes]:
            yield b'{"name": "'
            for _ in range(MAX_BODY_BYTES // 2**16 + 1):
                yield b"a" * 2**16
            yield b'"}'

        response = await client.post("/api/sites", content=parts(), headers=JSON)
        assert (response.status_code, response.json()) == (413, {"detail": "body_too_large"})
        response = await client.post("/api/auth/login", content=body, headers=JSON)
        assert (response.status_code, response.json()) == (413, {"detail": "body_too_large"})

    async def test_an_import_takes_more_up_to_its_own_limit(self, client, user) -> None:
        # Past the routes' common limit, within the import's.
        node = {"kind": "switch", "name": "😀" * 200, "details": "😀" * 2000}
        nodes = [{"key": f"n{index}", **node} for index in range(200)]
        document = {"format": "fusebox-site", "version": 1, "site": {"name": "S"}, "nodes": nodes}
        body = json.dumps(document, ensure_ascii=False).encode()
        assert MAX_BODY_BYTES < len(body) < MAX_IMPORT_BYTES
        response = await client.post("/api/sites/import", content=body, headers=JSON)
        assert response.status_code == 201, response.text

        body = b'{"text": "' + b"a" * MAX_IMPORT_BYTES + b'"}'
        for path in ("/api/sites/import", "/api/sites/import/prototype"):
            response = await client.post(path, content=body, headers=JSON)
            assert (response.status_code, response.json()) == (413, {"detail": "body_too_large"})

    async def test_without_a_session_no_body_is_read(self, client, user, new_client) -> None:
        async with new_client() as stranger:
            response = await stranger.post("/api/sites/import", content=b"[", headers=JSON)
            assert (response.status_code, response.json()["detail"]) == (401, "not_authenticated")
            response = await stranger.post("/api/sites", content=b"[", headers=JSON)
            assert response.status_code == 401
            # An ended session is no session.
            stranger.cookies.set(SESSION_COOKIE, "ended")
            response = await stranger.post("/api/sites", content=b"[", headers=JSON)
            assert response.status_code == 401
        # The same request with a session is read, and refused for what it holds.
        response = await client.post("/api/sites", content=b"[", headers=JSON)
        assert response.status_code == 422


async def test_the_body_limit_passes_on_what_is_not_a_request() -> None:
    seen = []

    async def app(scope, receive, send) -> None:
        seen.append(scope["type"])

    await BodyLimit(app, default=0, limits={})({"type": "lifespan"}, None, None)
    assert seen == ["lifespan"]


async def test_a_body_announced_as_too_large_is_refused_unread() -> None:
    sent: list[dict] = []

    async def app(scope, receive, send) -> None:
        raise AssertionError("passed on")

    async def receive() -> dict:
        raise AssertionError("read")

    async def send(message: dict) -> None:
        sent.append(message)

    scope = {"type": "http", "path": "/api/sites", "headers": [(b"content-length", b"11")]}
    await BodyLimit(app, default=10, limits={})(scope, receive, send)
    assert (sent[0]["status"], json.loads(sent[1]["body"])) == (413, {"detail": "body_too_large"})


def largest_document(character: str) -> dict:
    """A document at every limit an import checks, each text field as long as it may be, written
    in ``character``."""

    def text(model: type[BaseModel], field: str) -> str:
        """``field`` of ``model`` at its longest."""
        return character * max_length(model.model_fields[field])

    phase_map = {"L1": "L2", "L2": "L3", "L3": "L1"}

    def device(key: int, position: int) -> dict:
        """A device with every field filled."""
        strings = ("rating", "make_model", "label", "name", "details", "phase")
        return {
            "key": f"d{key}",
            "supply": f"d{key - 1}",
            "supply_phase_map": phase_map,
            "position": position,
            "kind": "breaker",
            **{field: text(DeviceFields, field) for field in strings},
        }

    per_row = MAX_DEVICES // MAX_PANELS
    panels = [
        {
            "name": text(PanelFields, "name"),
            "rows": [{"modules": per_row, "devices": []}],
        }
        for _ in range(MAX_PANELS)
    ]
    for index in range(MAX_DEVICES):
        panels[index // per_row]["rows"][0]["devices"].append(device(index, index % per_row))
    nodes = [
        {
            "key": f"n{index}",
            "kind": "switch",
            "name": text(NodeFields, "name"),
            "details": text(NodeFields, "details"),
            "supply_phase_map": phase_map,
        }
        for index in range(MAX_NODES)
    ]
    site = {
        "name": text(SiteFields, "name"),
        "phase_names": [character * PhaseName.__metadata__[0].max_length] * 3,
        "isolation_instructions": text(SiteFields, "isolation_instructions"),
        "default_template": {**L7168, "name": text(TemplateIn, "name")},
    }
    return {"format": FORMAT, "version": VERSION, "site": site, "panels": panels, "nodes": nodes}


def test_the_largest_import_fits_its_limit() -> None:
    for character in ("a", "\n", "中", "😀"):
        body = json.dumps(largest_document(character), ensure_ascii=False).encode()
        assert len(body) < MAX_IMPORT_BYTES, (character, len(body))
    text = "😀" * max_length(PrototypeIn.model_fields["text"])
    assert len(json.dumps({"text": text}, ensure_ascii=False).encode()) < MAX_IMPORT_BYTES
