"""CISA Exam Prep API — accounts, resume, mock exams.

Works on Postgres (prod) or SQLite (dev). All DB wiring lives in db.py;
this file is purely the HTTP layer (FastAPI routes) plus in-memory
question loading.

Big-picture flow for a request:
    HTTP request --> FastAPI route function
                 --> (if authenticated) current_user() dependency verifies token
                 --> SQL via SQLAlchemy engine
                 --> JSON response

All routes live under `/api/*` except `/` (root) and `/healthz` (uptime probe).
"""
# --- Standard library ---
import hashlib   # PBKDF2 for password hashing
import json      # Encode/decode the JSON blobs we store in Text columns
import os        # Read environment variables for config
import random    # random.sample() picks N questions for mock exams
import secrets   # Crypto-safe random tokens (salts, session tokens). Use this
                 # instead of `random` whenever you're generating something
                 # that an attacker shouldn't be able to predict.
import time      # Unix epoch timestamps
from pathlib import Path             # Nicer file-path handling than string concat
from typing import Optional          # For type hints like Optional[str] = None

# --- Third-party ---
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import delete, insert, select, update
# Postgres and SQLite both support "upsert" (insert or update on conflict) but
# the syntax is dialect-specific. We import both and pick one at runtime.
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError

# --- Local module (db.py defines the tables and engine) ---
from db import IS_POSTGRES, engine, init_db, mastered, mock_history, sessions, study_progress, users

# Directory this file lives in — used to find questions.json next to it.
# __file__ is the path of this .py file; .parent walks up one level.
APP_DIR = Path(__file__).parent

# ---------- Configuration constants ----------
# Official CISA exam is 4 hours = 240 minutes = 14_400 seconds.
MOCK_DURATION_SECONDS = 240 * 60
# A standard mock exam has 100 questions.
MOCK_QUESTION_COUNT = 100
# Floor on dynamic mock sizing — if fewer than this many unanswered questions
# remain, the mock refuses to start and asks the user to reset.
MOCK_MIN_COUNT = 10
# PBKDF2 "work factor" — higher = slower = harder to brute-force the password.
# 200k iterations takes maybe ~100ms on a modern CPU. Humans won't notice,
# but it dramatically raises the cost for an attacker with a leaked DB.
# The underscore in 200_000 is a Python readability feature — it means the
# same thing as 200000.
PBKDF2_ITERATIONS = 200_000

# ---------- Study materials registry ----------
# Each entry says: "a file like questions.json exists next to this script,
# load it, and tag every question inside with this material key."
# Adding a third material is as simple as appending another dict + a JSON file.
MATERIALS = [
    {"key": "dom", "label": "CISA Domain Review (2025)", "file": "questions.json"},
    {"key": "qae", "label": "CISA Q&A Explanations (12th Ed)", "file": "questions_qae.json"},
]

# All questions from all materials, loaded once at startup into memory.
# Fine because the total is ~1900 small dicts (~a few MB) — much faster than
# querying a DB for each request.
QUESTIONS: list[dict] = []
for mat in MATERIALS:
    path = APP_DIR / mat["file"]       # Path has a nice "/" operator for joining
    if not path.exists():
        continue                       # Skip gracefully if a material's file isn't present
    with open(path, encoding="utf-8") as f:
        src = json.load(f)             # Parses the JSON file into a list of dicts
    # Re-stamp each question so IDs are globally unique across materials
    # (both files start at id=1, which would collide).
    for q in src:
        q = dict(q)                    # Shallow copy so we don't mutate `src`
        q["material"] = mat["key"]
        q["id"] = len(QUESTIONS) + 1   # Next sequential id
        QUESTIONS.append(q)

# Build "material key -> sorted list of pool names in it" for quick lookup
# when the frontend asks GET /api/materials.
MATERIAL_POOLS: dict[str, list[str]] = {}
for q in QUESTIONS:
    MATERIAL_POOLS.setdefault(q["material"], [])  # Create empty list if missing
    if q["pool"] not in MATERIAL_POOLS[q["material"]]:
        MATERIAL_POOLS[q["material"]].append(q["pool"])
