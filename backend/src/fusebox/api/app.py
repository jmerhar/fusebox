"""The application factory."""

import ipaddress
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager
from http import HTTPStatus
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from jigkit.logging import configure_logging
from jigkit.web import (
    WRITES,
    health_router,
    install_security_headers,
    install_write_guard,
    manifest_router,
    mount_spa,
)
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .. import __summary__, __version__
from ..auth import WRITE_HEADER_VALUE
from ..config import Settings, get_settings
from ..validation import Invalid
from .deps import build_services, get_session
from .document import MAX_IMPORT_BYTES
from .routers import (
    account,
    auth,
    cupboards,
    devices,
    diagram,
    exchange,
    panels,
    passkeys,
    setup,
    sites,
    templates,
)

API_PREFIX = "/api"
#: The app's name and description for its manifest, in English: the interface's language.
APP_NAME = "Fusebox"
WORDS = {"en": (APP_NAME, __summary__)}
#: The splash screen behind the icon while the app opens, and the colour of the system bars.
BACKGROUND = "#f7f6f2"
THEME = "#2f6f5e"
#: The largest request body a route takes unless ``BODY_LIMITS`` says otherwise, in bytes: many
#: times the largest record or setting, and small enough that parsing any body this size stays
#: cheap.
MAX_BODY_BYTES = 2**20
#: The routes that take larger bodies, by path, and the most they take.
BODY_LIMITS = {
    f"{API_PREFIX}/sites/import": MAX_IMPORT_BYTES,
    f"{API_PREFIX}/sites/import/prototype": MAX_IMPORT_BYTES,
}


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the application for ``settings``, or the environment's when none are given."""
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Again here, since a reloading development server runs the application in a process of
        # its own that never runs __main__.
        configure_logging(settings)
        services = build_services(settings)
        app.state.services = services
        try:
            yield
        finally:
            await services.engine.dispose()

    app = FastAPI(
        title="Fusebox",
        summary=__summary__,
        version=__version__,
        lifespan=lifespan,
        docs_url=f"{API_PREFIX}/docs",
        redoc_url=None,
        openapi_url=f"{API_PREFIX}/openapi.json",
    )
    app.include_router(
        health_router(check_database, version=__version__, revision=settings.revision),
        prefix=API_PREFIX,
    )
    # Each route that acts on an account asks for the session itself (SessionDep or UserDep);
    # setup, the two logins and logout are the only routes here open without one, as is the
    # health route above.
    for router in (setup.router, auth.router, passkeys.router, passkeys.login, account.router):
        app.include_router(router, prefix=API_PREFIX)
    # The installation's routers need a session for every route, whether or not a route names
    # the user; tests/test_access.py sweeps the schema for any route that answers without one.
    for module in (sites, cupboards, panels, devices, templates, exchange, diagram):
        app.include_router(module.router, prefix=API_PREFIX, dependencies=[Depends(get_session)])
    app.add_exception_handler(Invalid, refuse_invalid)
    app.add_exception_handler(RequestValidationError, refuse_unvalidated)
    app.add_exception_handler(StarletteHTTPException, refuse_unreadable)
    app.add_exception_handler(OperationalError, refuse_busy)
    # Inside the headers' middleware, so their refusals carry them too.
    app.add_middleware(BodyLimit, default=MAX_BODY_BYTES, limits=BODY_LIMITS)
    if settings.public_url:
        app.add_middleware(HostCheck, public_url=settings.public_url)
    # Every write needs the interface's header and, with an Origin, the app's own; with the
    # SameSite=Lax session cookie this is the second of two locks against cross-site writes.
    install_write_guard(
        app, value=WRITE_HEADER_VALUE, public_url=settings.public_url, prefix=API_PREFIX
    )
    install_security_headers(app)
    app.add_middleware(HeadAsGet)
    app.include_router(manifest_router(WORDS, background_color=BACKGROUND, theme_color=THEME))
    mount_spa(app, settings.static_dir, api_prefix=API_PREFIX)
    return app


async def check_database(request: Request) -> None:
    """Run a trivial query, raising if the database cannot answer."""
    async with request.app.state.services.engine.connect() as connection:
        await connection.execute(text("SELECT 1"))


#: What FastAPI puts in a validation error that is left out of the answer: the input, which may
#: hold what JSON cannot carry (NaN) or nest too deep to encode, and the rule's context, which may
#: hold an exception.
UNANSWERED = frozenset({"input", "ctx"})


async def refuse_unvalidated(_request: Request, failure: Exception) -> JSONResponse:
    """Answer a request FastAPI could not validate as it does, 422 with a ``detail`` list of
    each error's type, location and message, without what ``UNANSWERED`` names."""
    assert isinstance(failure, RequestValidationError)
    errors = [
        {key: value for key, value in error.items() if key not in UNANSWERED}
        for error in failure.errors()
    ]
    return JSONResponse({"detail": errors}, status.HTTP_422_UNPROCESSABLE_CONTENT)


#: FastAPI's reason for a body it could not read at all, such as one that is not UTF-8 text.
UNREADABLE_BODY = "There was an error parsing the body"


