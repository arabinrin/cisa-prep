# CISA Exam Prep

Local exam-prep app built from `Cisa 2025 dom.pdf`. **1,344 unique questions** across 6 exam pools (A–F) after de-duplication.

## Features
- **User accounts** — register once with a username + password. Session token is stored in `localStorage`, so you stay signed in across browser restarts on this PC until you click sign-out.
- **Resume where you left off** — every page turn, answer, reveal, and bookmark is autosaved per pool to your user. Return any time; the app jumps back to your last question with answers/bookmarks intact.
- **Study mode** — browse by pool. Pick an answer, click *Reveal* to see the correct letter + explanation. Keyboard: A/B/C/D to pick, Space to reveal, ← → to navigate, F to bookmark.
- **Mock exam mode** — 100 random questions, 4-hour timer (official CISA duration), auto-submit on timeout, per-pool breakdown, review of wrong answers.
- **Mock history** persists per user.

## Deploy (free hosting)
To share with friends, follow **[DEPLOY.md](./DEPLOY.md)** — Neon (Postgres) + Render (API) + Vercel (frontend), all free, ~15 minutes end-to-end.

## Run locally

### Backend (FastAPI + SQLite — no external DB)
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8010
```
The database `cisa_prep.db` is created on first run next to `main.py`.

### Frontend (Vite + React)
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5180 → create an account → start studying.

## Regenerating the question bank
Run `python parse.py` from the repo root, then copy `questions.json` into `backend/`.

## Data
- `backend/cisa_prep.db` — users, sessions, per-user study progress, mock history. Delete this file to reset all accounts.
- `backend/questions.json` — the question bank.
