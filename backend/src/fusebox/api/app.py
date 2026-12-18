"""The application factory."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from jigkit.logging import configure_logging
from jigkit.web import (
    health_router,
    install_security_headers,
    install_write_guard,
    manifest_router,
    mount_spa,
)
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from .. import __summary__, __version__
from ..auth import WRITE_HEADER_VALUE
from ..config import Settings, get_settings
from ..validation import Invalid
from .deps import build_services, get_session
from .routers import (
    account,
    auth,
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
    # setup and the two logins are the only routes open without one.
    for module in (setup, auth, passkeys, account):
        app.include_router(module.router, prefix=API_PREFIX)
    # The installation's routers need a session for every route, whether or not a route names
    # the user; tests/test_access.py sweeps the schema for any route that answers without one.
    for module in (sites, panels, devices, templates, exchange, diagram):
        app.include_router(module.router, prefix=API_PREFIX, dependencies=[Depends(get_session)])
    app.add_exception_handler(Invalid, refuse_invalid)
    app.add_exception_handler(RequestValidationError, refuse_unvalidated)
    app.add_exception_handler(StarletteHTTPException, refuse_unreadable)
    # Every write needs the interface's header and, with an Origin, the app's own; with the
    # SameSite=Lax session cookie this is the second of two locks against cross-site writes.
    install_write_guard(
        app, value=WRITE_HEADER_VALUE, public_url=settings.public_url, prefix=API_PREFIX
    )
    install_security_headers(app)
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
    """Answer an HTTP error as FastAPI does, but a body FastAPI could not read with the code
    ``unreadable_body`` in place of its sentence, so the interface can explain it."""
    assert isinstance(failure, StarletteHTTPException)
    if failure.status_code == status.HTTP_400_BAD_REQUEST and failure.detail == UNREADABLE_BODY:
        failure = HTTPException(status.HTTP_400_BAD_REQUEST, "unreadable_body")
    return await http_exception_handler(request, failure)


async def refuse_invalid(_request: Request, failure: Exception) -> JSONResponse:
    """Answer a change that breaks one of a site's rules with 422, the rule's code, and where
    in the body it is broken when the rule says."""
    assert isinstance(failure, Invalid)
    body: dict[str, object] = {"detail": failure.code}
    if failure.at is not None:
        body["at"] = failure.at
    return JSONResponse(body, status.HTTP_422_UNPROCESSABLE_CONTENT)
