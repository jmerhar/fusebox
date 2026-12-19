"""The migrations, through the application's own Alembic environment."""

from pathlib import Path

import sqlalchemy as sa
from conftest import L7168
from jigkit.testing.migrations import MigrationProject

from fusebox.models import Base

DATABASE = "fusebox.db"
PROJECT = MigrationProject(Path(__file__).parents[1], database_filename=DATABASE)


def test_the_migrations_build_the_models_schema(data_dir: Path) -> None:
    PROJECT.assert_models_match(Base.metadata, data_dir)


def test_there_is_one_head() -> None:
    PROJECT.assert_single_head()


def test_rebuilding_a_table_keeps_the_rows_pointing_at_it(data_dir: Path, tmp_path: Path) -> None:
    # The seeded template holds id 1, so the synthetic one takes 2.
    PROJECT.assert_parent_rebuilds_keep_children(
        Base.metadata, data_dir, tmp_path, overrides={"sticker_template": {"id": 2}}
    )


def test_the_migrations_seed_the_avery_l7168_template(data_dir: Path) -> None:
    PROJECT.alembic(data_dir, "upgrade", "head")
    engine = sa.create_engine(PROJECT.sync_url(data_dir))
    try:
        with engine.connect() as connection:
            rows = connection.execute(sa.text("SELECT * FROM sticker_template")).mappings().all()
    finally:
        engine.dispose()

    assert [dict(row) for row in rows] == [{"id": 1, **L7168}]


def test_cupboard_names_become_cupboards_in_the_order_of_their_first_panels(
    data_dir: Path,
) -> None:
    PROJECT.alembic(data_dir, "upgrade", "0003")
    engine = sa.create_engine(PROJECT.sync_url(data_dir))
    try:
        with engine.begin() as connection:
            connection.execute(
                sa.text(
                    "INSERT INTO site (id, name, phase_names, show_details, show_phase,"
                    " show_rating, isolation_instructions, nudge_x_mm, nudge_y_mm, revision,"
                    ' created_at, updated_at) VALUES (1, \'Cottage\', \'["L1", "L2", "L3"]\','
                    " 1, 1, 1, 'Isolate it', 0, 0, 0, '2026-01-01', '2026-01-01')"
                )
            )
            for ident, name, position, cupboard in (
                (1, "Left", 0, "Meter cupboard"),
                (2, "Shed", 1, ""),
                (3, "Right", 2, "Meter cupboard"),
            ):
                connection.execute(
                    sa.text(
                        "INSERT INTO panel (id, site_id, name, position, module_width_mm,"
                        " numbering, cupboard) VALUES (:id, 1, :name, :position, 17.5,"
                        " 'sequential', :cupboard)"
                    ),
                    {"id": ident, "name": name, "position": position, "cupboard": cupboard},
                )
        PROJECT.alembic(data_dir, "upgrade", "head")
        with engine.connect() as connection:
            cupboards = connection.execute(
                sa.text("SELECT id, name, position FROM cupboard ORDER BY position")
            ).all()
            panels = connection.execute(
                sa.text("SELECT id, cupboard_id, position FROM panel ORDER BY id")
            ).all()
            columns = {
                row[1] for row in connection.execute(sa.text("PRAGMA table_info(site)")).all()
            }
    finally:
        engine.dispose()

    meter, shed = cupboards
    assert (meter.name, meter.position) == ("Meter cupboard", 0)
    assert (shed.name, shed.position) == ("Shed", 1)
    assert [tuple(row) for row in panels] == [(1, meter.id, 0), (2, shed.id, 0), (3, meter.id, 1)]
    assert "isolation_instructions" not in columns
