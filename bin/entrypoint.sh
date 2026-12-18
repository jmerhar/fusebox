#!/usr/bin/env sh
# The container's entrypoint: bring the database up to date, check it, then serve.
#
# Migrations run here rather than from the application so that a container which fails to
# migrate never starts serving, and says why. After them the schema must be exactly what this
# version's models describe (`alembic check`); a database changed by hand, or migrated by a
# version whose migrations differ, stops the container rather than meeting code that expects
# another schema.
#
# sh, not bash: the image has no bash. APP_DIR is where alembic.ini is, /app in the image.
set -eu

cd "${APP_DIR:-/app}"
echo "fusebox: applying database migrations"
python -m alembic upgrade head

echo "fusebox: checking the database's schema against this version's models"
if ! python -m alembic check; then
  echo "fusebox: the database's schema does not match this version's models" \
    "after the migrations; not starting" >&2
  exit 1
fi

echo "fusebox: starting"
exec python -m fusebox "$@"
