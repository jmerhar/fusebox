"""Who can reach what: every route but a few needs a session."""

import re

import httpx
from fastapi import FastAPI
from jigkit.web.access import route_templates

#: The only routes open without a session.
PUBLIC = {
    ("GET", "/api/health"),
    ("GET", "/api/setup"),
    ("POST", "/api/setup"),
    ("POST", "/api/auth/login"),
    ("POST", "/api/auth/logout"),
    ("POST", "/api/auth/passkey-login/options"),
    ("POST", "/api/auth/passkey-login"),
}


async def test_every_route_but_the_public_ones_needs_a_session(
    app: FastAPI, client: httpx.AsyncClient
) -> None:
    # A body that cannot be read: a route reads none without a session.
    answered = []
    for method, path in sorted(route_templates(app) - PUBLIC):
        concrete = re.sub(r"\{[^}]+\}", "1", path)
        headers = {"content-type": "application/json"}
        response = await client.request(method, concrete, content=b"[", headers=headers)
        if response.status_code != 401:
            answered.append((method, path, response.status_code))

    assert answered == [], "these answered without a session"


async def test_an_id_past_the_databases_range_is_refused_not_an_error(
    app: FastAPI, client: httpx.AsyncClient, user: dict
) -> None:
    # Whatever the body, a path id too large for SQLite is refused by name, or not found.
    unbounded = []
    for method, path in sorted(route_templates(app)):
        if "{" not in path:
            continue
        response = await client.request(method, re.sub(r"\{[^}]+\}", str(10**30), path), json={})
        detail = response.json().get("detail") if response.status_code == 422 else None
        if response.status_code != 404 and not (
            isinstance(detail, list) and any(error["loc"][0] == "path" for error in detail)
        ):
            unbounded.append((method, path, response.status_code))

    assert unbounded == []


async def test_the_public_routes_are_the_ones_listed(app: FastAPI) -> None:
    # A new public route has to be added to PUBLIC on purpose, after thought.
    assert route_templates(app) >= PUBLIC


async def test_the_sweep_reaches_the_sites_routes(app: FastAPI) -> None:
    # The sweep is only as good as the routes it sees.
    assert {("GET", "/api/sites/{site_id}"), ("POST", "/api/sites/{site_id}/undo")} <= (
        route_templates(app)
    )