for k in MATERIAL_POOLS:
    MATERIAL_POOLS[k].sort()

# Create any missing DB tables. See db.py `init_db`.
init_db()


def migrate_legacy_progress_keys():
    """One-time data migration for existing users.

    When we added the "material" concept, `pool_key` changed shape from
    just 'Exam Pool A' to 'dom/Exam Pool A'. Users with old progress rows
    appeared to have zero progress because the new frontend queries never
    matched the old keys. This function prefixes any key without a '/'
    with 'dom/' so old data lights up again.

    Safe to run on every startup: the `if "/" in pool_key: continue`
    check makes it a no-op after the first run (idempotent).
    """
    # `with engine.begin() as c:` opens a connection and starts a transaction.
    # Exiting the block commits (or rolls back on exception). `c` is the
    # Connection object used to run queries.
    with engine.begin() as c:
        rows = c.execute(
            select(study_progress.c.user_id, study_progress.c.pool_key)
        ).all()
        for r in rows:
            if "/" in r.pool_key:
                continue
            new_key = f"dom/{r.pool_key}"  # f-string = "format string" with interpolation
            # Skip if the user already has a row with this new key — otherwise
            # we'd violate the (user_id, pool_key) primary key.
            exists = c.execute(
                select(study_progress.c.pool_key).where(
                    (study_progress.c.user_id == r.user_id)
                    & (study_progress.c.pool_key == new_key)
                )
            ).first()
            if exists:
                continue
            c.execute(
                update(study_progress)
                .where(
                    (study_progress.c.user_id == r.user_id)
                    & (study_progress.c.pool_key == r.pool_key)
                )
                .values(pool_key=new_key)
            )


migrate_legacy_progress_keys()


# ---------- helpers ----------

def hash_password(password: str, salt: str) -> str:
    """Derive a password hash using PBKDF2-HMAC-SHA256.

    We store ONLY this hash (hex-encoded) and the salt. When logging in, we
    re-hash the submitted password with the stored salt and check they match.
    If the database leaks, attackers get hashes — not passwords.

    .encode() turns a str into bytes (hashlib works on bytes, not strings).
    .hex() turns the resulting bytes back into a readable hex string for DB storage.
    """
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode(), salt.encode(), PBKDF2_ITERATIONS
    ).hex()


def upsert_progress(row: dict):
    """Insert a progress row, or UPDATE it if (user_id, pool_key) already exists.

    This single operation is called an "upsert" ("UPdate or inSERT").
    Doing it as one SQL statement is both simpler and race-condition-free
    compared to "SELECT; if found UPDATE, else INSERT".

    Postgres and SQLite both support `INSERT ... ON CONFLICT ... DO UPDATE`
    but SQLAlchemy's generic insert() doesn't expose it — we have to use the
    dialect-specific one. The ternary expression picks the right import.
    """
    # Build the dialect-specific INSERT with .values(**row) — ** unpacks a dict
    # into keyword arguments, so {"user_id": 1, ...} becomes user_id=1, ...
    insert_stmt = (pg_insert if IS_POSTGRES else sqlite_insert)(study_progress).values(**row)
    # .on_conflict_do_update(...) tells the DB: "if the key conflict fires,
    # update these columns from the values I was trying to insert."
    # `insert_stmt.excluded` is a special reference to the row we tried to insert.
    stmt = insert_stmt.on_conflict_do_update(
        index_elements=["user_id", "pool_key"],   # Which constraint to look at
        set_={
            "last_index": insert_stmt.excluded.last_index,
            "answers": insert_stmt.excluded.answers,
            "revealed": insert_stmt.excluded.revealed,
            "flagged": insert_stmt.excluded.flagged,
            "updated_at": insert_stmt.excluded.updated_at,
        },
    )
    with engine.begin() as c:
        c.execute(stmt)


