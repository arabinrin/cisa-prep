"""Database layer — SQLAlchemy Core, works with Postgres (prod) or SQLite (dev)."""
import os

from sqlalchemy import (
    Column,
    Float,
    ForeignKey,
    Integer,
    MetaData,
    PrimaryKeyConstraint,
    Table,
    Text,
    create_engine,
)


def _normalize(url: str) -> str:
    # Render/Neon hand out "postgres://" — SQLAlchemy wants "postgresql+psycopg://"
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://") and "+psycopg" not in url:
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = _normalize(os.environ.get("DATABASE_URL", "sqlite:///./cisa_prep.db"))

connect_args: dict = {}
if DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

engine = create_engine(
    DATABASE_URL,
    future=True,
    pool_pre_ping=True,
    connect_args=connect_args,
)
IS_POSTGRES = engine.dialect.name == "postgresql"

metadata = MetaData()

users = Table(
    "users",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("username", Text, unique=True, nullable=False),
    Column("password_hash", Text, nullable=False),
    Column("salt", Text, nullable=False),
    Column("created_at", Integer, nullable=False),
)

sessions = Table(
    "sessions",
    metadata,
    Column("token", Text, primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("created_at", Integer, nullable=False),
)

study_progress = Table(
    "study_progress",
    metadata,
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("pool_key", Text, nullable=False),
    Column("last_index", Integer, nullable=False, server_default="0"),
    Column("answers", Text, nullable=False, server_default="{}"),
    Column("revealed", Text, nullable=False, server_default="{}"),
    Column("flagged", Text, nullable=False, server_default="{}"),
    Column("updated_at", Integer, nullable=False),
    PrimaryKeyConstraint("user_id", "pool_key"),
)

mock_history = Table(
    "mock_history",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("score_pct", Float, nullable=False),
    Column("correct", Integer, nullable=False),
    Column("total", Integer, nullable=False),
    Column("time_spent", Integer),
    Column("taken_at", Integer, nullable=False),
)


def init_db():
    metadata.create_all(engine)
