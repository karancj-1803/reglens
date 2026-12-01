"""Add supabase_uid column to users table.

Revision ID: 0002_user_supabase_uid
Revises: 0001_initial
Create Date: 2026-11-30
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_user_supabase_uid"
down_revision: Union[str, Sequence[str], None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("supabase_uid", sa.String(length=36), nullable=True))
    op.create_unique_constraint("uq_users_supabase_uid", "users", ["supabase_uid"])


def downgrade() -> None:
    op.drop_constraint("uq_users_supabase_uid", "users", type_="unique")
    op.drop_column("users", "supabase_uid")