def current_user(authorization: Optional[str] = Header(None)) -> dict:
    """FastAPI dependency: look up the logged-in user from a Bearer token.

    FastAPI "dependencies" are callables that run before the route function.
    Route functions declare them like `user: dict = Depends(current_user)`.
    The return value of this function becomes the `user` argument.

    `Header(None)` tells FastAPI to pull the value from the request's
    `Authorization` header. Convention: clients send "Bearer <token>".
    """
    # Reject anything that doesn't look like a Bearer token.
    if not authorization or not authorization.lower().startswith("bearer "):
        # HTTPException is caught by FastAPI and converted into a 401 JSON response.
        raise HTTPException(401, "Not authenticated")
    # Split at the first space to extract just the token part.
    token = authorization.split(" ", 1)[1].strip()
    with engine.begin() as c:
        # SELECT users.id, users.username FROM sessions JOIN users ...
        row = c.execute(
            select(users.c.id, users.c.username)
            .select_from(sessions.join(users, users.c.id == sessions.c.user_id))
            .where(sessions.c.token == token)
        ).first()
    if not row:
        raise HTTPException(401, "Invalid session")
    # Return a plain dict (easier to pass around than a Row object).
    return {"id": row.id, "username": row.username, "token": token}


def maybe_user_id(authorization: Optional[str]) -> Optional[int]:
    """Like current_user() but returns None instead of raising when there's no
    valid token. Used by /api/mock/grade — the endpoint works for anonymous
    users (just doesn't save history for them).
    """
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    with engine.begin() as c:
        row = c.execute(
            select(sessions.c.user_id).where(sessions.c.token == token)
        ).first()
    return row.user_id if row else None


# ---------- mastered helpers ----------
# A "mastered" question is one the user has answered correctly at least once.
# It never appears in future mock samples, and is hidden by default in Study.

def get_mastered_qids(user_id: int, material: Optional[str] = None) -> set[int]:
    """Return the set of question ids the user has mastered. If `material` is
    given, filter to qids that belong to that material (via the in-memory
    QUESTIONS registry).
    """
    with engine.begin() as c:
        rows = c.execute(
            select(mastered.c.qid).where(mastered.c.user_id == user_id)
        ).all()
    qids = {r.qid for r in rows}
    if material is None:
        return qids
    # Keep only those whose question exists in this material.
    material_qids = {q["id"] for q in QUESTIONS if q["material"] == material}
    return qids & material_qids


def record_mastered(user_id: int, qids: set[int]):
    """Idempotently mark these qids as mastered for this user.
    Uses the dialect-specific `ON CONFLICT DO NOTHING` so re-submitting the
    same question (e.g. a user replays it after reset) silently no-ops.
    """
    if not qids:
        return
    now = int(time.time())
    insert_fn = pg_insert if IS_POSTGRES else sqlite_insert
    rows = [{"user_id": user_id, "qid": qid, "mastered_at": now} for qid in qids]
    with engine.begin() as c:
        # Bulk insert with upsert-ignore. .on_conflict_do_nothing avoids
        # raising when a row already exists.
        stmt = insert_fn(mastered).values(rows).on_conflict_do_nothing(
            index_elements=["user_id", "qid"]
        )
        c.execute(stmt)


# ---------- app ----------

# This is the FastAPI application object. Decorators like @app.get(...) below
# register functions as route handlers.
app = FastAPI(title="CISA Exam Prep API")

# CORS = Cross-Origin Resource Sharing. Browsers block JS on domain A from
# calling an API on domain B unless the API explicitly permits it. Our frontend
# (Vercel) is on a different origin from the API (Render), so we must allow it.
# CORS_ORIGINS comes from env; "*" means "allow any origin".
cors_origins_env = os.environ.get("CORS_ORIGINS", "*")
cors_origins = (
    ["*"] if cors_origins_env.strip() == "*"
    # Split on commas, trim whitespace, drop empties.
    else [o.strip() for o in cors_origins_env.split(",") if o.strip()]
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_methods=["*"],  # Allow GET/POST/PUT/DELETE/OPTIONS
    allow_headers=["*"],  # Including the Authorization header our clients send
)


# ---------- auth ----------

# Pydantic BaseModel = a class that describes the SHAPE of request/response data.
# FastAPI uses it to auto-parse JSON, validate inputs, and generate OpenAPI docs.
# Field(...) adds extra validation rules.
class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=6, max_length=200)