async def refuse_unreadable(request: Request, failure: Exception) -> Response:
    """Answer an HTTP error as FastAPI does, but with a code in place of the sentence of a body
    FastAPI could not read (``unreadable_body``), a path no route has (``not_found``) and a
    method the route does not take (``method_not_allowed``), so the interface can explain
    them."""
    assert isinstance(failure, StarletteHTTPException)
    code, headers = failure.status_code, failure.headers
    if code == status.HTTP_400_BAD_REQUEST and failure.detail == UNREADABLE_BODY:
        failure = HTTPException(status.HTTP_400_BAD_REQUEST, "unreadable_body")
    elif code == status.HTTP_404_NOT_FOUND and failure.detail == HTTPStatus(code).phrase:
        failure = HTTPException(status.HTTP_404_NOT_FOUND, "not_found", headers=headers)
    elif code == status.HTTP_405_METHOD_NOT_ALLOWED:
        failure = HTTPException(status.HTTP_405_METHOD_NOT_ALLOWED, "method_not_allowed", headers)
    return await http_exception_handler(request, failure)


#: What SQLite says when a write waited for its lock longer than its busy timeout.
LOCKED = "database is locked"


async def refuse_busy(request: Request, failure: Exception) -> Response:
    """Answer a write that waited too long for the database with 503 ``database_busy``, which
    the person can try again; any other database failure is the server's error."""
    assert isinstance(failure, OperationalError)
    if LOCKED not in str(failure.orig):
        raise failure
    busy = HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "database_busy")
    return await http_exception_handler(request, busy)


async def refuse_invalid(_request: Request, failure: Exception) -> JSONResponse:
    """Answer a change that breaks one of a site's rules with 422, the rule's code, and where
    in the body it is broken when the rule says."""
    assert isinstance(failure, Invalid)
    body: dict[str, object] = {"detail": failure.code}
    if failure.at is not None:
        body["at"] = failure.at
    return JSONResponse(body, status.HTTP_422_UNPROCESSABLE_CONTENT)


class BodyLimit:
    """Refuse a request whose body is larger than its route takes, with 413 ``body_too_large``:
    at once when its Content-Length says so, else as soon as what has arrived passes the limit,
    so a large body is never held whole. The limit is ``limits``' for the request's path, else
    ``default``."""

    def __init__(self, app: ASGIApp, *, default: int, limits: Mapping[str, int]) -> None:
        self.app = app
        self.default = default
        self.limits = limits

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Pass the request on, counting its body against its limit."""
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = self.limits.get(scope["path"], self.default)
        declared = Request(scope).headers.get("content-length", "")
        if declared.isdecimal() and int(declared) > limit:
            too_large = HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "body_too_large")
            refusal = await http_exception_handler(Request(scope), too_large)
            await refusal(scope, receive, send)
            return
        received = 0

        async def receive_counted() -> Message:
            """The next part of the request, refused once the parts pass the limit."""
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "body_too_large")
            return message

        await self.app(scope, receive_counted, send)


class HostCheck:
    """With a public URL set, refuse a request sent to any other host with 400
    ``unknown_host``, and a write from any other origin with 403 ``foreign_origin``.

    A page elsewhere whose name has been pointed at this server (DNS rebinding) reaches it
    under its own name, so it is refused, setup included. A loopback host (``localhost``,
    127.0.0.1, ::1) is let through on any port, with its own origin: the container's health
    check, a reverse proxy that names the app by its address, and an SSH tunnel all send one,
    and no page elsewhere can. The public host is matched with or without its scheme's default
    port, as a proxy may name it either way.
    """

    def __init__(self, app: ASGIApp, *, public_url: str) -> None:
        self.app = app
        parts = urlsplit(public_url)
        default = {"http": 80, "https": 443}.get(parts.scheme)
        name = parts.netloc.lower().removesuffix(f":{default}")
        self.hosts = {name, f"{name}:{default}"} if ":" not in name.split("]")[-1] else {name}
        self.origin = f"{parts.scheme}://{name}"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Pass on a request to the public host or a loopback one, refusing the rest."""
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Request(scope).headers
        host = headers.get("host", "").lower()
        if host in self.hosts:
            origins = {self.origin}
        elif is_loopback(host):
            origins = {f"http://{host}", f"https://{host}"}
        else:
            refusal = HTTPException(status.HTTP_400_BAD_REQUEST, "unknown_host")
            await (await http_exception_handler(Request(scope), refusal))(scope, receive, send)
            return
        origin = headers.get("origin")
        if scope["method"] in WRITES and origin is not None and origin.lower() not in origins:
            refusal = HTTPException(status.HTTP_403_FORBIDDEN, "foreign_origin")
            await (await http_exception_handler(Request(scope), refusal))(scope, receive, send)
            return
        await self.app(scope, receive, send)


def is_loopback(host: str) -> bool:
    """Whether ``host``, a Host header's value with or without a port, names this machine."""
    try:
        name = urlsplit(f"//{host}").hostname or ""
        return name == "localhost" or ipaddress.ip_address(name).is_loopback
    except ValueError:
        return False


class HeadAsGet:
    """Answer HEAD as GET, without the body: the same status and headers, Content-Length
    included, so a monitor or a link checker can ask whether a page is there."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Pass a HEAD request on as GET, dropping what the answer's body holds."""
        if scope["type"] != "http" or scope["method"] != "HEAD":
            await self.app(scope, receive, send)
            return

        async def send_without_body(message: Message) -> None:
            if message["type"] == "http.response.body":
                message = {**message, "body": b""}
            await send(message)

        await self.app({**scope, "method": "GET"}, receive, send_without_body)
