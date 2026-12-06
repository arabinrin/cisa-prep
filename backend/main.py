"""CISA Exam Prep API — accounts, resume, mock exams. Works on Postgres (prod) or SQLite (dev)."""
import hashlib
import json
import os
import random
import secrets
import time
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import delete, insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError

from db import IS_POSTGRES, engine, init_db, mock_history, sessions, study_progress, users

APP_DIR = Path(__file__).parent

MOCK_DURATION_SECONDS = 240 * 60
MOCK_QUESTION_COUNT = 100
PBKDF2_ITERATIONS = 200_000

# Study materials — each has its own JSON question bank.
MATERIALS = [
    {"key": "dom", "label": "CISA Domain Review (2025)", "file": "questions.json"},
    {"key": "qae", "label": "CISA Q&A Explanations (12th Ed)", "file": "questions_qae.json"},
]

QUESTIONS: list[dict] = []
for mat in MATERIALS:
    path = APP_DIR / mat["file"]
    if not path.exists():
        continue
    with open(path, encoding="utf-8") as f:
        src = json.load(f)
    # Re-id to be globally unique across materials, tag with material key
    for q in src:
        q = dict(q)
        q["material"] = mat["key"]
        q["id"] = len(QUESTIONS) + 1
        QUESTIONS.append(q)

MATERIAL_POOLS: dict[str, list[str]] = {}
for q in QUESTIONS:
    MATERIAL_POOLS.setdefault(q["material"], [])
    if q["pool"] not in MATERIAL_POOLS[q["material"]]:
        MATERIAL_POOLS[q["material"]].append(q["pool"])
for k in MATERIAL_POOLS:
    MATERIAL_POOLS[k].sort()

init_db()


def migrate_legacy_progress_keys():
    """One-time: rows saved before the material split used bare pool names
    like 'Exam Pool A' / '__ALL__'. Prefix them with 'dom/' so existing
    users keep seeing their progress.
    """
    with engine.begin() as c:
        rows = c.execute(
            select(study_progress.c.user_id, study_progress.c.pool_key)
        ).all()
        for r in rows:
            if "/" in r.pool_key:
                continue
            new_key = f"dom/{r.pool_key}"
            # Only migrate if the new key isn't already taken (avoid PK conflict)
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
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode(), salt.encode(), PBKDF2_ITERATIONS
    ).hex()