@app.post("/api/auth/register")
def register(creds: Credentials):
    """Create a new account and return a fresh session token."""
    # Normalise username: strip whitespace, lowercase so "Alice" == "alice".
    username = creds.username.strip().lower()
    # 16 bytes = 32 hex chars of per-user random salt.
    salt = secrets.token_hex(16)
    pw_hash = hash_password(creds.password, salt)
    # URL-safe so the frontend can put it in Authorization headers without encoding.
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    try:
        with engine.begin() as c:
            # Insert the user; capture the auto-incremented id.
            result = c.execute(
                insert(users).values(
                    username=username,
                    password_hash=pw_hash,
                    salt=salt,
                    created_at=now,
                )
            )
            uid = result.inserted_primary_key[0]
            # Insert their initial session row so they're logged in immediately.
            c.execute(
                insert(sessions).values(token=token, user_id=uid, created_at=now)
            )
    except IntegrityError:
        # Raised when the UNIQUE constraint on username fires.
        # 409 Conflict is the standard HTTP code for "that already exists".
        raise HTTPException(409, "Username already exists")
    return {"token": token, "username": username}


@app.post("/api/auth/login")
def login(creds: Credentials):
    """Verify credentials and hand out a new session token.

    IMPORTANT: we return the same vague error ("Invalid username or password")
    whether the username doesn't exist OR the password is wrong. If we told
    the client which failed, attackers could use it to enumerate real usernames.
    """
    username = creds.username.strip().lower()
    with engine.begin() as c:
        row = c.execute(
            select(users.c.id, users.c.password_hash, users.c.salt).where(users.c.username == username)
        ).first()
        if not row:
            raise HTTPException(401, "Invalid username or password")
        # Re-hash with the stored salt and compare.
        if hash_password(creds.password, row.salt) != row.password_hash:
            raise HTTPException(401, "Invalid username or password")
        # Fresh token for this login — old sessions on other devices stay valid.
        token = secrets.token_urlsafe(32)
        c.execute(
            insert(sessions).values(token=token, user_id=row.id, created_at=int(time.time()))
        )
    return {"token": token, "username": username}


@app.post("/api/auth/logout")
def logout(user: dict = Depends(current_user)):
    """Delete ONLY this session's token. Other devices stay logged in — each
    device has its own token row.
    """
    with engine.begin() as c:
        c.execute(delete(sessions).where(sessions.c.token == user["token"]))
    return {"ok": True}


@app.get("/api/auth/me")
def me(user: dict = Depends(current_user)):
    """Return the current user — the frontend uses this on startup to check
    "is this stored token still valid?" (If not, current_user() raises 401.)
    """
    return {"id": user["id"], "username": user["username"]}


# ---------- questions ----------

@app.get("/api/materials")
def list_materials():
    """List study materials with their question/pool counts.

    The frontend calls this to populate the Materials picker screen.
    Materials with zero loaded questions are hidden (the file didn't load).
    """
    counts: dict[str, int] = {}
    for q in QUESTIONS:
        counts[q["material"]] = counts.get(q["material"], 0) + 1
    # List comprehension with a filter: only include materials that loaded.
    return {
        "materials": [
            {
                "key": m["key"],
                "label": m["label"],
                "count": counts.get(m["key"], 0),
                "pools": MATERIAL_POOLS.get(m["key"], []),
            }
            for m in MATERIALS
            if counts.get(m["key"], 0) > 0
        ]
    }


@app.get("/api/pools")
def list_pools(material: Optional[str] = None):
    """List pools (and their question counts) for a given material.

    FastAPI reads `material` from the URL query string (?material=dom).
    If missing, we count across all materials (used on first app load before
    anything has been selected).
    """
    pool_set: list[str] = []  # Pool names in insertion order; de-duped below
    counts: dict[str, int] = {}
    for q in QUESTIONS:
        if material is not None and q["material"] != material:
            continue  # Skip questions from other materials
        counts[q["pool"]] = counts.get(q["pool"], 0) + 1
        if q["pool"] not in pool_set:
            pool_set.append(q["pool"])
    pool_set.sort()
    return {
        "pools": [{"name": p, "count": counts[p]} for p in pool_set],
        "total": sum(counts.values()),
    }


