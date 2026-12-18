"""The initial schema: users with their sessions and passkeys, their notes, sticker templates
(with Avery L7168), and sites with their panels, rows, devices, supply nodes and history.

Revision ID: 0001
Revises:
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    sticker_template = op.create_table(
        "sticker_template",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("page_width_mm", sa.Float(), nullable=False),
        sa.Column("page_height_mm", sa.Float(), nullable=False),
        sa.Column("label_width_mm", sa.Float(), nullable=False),
        sa.Column("label_height_mm", sa.Float(), nullable=False),
        sa.Column("columns", sa.Integer(), nullable=False),
        sa.Column("rows", sa.Integer(), nullable=False),
        sa.Column("margin_left_mm", sa.Float(), nullable=False),
        sa.Column("margin_top_mm", sa.Float(), nullable=False),
        sa.Column("gap_x_mm", sa.Float(), nullable=False),
        sa.Column("gap_y_mm", sa.Float(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sticker_template")),
    )
    op.bulk_insert(
        sticker_template,
        [
            {
                "name": "Avery L7168",
                "page_width_mm": 210.0,
                "page_height_mm": 297.0,
                "label_width_mm": 199.6,
                "label_height_mm": 143.5,
                "columns": 1,
                "rows": 2,
                "margin_left_mm": 5.2,
                "margin_top_mm": 5.0,
                "gap_x_mm": 0.0,
                "gap_y_mm": 0.0,
            }
        ],
    )
    op.create_table(
        "user",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("login", sa.String(length=100), nullable=False),
        sa.Column("password_hash", sa.String(length=200), nullable=False),
        sa.Column("webauthn_handle", sa.LargeBinary(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user")),
        sa.UniqueConstraint("login", name=op.f("uq_user_login")),
        sa.UniqueConstraint("webauthn_handle", name=op.f("uq_user_webauthn_handle")),
    )
    op.create_table(
        "note",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"], ["user.id"], name=op.f("fk_note_user_id_user"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_note")),
    )
    with op.batch_alter_table("note", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_note_user_id"), ["user_id"], unique=False)

    op.create_table(
        "passkey",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("credential_id", sa.LargeBinary(length=1024), nullable=False),
        sa.Column("public_key", sa.LargeBinary(length=2048), nullable=False),
        sa.Column("sign_count", sa.Integer(), nullable=False),
        sa.Column("transports", sa.JSON(), nullable=False),
        sa.Column("label", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"], ["user.id"], name=op.f("fk_passkey_user_id_user"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_passkey")),
        sa.UniqueConstraint("credential_id", name=op.f("uq_passkey_credential_id")),
    )
    with op.batch_alter_table("passkey", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_passkey_user_id"), ["user_id"], unique=False)

    op.create_table(
        "session",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("user_agent", sa.String(length=300), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"], ["user.id"], name=op.f("fk_session_user_id_user"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_session")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_session_token_hash")),
    )
    with op.batch_alter_table("session", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_session_user_id"), ["user_id"], unique=False)

    op.create_table(
        "site",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("phase_names", sa.JSON(), nullable=False),
        sa.Column("show_details", sa.Boolean(), nullable=False),
        sa.Column("show_phase", sa.Boolean(), nullable=False),
        sa.Column("show_rating", sa.Boolean(), nullable=False),
        sa.Column("default_template_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["default_template_id"],
            ["sticker_template.id"],
            name=op.f("fk_site_default_template_id_sticker_template"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_site")),
    )
    with op.batch_alter_table("site", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_site_default_template_id"), ["default_template_id"], unique=False
        )

    op.create_table(
        "change",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("site_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("batch", sa.String(length=32), nullable=False),
        sa.Column("at", sa.DateTime(), nullable=False),
        sa.Column("entity", sa.String(length=20), nullable=False),
        sa.Column("entity_id", sa.Integer(), nullable=False),
        sa.Column("action", sa.String(length=10), nullable=False),
        sa.Column("before", sa.JSON(), nullable=True),
        sa.Column("after", sa.JSON(), nullable=True),
        sa.Column("undone", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["site_id"], ["site.id"], name=op.f("fk_change_site_id_site"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["user.id"], name=op.f("fk_change_user_id_user"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_change")),
    )
    with op.batch_alter_table("change", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_change_batch"), ["batch"], unique=False)
        batch_op.create_index(batch_op.f("ix_change_site_id"), ["site_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_change_user_id"), ["user_id"], unique=False)

    op.create_table(
        "node",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("site_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("details", sa.Text(), nullable=False),
        sa.Column("supply_device_id", sa.Integer(), nullable=True),
        sa.Column("supply_node_id", sa.Integer(), nullable=True),
        sa.Column("supply_phase_map", sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(
            ["site_id"], ["site.id"], name=op.f("fk_node_site_id_site"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["supply_device_id"],
            ["device.id"],
            name=op.f("fk_node_supply_device_id_device"),
            ondelete="SET NULL",
            use_alter=True,
        ),
        sa.ForeignKeyConstraint(
            ["supply_node_id"],
            ["node.id"],
            name=op.f("fk_node_supply_node_id_node"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_node")),
        sqlite_autoincrement=True,
    )
    with op.batch_alter_table("node", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_node_site_id"), ["site_id"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_node_supply_device_id"), ["supply_device_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_node_supply_node_id"), ["supply_node_id"], unique=False
        )

    op.create_table(
        "panel",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("site_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("module_width_mm", sa.Float(), nullable=False),
        sa.Column("numbering", sa.String(length=20), nullable=False),
        sa.ForeignKeyConstraint(
            ["site_id"], ["site.id"], name=op.f("fk_panel_site_id_site"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_panel")),
        sqlite_autoincrement=True,
    )
    with op.batch_alter_table("panel", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_panel_site_id"), ["site_id"], unique=False)

    op.create_table(
        "row",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("panel_id", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("modules", sa.Integer(), nullable=False),
        sa.Column("label_height_mm", sa.Float(), nullable=False),
        sa.Column("print", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["panel_id"], ["panel.id"], name=op.f("fk_row_panel_id_panel"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_row")),
        sqlite_autoincrement=True,
    )
    with op.batch_alter_table("row", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_row_panel_id"), ["panel_id"], unique=False)

    op.create_table(
        "device",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("site_id", sa.Integer(), nullable=False),
        sa.Column("row_id", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("span", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("poles", sa.Integer(), nullable=False),
        sa.Column("rating", sa.String(length=20), nullable=False),
        sa.Column("sensitivity_ma", sa.Integer(), nullable=True),
        sa.Column("rcd_type", sa.String(length=2), nullable=True),
        sa.Column("make_model", sa.String(length=100), nullable=False),
        sa.Column("label", sa.String(length=20), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("details", sa.Text(), nullable=False),
        sa.Column("phase", sa.String(length=20), nullable=True),
        sa.Column("colour", sa.String(length=7), nullable=True),
        sa.Column("spd_type", sa.String(length=3), nullable=True),
        sa.Column("spd_config", sa.String(length=3), nullable=True),
        sa.Column("spd_signalling", sa.Boolean(), nullable=False),
        sa.Column("supply_device_id", sa.Integer(), nullable=True),
        sa.Column("supply_node_id", sa.Integer(), nullable=True),
        sa.Column("supply_phase_map", sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(
            ["row_id"], ["row.id"], name=op.f("fk_device_row_id_row"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["site_id"], ["site.id"], name=op.f("fk_device_site_id_site"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["supply_device_id"],
            ["device.id"],
            name=op.f("fk_device_supply_device_id_device"),
            ondelete="SET NULL",
            use_alter=True,
        ),
        sa.ForeignKeyConstraint(
            ["supply_node_id"],
            ["node.id"],
            name=op.f("fk_device_supply_node_id_node"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_device")),
        sqlite_autoincrement=True,
    )
    with op.batch_alter_table("device", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_device_row_id"), ["row_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_device_site_id"), ["site_id"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_device_supply_device_id"), ["supply_device_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_device_supply_node_id"), ["supply_node_id"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("device", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_device_supply_node_id"))
        batch_op.drop_index(batch_op.f("ix_device_supply_device_id"))
        batch_op.drop_index(batch_op.f("ix_device_site_id"))
        batch_op.drop_index(batch_op.f("ix_device_row_id"))

    op.drop_table("device")
    with op.batch_alter_table("row", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_row_panel_id"))

    op.drop_table("row")
    with op.batch_alter_table("panel", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_panel_site_id"))

    op.drop_table("panel")
    with op.batch_alter_table("node", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_node_supply_node_id"))
        batch_op.drop_index(batch_op.f("ix_node_supply_device_id"))
        batch_op.drop_index(batch_op.f("ix_node_site_id"))

    op.drop_table("node")
    with op.batch_alter_table("change", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_change_user_id"))
        batch_op.drop_index(batch_op.f("ix_change_site_id"))
        batch_op.drop_index(batch_op.f("ix_change_batch"))

    op.drop_table("change")
    with op.batch_alter_table("site", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_site_default_template_id"))

    op.drop_table("site")
    with op.batch_alter_table("session", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_session_user_id"))

    op.drop_table("session")
    with op.batch_alter_table("passkey", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_passkey_user_id"))

    op.drop_table("passkey")
    with op.batch_alter_table("note", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_note_user_id"))

    op.drop_table("note")
    op.drop_table("user")
    op.drop_table("sticker_template")
