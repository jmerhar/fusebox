"""Alembic environment: jigkit's, pointed at this application's database and models.

jigkit runs the migrations with SQLite's foreign keys off while a table is rebuilt, so rebuilding
a table keeps the rows pointing at it (``user``'s sessions and passkeys, a ``site``'s panels and
devices), and checks them afterwards.
"""

from jigkit.migrations import run_migrations

from fusebox.config import get_settings
from fusebox.models import Base

run_migrations(get_settings().resolved_database_url, Base.metadata)