def _strip(q: dict) -> dict:
    """Return a question dict without 'answer' or 'explanation' — those must
    never go out to the client during study/mock mode, or they could inspect
    the response in dev tools and see the answer before revealing it.
    Dict comprehension syntax: {k: v for k, v in source.items() if ...}
    """
    return {k: v for k, v in q.items() if k not in ("answer", "explanation")}


@app.get("/api/questions")
def list_questions(pool: Optional[str] = None, material: Optional[str] = None):
    """Return a filtered list of questions (minus answers/explanations)."""
    items = [
        _strip(q)
        for q in QUESTIONS
        if (pool is None or q["pool"] == pool)
        and (material is None or q["material"] == material)
    ]
    return {"questions": items, "count": len(items)}


@app.get("/api/questions/{qid}/answer")
def reveal_answer(qid: int):
    """Called when the user clicks "Reveal answer" on a question.

    The `{qid}` in the path is a FastAPI path parameter — it's extracted
    and passed to the function as `qid: int` (FastAPI also validates it's
    a valid int, returning 422 otherwise).
    """
    for q in QUESTIONS:
        if q["id"] == qid:
            return {"id": qid, "answer": q["answer"], "explanation": q["explanation"]}
    raise HTTPException(404, "Not found")


# ---------- progress ----------

# `{pool_key:path}` means "match anything including forward slashes".
# Needed because the key is now "dom/Exam Pool A" with a '/' inside it — the
# default path converter stops at '/', so we have to say ":path" explicitly.
@app.get("/api/progress/{pool_key:path}")
def get_progress(pool_key: str, user: dict = Depends(current_user)):
    """Return this user's progress for a specific material/pool combo, or an
    empty state if they've never studied it.
    """
    with engine.begin() as c:
        row = c.execute(
            select(
                study_progress.c.last_index,
                study_progress.c.answers,
                study_progress.c.revealed,
                study_progress.c.flagged,
                study_progress.c.updated_at,
            ).where(
                # `&` is the operator-overloaded AND in SQLAlchemy. Use & instead
                # of Python's `and` — the latter doesn't produce SQL.
                (study_progress.c.user_id == user["id"])
                & (study_progress.c.pool_key == pool_key)
            )
        ).first()
    if not row:
        # No stored progress yet — return defaults so the frontend has a
        # well-shaped object to render.
        return {
            "pool_key": pool_key,
            "last_index": 0,
            "answers": {},
            "revealed": {},
            "flagged": {},
            "updated_at": None,
        }
    # json.loads turns the stored JSON Text back into a Python dict.
    return {
        "pool_key": pool_key,
        "last_index": row.last_index,
        "answers": json.loads(row.answers),
        "revealed": json.loads(row.revealed),
        "flagged": json.loads(row.flagged),
        "updated_at": row.updated_at,
    }


class ProgressUpdate(BaseModel):
    """Shape of the JSON body the frontend sends to save progress.
    `default_factory=dict` means "if the client omits this field, use a fresh
    empty dict as the default" (don't share a single mutable default across
    requests — a classic Python gotcha).
    """
    last_index: int = 0
    answers: dict = Field(default_factory=dict)
    revealed: dict = Field(default_factory=dict)
    flagged: dict = Field(default_factory=dict)


@app.put("/api/progress/{pool_key:path}")
def save_progress(
    pool_key: str,
    payload: ProgressUpdate,
    user: dict = Depends(current_user),
):
    """Save (upsert) the user's progress. Called from a debounced autosave
    on the frontend as they answer/reveal/flag questions.

    Side effect: for each (answered + revealed + correct) question, we also
    mark it as mastered. The frontend keys are strings in JSON; we coerce to int.
    """
    upsert_progress({
        "user_id": user["id"],
        "pool_key": pool_key,
        "last_index": payload.last_index,
        # json.dumps goes the other way: Python dict -> JSON string for storage.
        "answers": json.dumps(payload.answers),
        "revealed": json.dumps(payload.revealed),
        "flagged": json.dumps(payload.flagged),
        "updated_at": int(time.time()),
    })

    # Compute which qids are newly mastered from this save.
    to_master: set[int] = set()
    revealed_keys = {int(k) for k in payload.revealed.keys()}
    for k, letter in payload.answers.items():
        qid = int(k)
        if qid not in revealed_keys:
            continue  # Picked but not revealed → doesn't count yet
        for q in QUESTIONS:
            if q["id"] == qid:
                if q["answer"] == letter:
                    to_master.add(qid)
                break
    record_mastered(user["id"], to_master)

    return {"ok": True}


