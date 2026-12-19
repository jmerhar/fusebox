"""Cupboards as records, with their warning stickers.

A site's cupboards become rows of their own, each panel naming its cupboard by id and taking a
place among that cupboard's panels. The panels that shared a cupboard name become one cupboard of
that name; a panel in none becomes a cupboard of its own, named after it. The cupboards keep the
order of their first panels. The site's isolation instructions give way to each cupboard's own
warning stickers, which start empty.

Revision ID: 0004
Revises: 0003
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "cupboard",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("site_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["site_id"], ["site.id"], name=op.f("fk_cupboard_site_id_site"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cupboard")),
        sqlite_autoincrement=True,
    )
    with op.batch_alter_table("cupboard", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_cupboard_site_id"), ["site_id"], unique=False)

    op.create_table(
        "warning_sticker",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("cupboard_id", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=100), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("print", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["cupboard_id"],
            ["cupboard.id"],
            name=op.f("fk_warning_sticker_cupboard_id_cupboard"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_warning_sticker")),
        sqlite_autoincrement=True,
    )
    with op.batch_alter_table("warning_sticker", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_warning_sticker_cupboard_id"), ["cupboard_id"], unique=False
        )

    with op.batch_alter_table("panel", schema=None) as batch_op:
        batch_op.add_column(sa.Column("cupboard_id", sa.Integer(), nullable=True))

    connection = op.get_bind()
    panels = connection.execute(
        sa.text("SELECT id, site_id, name, cupboard FROM panel ORDER BY site_id, position, id")
    ).all()
    cupboards: dict[tuple[int, str | int], int] = {}
    counts: dict[int, int] = {}
    places: dict[int, int] = {}
    for panel_id, site_id, name, cupboard in panels:
        key = (site_id, cupboard or panel_id)
        if key not in cupboards:
            position = counts.get(site_id, 0)
            counts[site_id] = position + 1
            cupboards[key] = connection.execute(
                sa.text(
                    "INSERT INTO cupboard (site_id, name, position) VALUES (:site, :name, :pos)"
                ),
                {"site": site_id, "name": cupboard or name, "pos": position},
            ).lastrowid
        cupboard_id = cupboards[key]
        places[cupboard_id] = places.get(cupboard_id, -1) + 1
        connection.execute(
            sa.text("UPDATE panel SET cupboard_id = :cupboard, position = :pos WHERE id = :id"),
            {"cupboard": cupboard_id, "pos": places[cupboard_id], "id": panel_id},
        )

    with op.batch_alter_table(
        "panel", schema=None, table_kwargs={"sqlite_autoincrement": True}
    ) as batch_op:
        batch_op.alter_column("cupboard_id", existing_type=sa.Integer(), nullable=False)
        batch_op.create_foreign_key(
            batch_op.f("fk_panel_cupboard_id_cupboard"),
            "cupboard",
            ["cupboard_id"],
            ["id"],
            ondelete="CASCADE",
        )
        batch_op.create_index(batch_op.f("ix_panel_cupboard_id"), ["cupboard_id"], unique=False)
        batch_op.drop_column("cupboard")

    with op.batch_alter_table("site", schema=None) as batch_op:
        batch_op.drop_column("isolation_instructions")


def downgrade() -> None:
    with op.batch_alter_table("site", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("isolation_instructions", sa.Text(), server_default="", nullable=False)
        )
    with op.batch_alter_table(
        "panel", schema=None, table_kwargs={"sqlite_autoincrement": True}
    ) as batch_op:
        batch_op.add_column(
            sa.Column("cupboard", sa.String(length=100), server_default="", nullable=False)
        )
    op.execute(
        "UPDATE panel SET cupboard = (SELECT name FROM cupboard WHERE cupboard.id = "
        "panel.cupboard_id)"
    )
    with op.batch_alter_table(
        "panel", schema=None, table_kwargs={"sqlite_autoincrement": True}
    ) as batch_op:
        batch_op.drop_index(batch_op.f("ix_panel_cupboard_id"))
        batch_op.drop_constraint(batch_op.f("fk_panel_cupboard_id_cupboard"), type_="foreignkey")
        batch_op.drop_column("cupboard_id")
    with op.batch_alter_table("warning_sticker", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_warning_sticker_cupboard_id"))
    op.drop_table("warning_sticker")
    with op.batch_alter_table("cupboard", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_cupboard_site_id"))
    op.drop_table("cupboard")
