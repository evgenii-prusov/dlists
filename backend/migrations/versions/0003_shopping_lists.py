"""Named lists: shopping_lists, and every list item on one of them (R17, R19)

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-02 17:20:00

Each existing household gets one list, named in its first member's interface
language, and all its items move onto it.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0003'
down_revision: Union[str, Sequence[str], None] = '0002'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

FIRST_LIST_NAME = {"en": "Groceries", "de": "Lebensmittel", "ru": "Продукты"}


def upgrade() -> None:
    op.create_table('shopping_lists',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('household_id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.Column('position', sa.Integer(), server_default='0', nullable=False),
    sa.Column('store_id', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['household_id'], ['households.id'], ),
    sa.ForeignKeyConstraint(['store_id'], ['stores.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('shopping_lists', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_shopping_lists_household_id'), ['household_id'], unique=False)

    conn = op.get_bind()
    households = conn.execute(sa.text("SELECT id FROM households ORDER BY id")).scalars().all()
    for household_id in households:
        language = conn.execute(
            sa.text("SELECT ui_language FROM users WHERE household_id = :h ORDER BY id LIMIT 1"),
            {"h": household_id},
        ).scalar()
        conn.execute(
            sa.text(
                "INSERT INTO shopping_lists (household_id, name, position, created_at) "
                "VALUES (:h, :name, 0, CURRENT_TIMESTAMP)"
            ),
            {"h": household_id, "name": FIRST_LIST_NAME.get(language or "en", "Groceries")},
        )

    with op.batch_alter_table('list_items', schema=None) as batch_op:
        batch_op.add_column(sa.Column('list_id', sa.Integer(), nullable=True))
    conn.execute(
        sa.text(
            "UPDATE list_items SET list_id = (SELECT id FROM shopping_lists "
            "WHERE shopping_lists.household_id = list_items.household_id)"
        )
    )
    with op.batch_alter_table('list_items', schema=None) as batch_op:
        batch_op.alter_column('list_id', existing_type=sa.Integer(), nullable=False)
        batch_op.create_foreign_key('fk_list_items_list_id', 'shopping_lists', ['list_id'], ['id'])
        batch_op.create_index(batch_op.f('ix_list_items_list_id'), ['list_id'], unique=False)
        batch_op.drop_index('uq_list_items_one_open_per_product', sqlite_where=sa.text("status = 'open'"))
        batch_op.create_index('uq_list_items_one_open_per_product', ['list_id', 'product_id'], unique=True, sqlite_where=sa.text("status = 'open'"))


def downgrade() -> None:
    with op.batch_alter_table('list_items', schema=None) as batch_op:
        batch_op.drop_index('uq_list_items_one_open_per_product', sqlite_where=sa.text("status = 'open'"))
        batch_op.create_index('uq_list_items_one_open_per_product', ['household_id', 'product_id'], unique=True, sqlite_where=sa.text("status = 'open'"))
        batch_op.drop_index(batch_op.f('ix_list_items_list_id'))
        batch_op.drop_constraint('fk_list_items_list_id', type_='foreignkey')
        batch_op.drop_column('list_id')
    with op.batch_alter_table('shopping_lists', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_shopping_lists_household_id'))
    op.drop_table('shopping_lists')