@app.get("/api/progress")
def progress_summary(user: dict = Depends(current_user)):
    """Overview of all pools the user has touched, newest first.
    Could drive a "continue studying" dashboard card.
    """
    with engine.begin() as c:
        rows = c.execute(
            select(
                study_progress.c.pool_key,
                study_progress.c.last_index,
                study_progress.c.answers,
                study_progress.c.updated_at,
            )
            .where(study_progress.c.user_id == user["id"])
            .order_by(study_progress.c.updated_at.desc())
        ).all()
    return {
        "items": [
            {
                "pool_key": r.pool_key,
                "last_index": r.last_index,
                # Don't send the whole answers blob — just the count, to keep the
                # response small on an overview list.
                "answered_count": len(json.loads(r.answers)),
                "updated_at": r.updated_at,
            }
            for r in rows
        ]
    }


# ---------- mock exam ----------

@app.post("/api/mock/start")
def start_mock(
    count: int = MOCK_QUESTION_COUNT,
    pool: Optional[str] = None,
    material: Optional[str] = None,
    authorization: Optional[str] = Header(None),
):
    """Build a new mock exam by random-sampling questions from the chosen pool.

    When the user is logged in, we exclude questions they've already mastered
    (answered correctly before) so the mock surfaces new material. If fewer
    than the requested count remain, the mock shrinks to whatever's available
    (minimum MOCK_MIN_COUNT). Below the floor, we refuse and tell the client
    to reset.

    No persistent DB writes here — the exam is ephemeral until /api/mock/grade.
    """
    user_id = maybe_user_id(authorization)
    pool_qs = [
        q
        for q in QUESTIONS
        if (pool is None or q["pool"] == pool)
        and (material is None or q["material"] == material)
    ]
    # Filter out mastered qids when the user is authenticated.
    if user_id is not None:
        mastered_qids = get_mastered_qids(user_id, material)
        pool_qs = [q for q in pool_qs if q["id"] not in mastered_qids]

    available = len(pool_qs)
    if available < MOCK_MIN_COUNT:
        raise HTTPException(
            400,
            f"Only {available} unanswered question(s) left — reset your mastered set to replay.",
        )
    # Scale the actual count down to what's available, never above the request.
    actual = min(count, available)
    sampled = random.sample(pool_qs, actual)
    return {
        "id": f"mock-{secrets.token_hex(4)}",
        "duration_seconds": MOCK_DURATION_SECONDS,
        "question_ids": [q["id"] for q in sampled],
        "questions": [_strip(q) for q in sampled],
        # Extra fields so the UI can show "mock of 23 (not 100) — you've mastered X"
        "requested": count,
        "actual": actual,
        "available": available,
    }


class SubmitPayload(BaseModel):
    # dict[int, str] means: keys are int (question ids), values are str ("A".."D").
    answers: dict[int, str]
    time_spent: Optional[int] = None  # seconds; None if the client didn't report it


@app.post("/api/mock/grade")
def grade(
    payload: SubmitPayload,
    authorization: Optional[str] = Header(None),
):
    """Score the submitted answers and (if logged in) record history."""
    user_id = maybe_user_id(authorization)

    results = []
    correct = 0
    for qid, letter in payload.answers.items():
        for q in QUESTIONS:
            if q["id"] == qid:
                is_right = q["answer"] == letter
                if is_right:
                    correct += 1
                results.append({
                    "id": qid,
                    "question": q["question"],
                    "options": q["options"],
                    "your_answer": letter,
                    "correct_answer": q["answer"],
                    "is_correct": is_right,
                    "explanation": q["explanation"],
                    "pool": q["pool"],
                })
                break  # Stop scanning once we found the question
    total = len(payload.answers)
    # Guard against division by zero when total == 0.
    score_pct = round(100 * correct / total, 1) if total else 0

    # Only persist if the submitter was authenticated.
    if user_id is not None:
        with engine.begin() as c:
            c.execute(
                insert(mock_history).values(
                    user_id=user_id,
                    score_pct=score_pct,
                    correct=correct,
                    total=total,
                    time_spent=payload.time_spent,
                    taken_at=int(time.time()),
                )
            )
        # Mark every correctly-answered question as mastered so it won't
        # resurface in future mocks or in the default Study view.
        correct_qids = {r["id"] for r in results if r["is_correct"]}
        record_mastered(user_id, correct_qids)

    return {"total": total, "correct": correct, "score_pct": score_pct, "results": results}


