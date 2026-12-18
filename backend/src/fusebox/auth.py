"""Passwords and sessions, on jigkit.auth.

jigkit hashes passwords (Argon2id, at least ten characters) and keeps sessions as hashed tokens
with a sliding expiry. Sessions here belong to users, and passwords are hashed and checked off
the event loop, a few at a time. The login throttle, jigkit's ``LoginThrottle``, is one of the
process's ``Services`` (``api/deps.py``).
"""

from datetime import timedelta

from anyio import CapacityLimiter, to_thread
from jigkit.auth import burn_password_check, hash_password, verify_password
from jigkit.auth.sessions import SessionStore

from .models import Session

#: How long a login lasts without being used; each use extends it.
SESSION_LIFETIME = timedelta(days=90)
#: The cookie a browser's session token travels in.
SESSION_COOKIE = "fusebox_session"
#: The value of the X-Requested-With header every write must carry (jigkit's write guard). A
#: browser will not send a custom header across origins without a CORS preflight, which this app
#: never grants, so a page elsewhere cannot forge it.
WRITE_HEADER_VALUE = "fusebox"
#: The cookie a passkey ceremony's key travels in, sent only to the routes that finish one.
CEREMONY_COOKIE = "fusebox_webauthn"
CEREMONY_PATH = "/api/auth"

#: Opens, finds and ends users' sessions.
SESSIONS = SessionStore(Session, owner="user_id", lifetime=SESSION_LIFETIME)

#: How many password hashes are worked out at once. Each takes 64 MiB at Argon2's defaults, so
#: a burst of logins waits its turn rather than growing the server.
PASSWORD_CHECKS = 2


def password_limiter() -> CapacityLimiter:
    """What holds the password checks to ``PASSWORD_CHECKS`` at once."""
    return CapacityLimiter(PASSWORD_CHECKS)


async def password_matches(
    limiter: CapacityLimiter, password_hash: str | None, password: str
) -> bool:
    """Whether ``password`` matches ``password_hash``, worked out off the event loop, which
    keeps answering meanwhile. No hash, for a login naming nobody, takes as long and never
    matches, so the time taken does not tell which logins exist."""
    if password_hash is None:
        await to_thread.run_sync(burn_password_check, password, limiter=limiter)
        return False
    return await to_thread.run_sync(verify_password, password_hash, password, limiter=limiter)


async def new_password_hash(limiter: CapacityLimiter, password: str) -> str:
    """The hash of a new password, worked out off the event loop; ``PasswordTooShort`` for one
    too short."""
    return await to_thread.run_sync(hash_password, password, limiter=limiter)
