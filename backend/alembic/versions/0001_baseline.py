"""Baseline schema for Vidhaan AI.

Creates every table the application uses, matching the SQLAlchemy models in
``app/db.py``.  Fresh deployments run this automatically via
``alembic upgrade head``; existing deployments should run
``alembic stamp 0001`` once (their tables already exist) and then upgrade.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-01-01 00:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects import postgresql

revision: str = "0001_baseline"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _enable_pgvector() -> None:
    """Best effort ``CREATE EXTENSION vector`` (required by the Vector columns)."""
    try:
        op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    except Exception as exc:  # pragma: no cover - depends on provider privileges
        print(f"Warning: could not enable the pgvector extension: {exc}")


def upgrade() -> None:
    _enable_pgvector()

    op.create_table(
        "parent_documents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("act_title", sa.String(), nullable=False),
        sa.Column("section_title", sa.String(), nullable=True),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("metadata", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "child_documents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "parent_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("parent_documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("embedding", Vector(768), nullable=True),
        sa.Column("fts_tokens", postgresql.TSVECTOR, nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index(
        "ix_child_documents_fts_idx", "child_documents", ["fts_tokens"], postgresql_using="gin"
    )
    op.create_index(
        "ix_child_documents_embedding_cosine_idx",
        "child_documents",
        ["embedding"],
        postgresql_using="hnsw",
        postgresql_with={"vector_cosine_ops": sa.text("true")},
    )

    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("email", sa.String(), nullable=False),
        sa.Column("password_hash", sa.String(), nullable=True),
        sa.Column("is_admin", sa.Boolean(), nullable=False, server_default=sa.text("FALSE")),
        sa.Column("role", sa.String(), nullable=False, server_default=sa.text("'user'")),
        sa.Column("google_id", sa.String(), nullable=True),
        sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.text("FALSE")),
        sa.Column("rate_limit_rpm", sa.Integer(), nullable=False, server_default=sa.text("20")),
        sa.Column("rate_limit_rph", sa.Integer(), nullable=False, server_default=sa.text("200")),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)
    op.create_index("ix_users_google_id", "users", ["google_id"], unique=True)

    op.create_table(
        "chat_threads",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("is_pinned", sa.Boolean(), nullable=False, server_default=sa.text("FALSE")),
    )

    op.create_table(
        "chat_messages",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "thread_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("chat_threads.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("role", sa.String(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("sources", postgresql.JSONB(), nullable=True),
        sa.Column("model", sa.String(), nullable=True),
        sa.Column("search_meta", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "notebook_citations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("act_title", sa.String(), nullable=False),
        sa.Column("section_title", sa.String(), nullable=True),
        sa.Column("pdf_name", sa.String(), nullable=True),
        sa.Column("snippet", sa.Text(), nullable=False),
        sa.Column("custom_notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "custom_knowledge_bases",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("status", sa.String(), nullable=False, server_default=sa.text("'processing'")),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "custom_documents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "kb_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("custom_knowledge_bases.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("filename", sa.String(), nullable=False),
        sa.Column("file_size", sa.Integer(), nullable=False),
        # Stores a storage URI (local://... or s3://...), not a local path.
        sa.Column("file_path", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False, server_default=sa.text("'uploaded'")),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "custom_document_chunks",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "document_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("custom_documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("embedding", Vector(768), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    # Keep the full text search vector in sync with the chunk content.
    op.execute(
        """
        CREATE OR REPLACE FUNCTION child_fts_trigger() RETURNS trigger AS $$
        BEGIN
            NEW.fts_tokens := to_tsvector('english', NEW.content);
            RETURN NEW;
        END;
        $$ LANGUAGE 'plpgsql';
        """
    )
    op.execute("DROP TRIGGER IF EXISTS tsvectorupdate ON child_documents;")
    op.execute(
        """
        CREATE TRIGGER tsvectorupdate BEFORE INSERT OR UPDATE
        ON child_documents FOR EACH ROW EXECUTE FUNCTION child_fts_trigger();
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS tsvectorupdate ON child_documents;")
    op.execute("DROP FUNCTION IF EXISTS child_fts_trigger();")
    op.drop_table("custom_document_chunks")
    op.drop_table("custom_documents")
    op.drop_table("custom_knowledge_bases")
    op.drop_table("notebook_citations")
    op.drop_table("chat_messages")
    op.drop_table("chat_threads")
    op.drop_index("ix_users_google_id", table_name="users")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
    op.drop_index("ix_child_documents_embedding_cosine_idx", table_name="child_documents")
    op.drop_index("ix_child_documents_fts_idx", table_name="child_documents")
    op.drop_table("child_documents")
    op.drop_table("parent_documents")