@app.get("/api/mock/history")
def mock_history_route(user: dict = Depends(current_user)):
    """Last 50 mock exam attempts for the logged-in user, newest first."""
    with engine.begin() as c:
        rows = c.execute(
            select(
                mock_history.c.id,
                mock_history.c.score_pct,
                mock_history.c.correct,
                mock_history.c.total,
                mock_history.c.time_spent,
                mock_history.c.taken_at,
            )
            .where(mock_history.c.user_id == user["id"])
            .order_by(mock_history.c.taken_at.desc())
            .limit(50)
        ).all()
    # r._mapping gives a dict view over the Row's columns.
    return {"items": [dict(r._mapping) for r in rows]}


# ---------- mastered management ----------

@app.get("/api/mastered/summary")
def mastered_summary(
    material: Optional[str] = None,
    user: dict = Depends(current_user),
):
    """Return how many questions the user has mastered (and total remaining)
    in the given material. Used by the Home dashboard to show the Reset button.
    """
    mastered_qids = get_mastered_qids(user["id"], material)
    total = sum(1 for q in QUESTIONS if material is None or q["material"] == material)
    # The qids in `mastered_qids` are already filtered to this material by
    # get_mastered_qids when material is not None.
    return {
        "mastered": len(mastered_qids),
        "total": total,
        "remaining": total - len(mastered_qids),
        "material": material,
        # Include the raw list so the Study view can filter without a second call.
        "qids": sorted(mastered_qids),
    }


@app.post("/api/mastered/reset")
def mastered_reset(
    material: Optional[str] = None,
    user: dict = Depends(current_user),
):
    """Clear the user's mastered set (optionally scoped to a single material).
    Study autosave and future mock grades will re-populate it from scratch.

    Also clears the `answers` and `revealed` in matching study_progress rows
    so the Study view shows a clean slate — otherwise the client-side state
    would still mark them as answered on refresh.
    """
    with engine.begin() as c:
        if material is None:
            c.execute(delete(mastered).where(mastered.c.user_id == user["id"]))
        else:
            # Only delete qids belonging to this material.
            material_qids = [q["id"] for q in QUESTIONS if q["material"] == material]
            if material_qids:
                c.execute(
                    delete(mastered).where(
                        (mastered.c.user_id == user["id"])
                        & (mastered.c.qid.in_(material_qids))
                    )
                )
            # Reset study_progress rows whose pool_key starts with "<material>/"
            prefix = f"{material}/"
            c.execute(
                update(study_progress)
                .where(
                    (study_progress.c.user_id == user["id"])
                    & (study_progress.c.pool_key.like(f"{prefix}%"))
                )
                .values(answers="{}", revealed="{}", last_index=0, updated_at=int(time.time()))
            )
    return {"ok": True}


@app.get("/")
def root():
    """Simple API-identity endpoint — handy to visit in a browser to confirm
    you're pointing at the right backend.
    """
    return {
        "service": "CISA Exam Prep API",
        "questions": len(QUESTIONS),
        "materials": [m["key"] for m in MATERIALS if any(q["material"] == m["key"] for q in QUESTIONS)],
    }


@app.get("/healthz")
def health():
    """Uptime probe. Render pings this URL regularly; if it stops returning 200
    they consider the service unhealthy. Named with a 'z' by convention to
    avoid clashing with any real resource called /health.
    """
    return {"ok": True}
