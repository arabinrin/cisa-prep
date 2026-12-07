"""Database layer — SQLAlchemy Core, works with Postgres (prod) or SQLite (dev).

We use SQLAlchemy *Core* (Table/Column objects) rather than the ORM (Python
classes mapped to tables). Core is lower-level: you write SQL-shaped expressions
like `insert(users).values(...)` and `select(users.c.id)`. It's a bit more code
than the ORM but easier to reason about — what you write is close to the SQL
that runs.
"""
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
    """Fix the database URL so SQLAlchemy accepts it.

    Hosting providers like Render and Neon give you a URL starting with
    "postgres://", but SQLAlchemy 2.x expects "postgresql+psycopg://" (the
    `+psycopg` part names the driver). We rewrite the prefix here so the
    rest of the code doesn't have to care where the URL came from.

    The leading underscore in the name is a Python convention: it signals
    "this is internal to the module — don't import it from elsewhere."
    """
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://") and "+psycopg" not in url:
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


# Read the DB connection string from env vars. If none is set (typical in
# local dev), fall back to a SQLite file alongside the running process.
# SQLite needs no server — the whole DB lives in cisa_prep.db.
DATABASE_URL = _normalize(os.environ.get("DATABASE_URL", "sqlite:///./cisa_prep.db"))

# Per-driver connection options. SQLite's default is to reject connections
# reused across threads; FastAPI runs request handlers in a thread pool, so
# we must disable that check or we'd get "SQLite objects created in a thread
# can only be used in that same thread" errors.
connect_args: dict = {}
if DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

# The engine is the long-lived object that manages a *pool* of DB connections.
# Create it once at startup and reuse it for every query.
#   - future=True: use SQLAlchemy 2.x style APIs (the modern default).
#   - pool_pre_ping=True: before handing out a pooled connection, send a tiny
#     ping to check it's still alive. Guards against stale connections after
#     a DB restart or network blip — important on hosted DBs like Neon.
engine = create_engine(
    DATABASE_URL,
    future=True,
    pool_pre_ping=True,
    connect_args=connect_args,
)

# A flag other modules can check to pick dialect-specific SQL. For example,
# Postgres and SQLite have slightly different ways to express "insert or update"
# (upsert), so main.py uses this to pick the right one.
IS_POSTGRES = engine.dialect.name == "postgresql"

# MetaData is SQLAlchemy's registry of tables. Every Table() below attaches
# itself to this object, so `metadata.create_all(engine)` can create them all
# at once at startup.
metadata = MetaData()

# ---------- Tables ----------
# Each Table() call describes a SQL table. SQLAlchemy uses this description to:
#   1. Create the table in the database (via `init_db()` below)
#   2. Build type-safe queries elsewhere in the codebase

# users: one row per registered account.
users = Table(
    "users",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("username", Text, unique=True, nullable=False),
    # We never store the raw password. `password_hash` is PBKDF2-derived
    # (see main.py `hash_password`). `salt` is the per-user random value
    # that makes the hash unique even if two users pick the same password.
    Column("password_hash", Text, nullable=False),
    Column("salt", Text, nullable=False),
    # Unix epoch seconds (int). Simpler than datetime for cross-DB use.
    Column("created_at", Integer, nullable=False),
)

# sessions: one row per active login token. Deleting a row = logging out.
# A single user can have many simultaneous sessions (phone + laptop + ...).
sessions = Table(
    "sessions",
    metadata,
    Column("token", Text, primary_key=True),
    # ForeignKey ties this column to users.id. `ondelete="CASCADE"` means
    # if the parent user row is deleted, all their sessions go with it —
    # the DB enforces this automatically.
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("created_at", Integer, nullable=False),
)

# study_progress: one row per (user, pool) pair. `pool_key` is now
# "material/pool" (e.g. "dom/Exam Pool A") so each user has separate
# progress per study material.
study_progress = Table(
    "study_progress",
    metadata,
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("pool_key", Text, nullable=False),
    # Which question the user was on last — used for "resume where you left off".
    Column("last_index", Integer, nullable=False, server_default="0"),
    # The next three columns store JSON-encoded dicts as plain Text. We do this
    # (instead of using the DB's native JSON type) so the schema is identical on
    # SQLite and Postgres. Encoding/decoding happens in main.py with json.dumps/loads.
    #   answers:  {qid: "A" | "B" | "C" | "D"}  — which option the user chose
    #   revealed: {qid: true}                   — questions whose answer they peeked at
    #   flagged:  {qid: true}                   — bookmarked for later review
    Column("answers", Text, nullable=False, server_default="{}"),
    Column("revealed", Text, nullable=False, server_default="{}"),
    Column("flagged", Text, nullable=False, server_default="{}"),
    Column("updated_at", Integer, nullable=False),
    # A composite primary key: the combination (user_id, pool_key) must be unique.
    # This lets us "upsert" cleanly: insert a row, or update it if that pair exists.
    PrimaryKeyConstraint("user_id", "pool_key"),
)

# mock_history: one row per completed mock exam attempt. Pure append-only log
# used to show the user their past scores.
mock_history = Table(
    "mock_history",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("score_pct", Float, nullable=False),
    Column("correct", Integer, nullable=False),
    Column("total", Integer, nullable=False),
    # Nullable (no `nullable=False`): the timer might not be reported.
    Column("time_spent", Integer),
    Column("taken_at", Integer, nullable=False),
)


# mastered: one row per (user, question) that the user answered CORRECTLY.
# Used to filter out already-mastered questions from mock samples and from
# the default Study view. See main.py helpers.
mastered = Table(
    "mastered",
    metadata,
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    # qid is the GLOBAL question id (across materials) — matches QUESTIONS[i]["id"]
    # as loaded in main.py.
    Column("qid", Integer, nullable=False),
    Column("mastered_at", Integer, nullable=False),
    # Composite PK — a user can only "master" the same question once.
    # ON CONFLICT DO NOTHING on insert makes recording idempotent.
    PrimaryKeyConstraint("user_id", "qid"),
)


def init_db():
    """Create any tables that don't already exist. Safe to call on every startup —
    SQLAlchemy skips tables that are already there. (It does NOT alter existing
    tables when columns change; for that you'd need migrations, e.g. Alembic.)
    """
    metadata.create_all(engine)
