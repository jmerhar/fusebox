"""The logged-in user's own account: their name and their password."""

from fastapi import APIRouter, HTTPException, status
from jigkit.auth import PasswordTooShort

from ...auth import SESSIONS, new_password_hash, password_matches
from .. import cookies
from ..deps import DbDep, ServicesDep, SessionDep, SessionFirst
from ..schemas import Me, MeUpdate, PasswordChange

router = APIRouter(prefix="/account", tags=["account"], route_class=SessionFirst)


@router.put("")
async def update_account(body: MeUpdate, session: SessionDep) -> Me:
    """Change the user's name."""
    user = session.user
    user.name = body.name.strip()
    return cookies.describe(user)


@router.put("/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    body: PasswordChange, session: SessionDep, db: DbDep, services: ServicesDep
) -> None:
    """Change the password, given the current one, and log out every other browser."""
    user = session.user
    limiter = services.password_checks
    if not await password_matches(limiter, user.password_hash, body.current):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "wrong_password")
    try:
        user.password_hash = await new_password_hash(limiter, body.new)
    except PasswordTooShort:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "password_too_short") from None
    await SESSIONS.end_all(db, user.id, keep=session.id)
