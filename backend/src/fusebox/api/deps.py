"""Request dependencies and the services the application holds for its lifetime."""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Annotated

from anyio import CapacityLimiter
from fastapi import Depends, HTTPException, Path, Query, Request, Response, status
from fastapi.routing import APIRoute
from jigkit.auth import LoginThrottle
from jigkit.auth.passkeys import Ceremonies
from jigkit.db import create_engine, create_sessionmaker, session_scope
from jigkit.refusals import NOT_AUTHENTICATED
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from ..auth import SESSION_COOKIE, SESSIONS, password_limiter
from ..config import Settings
from ..models import Session, User
from .schemas import MAX_INT


@dataclass
class Services:
    """What the application builds once at startup and closes at shutdown."""

    settings: Settings
    engine: AsyncEngine
    sessionmaker: async_sessionmaker[AsyncSession]
    throttle: LoginThrottle
    #: Passkey challenges waiting for the authenticator's answer.
    ceremonies: Ceremonies = field(default_factory=Ceremonies)
    #: Held while the first account is made, so two browsers racing through setup cannot both
    #: make one.
    setup_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    #: Holds the password checks to a few at once.
    password_checks: CapacityLimiter = field(default_factory=password_limiter)
    #: Held by the request whose turn it is to write (``take_turn``), from its first write to
    #: the end of its transaction.
    write_turn: asyncio.Lock = field(default_factory=asyncio.Lock)


def build_services(settings: Settings) -> Services:
    """Build the services for ``settings``. Opens no connection until one is used."""
    engine = create_engine(settings.resolved_database_url)
    return Services(
        settings=settings,
        engine=engine,
        sessionmaker=create_sessionmaker(engine),
        throttle=LoginThrottle(settings.login_attempts_per_minute),
    )


def get_services(request: Request) -> Services:
    """The services the running application was started with."""
    return request.app.state.services


class Turn:
    """A request's turn at writing: taken at its first write (``take_turn``), and given up once
    its transaction has ended."""

    def __init__(self, lock: asyncio.Lock) -> None:
        self.lock = lock
        self.held = False

    async def take(self) -> None:
        """Wait for the turn, unless it is already this request's."""
        if not self.held:
            await self.lock.acquire()
            self.held = True

    def give_up(self) -> None:
        """Let the next request write, if this one had the turn."""
        if self.held:
            self.lock.release()
            self.held = False


#: Where a request's session keeps its ``Turn``.
TURN = "fusebox.turn"


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    """A session for one request, committed when the handler succeeds and rolled back if not;
    its turn at writing, if it took one, is given up after that."""
    turn = Turn(get_services(request).write_turn)
    try:
        async with session_scope(get_services(request).sessionmaker) as session:
            session.info[TURN] = turn
            yield session
    finally:
        turn.give_up()


async def take_turn(db: AsyncSession) -> None:
    """Wait for this request's turn at writing, before it takes the database's write lock.

    Writes then queue in the process, each starting when the one before has committed, rather
    than waiting on SQLite's lock, which gives up after a few seconds and fails the request.
    """
    await db.info[TURN].take()


ServicesDep = Annotated[Services, Depends(get_services)]
# Function scope commits before the response is sent, so a client that acts on a response (the
# session cookie from a login, the id of a new site) finds what it describes already stored.
DbDep = Annotated[AsyncSession, Depends(get_db, scope="function")]


async def get_session(request: Request, db: DbDep) -> Session:
    """The browser's live session; without one the request is refused with 401."""
    token = request.cookies.get(SESSION_COOKIE)
    session = await SESSIONS.find(db, token) if token else None
    if session is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, NOT_AUTHENTICATED)
    return session


SessionDep = Annotated[Session, Depends(get_session)]


async def require_session(request: Request) -> None:
    """Refuse a request without a live session with 401, looking it up in a transaction of its
    own that writes nothing."""
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        async with get_services(request).sessionmaker() as db:
            if await SESSIONS.find(db, token) is not None:
                return
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, NOT_AUTHENTICATED)


class SessionFirst(APIRoute):
    """A route that refuses a request without a live session before it reads the body.

    FastAPI reads and parses a body before it solves a route's dependencies, the session's
    among them, so without this anyone could make the server parse a body as large as the
    route takes. The session dependency still runs after it, in the request's transaction.
    """

    def get_route_handler(self) -> Callable[[Request], Awaitable[Response]]:
        """The route's handler, behind the session check."""
        handle = super().get_route_handler()

        async def handle_logged_in(request: Request) -> Response:
            await require_session(request)
            return await handle(request)

        return handle_logged_in


async def get_user(session: SessionDep) -> User:
    """The user logged in."""
    return session.user


UserDep = Annotated[User, Depends(get_user)]

#: A record's id in a path: from 1, and no larger than SQLite can bind.
PathId = Annotated[int, Path(ge=1, le=MAX_INT)]

#: The site's ``revision`` as the client read it, which every write to a site's panels, rows,
#: devices and nodes carries: a site changed since is refused with 409 ``site_changed``.
Revision = Annotated[
    int,
    Query(
        ge=0,
        le=MAX_INT,
        description="The site's revision as read; 409 site_changed when it has changed since.",
    ),
]


def client_address(request: Request) -> str:
    """The address the login throttle counts: the client uvicorn believes behind its proxies."""
    return request.client.host if request.client else "unknown"


def not_found() -> HTTPException:
    """The 404 for a record that is not there."""
    return HTTPException(status.HTTP_404_NOT_FOUND, "not_found")


async def get_or_404[T](db: AsyncSession, model: type[T], ident: int) -> T:
    """The row of ``model`` with primary key ``ident``, or a 404 ``not_found``."""
    row = await db.get(model, ident)
    if row is None:
        raise not_found()
    return row