def upsert_progress(row: dict):
    """DB-agnostic upsert on (user_id, pool_key)."""
    insert_stmt = (pg_insert if IS_POSTGRES else sqlite_insert)(study_progress).values(**row)
    stmt = insert_stmt.on_conflict_do_update(
        index_elements=["user_id", "pool_key"],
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
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Not authenticated")
    token = authorization.split(" ", 1)[1].strip()
    with engine.begin() as c:
        row = c.execute(
            select(users.c.id, users.c.username)
            .select_from(sessions.join(users, users.c.id == sessions.c.user_id))
            .where(sessions.c.token == token)
        ).first()
    if not row:
        raise HTTPException(401, "Invalid session")
    return {"id": row.id, "username": row.username, "token": token}


def maybe_user_id(authorization: Optional[str]) -> Optional[int]:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    with engine.begin() as c:
        row = c.execute(
            select(sessions.c.user_id).where(sessions.c.token == token)
        ).first()
    return row.user_id if row else None


# ---------- app ----------

app = FastAPI(title="CISA Exam Prep API")

# Comma-separated list of allowed origins (frontend URLs). "*" means allow all.
cors_origins_env = os.environ.get("CORS_ORIGINS", "*")
cors_origins = (
    ["*"] if cors_origins_env.strip() == "*"
    else [o.strip() for o in cors_origins_env.split(",") if o.strip()]
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- auth ----------

class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=6, max_length=200)


@app.post("/api/auth/register")
def register(creds: Credentials):
    username = creds.username.strip().lower()
    salt = secrets.token_hex(16)
    pw_hash = hash_password(creds.password, salt)
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    try:
        with engine.begin() as c:
            result = c.execute(
                insert(users).values(
                    username=username,
                    password_hash=pw_hash,
                    salt=salt,
                    created_at=now,
                )
            )
            uid = result.inserted_primary_key[0]
            c.execute(
                insert(sessions).values(token=token, user_id=uid, created_at=now)
            )
    except IntegrityError:
        raise HTTPException(409, "Username already exists")
    return {"token": token, "username": username}


@app.post("/api/auth/login")
def login(creds: Credentials):
    username = creds.username.strip().lower()
    with engine.begin() as c:
        row = c.execute(
            select(users.c.id, users.c.password_hash, users.c.salt).where(users.c.username == username)
        ).first()
        if not row:
            raise HTTPException(401, "Invalid username or password")
        if hash_password(creds.password, row.salt) != row.password_hash:
            raise HTTPException(401, "Invalid username or password")
        token = secrets.token_urlsafe(32)
        c.execute(
            insert(sessions).values(token=token, user_id=row.id, created_at=int(time.time()))
        )
    return {"token": token, "username": username}


@app.post("/api/auth/logout")
def logout(user: dict = Depends(current_user)):
    with engine.begin() as c:
        c.execute(delete(sessions).where(sessions.c.token == user["token"]))
    return {"ok": True}


@app.get("/api/auth/me")
def me(user: dict = Depends(current_user)):
    return {"id": user["id"], "username": user["username"]}


# ---------- questions ----------

@app.get("/api/materials")
def list_materials():
    counts: dict[str, int] = {}
    for q in QUESTIONS:
        counts[q["material"]] = counts.get(q["material"], 0) + 1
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
    pool_set: list[str] = []
    counts: dict[str, int] = {}
    for q in QUESTIONS:
        if material is not None and q["material"] != material:
            continue
        counts[q["pool"]] = counts.get(q["pool"], 0) + 1
        if q["pool"] not in pool_set:
            pool_set.append(q["pool"])
    pool_set.sort()
    return {
        "pools": [{"name": p, "count": counts[p]} for p in pool_set],
        "total": sum(counts.values()),
    }


def _strip(q: dict) -> dict:
    return {k: v for k, v in q.items() if k not in ("answer", "explanation")}


@app.get("/api/questions")
def list_questions(pool: Optional[str] = None, material: Optional[str] = None):
    items = [
        _strip(q)
        for q in QUESTIONS
        if (pool is None or q["pool"] == pool)
        and (material is None or q["material"] == material)
    ]
    return {"questions": items, "count": len(items)}


@app.get("/api/questions/{qid}/answer")
def reveal_answer(qid: int):
    for q in QUESTIONS:
        if q["id"] == qid:
            return {"id": qid, "answer": q["answer"], "explanation": q["explanation"]}
    raise HTTPException(404, "Not found")


# ---------- progress ----------

@app.get("/api/progress/{pool_key:path}")
def get_progress(pool_key: str, user: dict = Depends(current_user)):
    with engine.begin() as c:
        row = c.execute(
            select(
                study_progress.c.last_index,
                study_progress.c.answers,
                study_progress.c.revealed,
                study_progress.c.flagged,
                study_progress.c.updated_at,
            ).where(
                (study_progress.c.user_id == user["id"])
                & (study_progress.c.pool_key == pool_key)
            )
        ).first()
    if not row:
        return {
            "pool_key": pool_key,
            "last_index": 0,
            "answers": {},
            "revealed": {},
            "flagged": {},
            "updated_at": None,
        }
    return {
        "pool_key": pool_key,
        "last_index": row.last_index,
        "answers": json.loads(row.answers),
        "revealed": json.loads(row.revealed),
        "flagged": json.loads(row.flagged),
        "updated_at": row.updated_at,
    }


class ProgressUpdate(BaseModel):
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
    upsert_progress({
        "user_id": user["id"],
        "pool_key": pool_key,
        "last_index": payload.last_index,
        "answers": json.dumps(payload.answers),
        "revealed": json.dumps(payload.revealed),
        "flagged": json.dumps(payload.flagged),
        "updated_at": int(time.time()),
    })
    return {"ok": True}


@app.get("/api/progress")
def progress_summary(user: dict = Depends(current_user)):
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
):
    pool_qs = [
        q
        for q in QUESTIONS
        if (pool is None or q["pool"] == pool)
        and (material is None or q["material"] == material)
    ]
    if len(pool_qs) < count:
        raise HTTPException(400, f"Only {len(pool_qs)} available")
    sampled = random.sample(pool_qs, count)
    return {
        "id": f"mock-{secrets.token_hex(4)}",
        "duration_seconds": MOCK_DURATION_SECONDS,
        "question_ids": [q["id"] for q in sampled],
        "questions": [_strip(q) for q in sampled],
    }


class SubmitPayload(BaseModel):
    answers: dict[int, str]
    time_spent: Optional[int] = None


@app.post("/api/mock/grade")
def grade(
    payload: SubmitPayload,
    authorization: Optional[str] = Header(None),
):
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
                break
    total = len(payload.answers)
    score_pct = round(100 * correct / total, 1) if total else 0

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

    return {"total": total, "correct": correct, "score_pct": score_pct, "results": results}


@app.get("/api/mock/history")
def mock_history_route(user: dict = Depends(current_user)):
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
    return {"items": [dict(r._mapping) for r in rows]}


@app.get("/")
def root():
    return {
        "service": "CISA Exam Prep API",
        "questions": len(QUESTIONS),
        "materials": [m["key"] for m in MATERIALS if any(q["material"] == m["key"] for q in QUESTIONS)],
    }


@app.get("/healthz")
def health():
    return {"ok": True}
