import datetime
import os
import uuid
from sqlalchemy import create_engine, Column, String, Text, ForeignKey, DateTime, Boolean, Integer, Index, text as sa_text
from sqlalchemy.dialects.postgresql import UUID, JSONB, TSVECTOR
from sqlalchemy.orm import declarative_base, sessionmaker, relationship
from pgvector.sqlalchemy import Vector
from app.config import settings

Base = declarative_base()

class ParentDocument(Base):
    __tablename__ = 'parent_documents'
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    act_title = Column(String, nullable=False)
    section_title = Column(String, nullable=True)
    content = Column(Text, nullable=False)
    metadata_fields = Column("metadata", JSONB, default=dict)  # Avoid conflict with SQLAlchemy's metadata
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    
    children = relationship("ChildDocument", back_populates="parent", cascade="all, delete-orphan")

class ChildDocument(Base):
    __tablename__ = 'child_documents'

    # Declared explicitly so the SQLAlchemy metadata and the Alembic
    # migrations describe exactly the same indexes.
    __table_args__ = (
        Index(
            "ix_child_documents_fts_idx",
            "fts_tokens",
            postgresql_using="gin",
        ),
        Index(
            "ix_child_documents_embedding_cosine_idx",
            "embedding",
            postgresql_using="hnsw",
            postgresql_with={"vector_cosine_ops": sa_text("true")},
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    parent_id = Column(UUID(as_uuid=True), ForeignKey('parent_documents.id', ondelete='CASCADE'), nullable=False)
    content = Column(Text, nullable=False)
    embedding = Column(Vector(768), nullable=True) # 768 dimensions for Google text-embedding-004
    fts_tokens = Column(TSVECTOR, nullable=True)  # Full-text search tokens
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    
    parent = relationship("ParentDocument", back_populates="children")

class User(Base):
    __tablename__ = 'users'

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String, unique=True, nullable=False, index=True)
    password_hash = Column(String, nullable=True)
    is_admin = Column(Boolean, default=False, server_default=sa_text("FALSE"), nullable=False)
    role = Column(String, default="user", server_default=sa_text("'user'"), nullable=False)  # "user" | "admin"
    google_id = Column(String, nullable=True, unique=True, index=True)
    email_verified = Column(Boolean, default=False, server_default=sa_text("FALSE"), nullable=False)
    rate_limit_rpm = Column(Integer, default=20, server_default=sa_text("20"), nullable=False)   # requests per minute
    rate_limit_rph = Column(Integer, default=200, server_default=sa_text("200"), nullable=False)  # requests per hour
    # Bumping this invalidates every access/refresh token issued so far.
    token_version = Column(Integer, default=0, server_default=sa_text("0"), nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    
    threads = relationship("ChatThread", back_populates="user", cascade="all, delete-orphan")
    citations = relationship("NotebookCitation", back_populates="user", cascade="all, delete-orphan")
    custom_kbs = relationship("CustomKnowledgeBase", back_populates="user", cascade="all, delete-orphan")
    refresh_sessions = relationship("RefreshSession", back_populates="user", cascade="all, delete-orphan")


class RefreshSession(Base):
    """Server side record of an issued refresh token.

    The raw token is never stored - only its SHA-256 hash - so a database
    leak cannot be replayed as a valid session.
    """

    __tablename__ = 'refresh_sessions'

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    token_hash = Column(String, nullable=False, unique=True, index=True)
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime, nullable=True)
    user_agent = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    user = relationship("User", back_populates="refresh_sessions")


class OAuthCode(Base):
    """Short lived, single use code used to hand an OAuth login to the browser.

    The access token itself never travels in a URL: the callback stores a
    one-time code here and the frontend exchanges it over a POST request.
    """

    __tablename__ = 'oauth_codes'

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code_hash = Column(String, nullable=False, unique=True, index=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

class ChatThread(Base):
    __tablename__ = 'chat_threads'
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    title = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    is_pinned = Column(Boolean, default=False, server_default=sa_text("FALSE"), nullable=False)
    
    user = relationship("User", back_populates="threads")
    messages = relationship("ChatMessage", back_populates="thread", cascade="all, delete-orphan")

class ChatMessage(Base):
    __tablename__ = 'chat_messages'
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    thread_id = Column(UUID(as_uuid=True), ForeignKey('chat_threads.id', ondelete='CASCADE'), nullable=False)
    role = Column(String, nullable=False)  # 'user' or 'assistant'
    content = Column(Text, nullable=False)
    sources = Column(JSONB, default=list, nullable=True)
    model = Column(String, nullable=True)
    search_meta = Column(JSONB, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    
    thread = relationship("ChatThread", back_populates="messages")

class NotebookCitation(Base):
    __tablename__ = 'notebook_citations'
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    act_title = Column(String, nullable=False)
    section_title = Column(String, nullable=True)
    pdf_name = Column(String, nullable=True)
    snippet = Column(Text, nullable=False)
    custom_notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    
    user = relationship("User", back_populates="citations")

class CustomKnowledgeBase(Base):
    __tablename__ = 'custom_knowledge_bases'
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    name = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    status = Column(String, default="processing", server_default=sa_text("'processing'"), nullable=False)  # 'processing', 'ready', 'failed'
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    
    user = relationship("User", back_populates="custom_kbs")
    documents = relationship("CustomDocument", back_populates="kb", cascade="all, delete-orphan")

class CustomDocument(Base):
    __tablename__ = 'custom_documents'
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kb_id = Column(UUID(as_uuid=True), ForeignKey('custom_knowledge_bases.id', ondelete='CASCADE'), nullable=False)
    filename = Column(String, nullable=False)
    file_size = Column(Integer, nullable=False)
    file_path = Column(String, nullable=False)
    status = Column(String, default="uploaded", server_default=sa_text("'uploaded'"), nullable=False)  # 'uploaded', 'processing', 'completed', 'failed'
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    
    kb = relationship("CustomKnowledgeBase", back_populates="documents")
    chunks = relationship("CustomDocumentChunk", back_populates="document", cascade="all, delete-orphan")

class CustomDocumentChunk(Base):
    __tablename__ = 'custom_document_chunks'
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id = Column(UUID(as_uuid=True), ForeignKey('custom_documents.id', ondelete='CASCADE'), nullable=False)
    content = Column(Text, nullable=False)
    embedding = Column(Vector(768), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    
    document = relationship("CustomDocument", back_populates="chunks")

# Create Database Engine
engine = create_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def _run_alembic_upgrade() -> bool:
    """Apply Alembic migrations. Returns True when migrations ran cleanly."""
    try:
        from alembic import command
        from alembic.config import Config
    except ImportError:
        return False

    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ini_path = os.path.join(backend_dir, "alembic.ini")
    if not os.path.isfile(ini_path):
        return False

    alembic_cfg = Config(ini_path)
    alembic_cfg.set_main_option("sqlalchemy.url", settings.DATABASE_URL)
    alembic_cfg.set_main_option("script_location", os.path.join(backend_dir, "alembic"))
    # Make sure `app.*` is importable from the migration environment no
    # matter which directory the process was started from.
    alembic_cfg.set_main_option("prepend_sys_path", backend_dir)
    command.upgrade(alembic_cfg, "head")
    return True


def init_db():
    """Bring the database schema up to date.

    Schema changes are owned by Alembic (``backend/alembic/versions``).  The
    old ``ALTER TABLE ... ADD COLUMN IF NOT EXISTS`` hacks lived in this
    function and have been removed.
    """
    if settings.RUN_MIGRATIONS_ON_STARTUP:
        try:
            if _run_alembic_upgrade():
                print("Database migrations applied (alembic upgrade head).")
                return
        except Exception as exc:
            print(f"Error applying Alembic migrations: {exc}")
            raise

    # Fallback for environments without Alembic (e.g. a stripped local setup).
    Base.metadata.create_all(bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

