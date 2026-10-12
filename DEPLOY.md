# Deploying CISA Prep (free tier)

Three services, all free, no credit card required:

| Role | Service | Why |
|---|---|---|
| Database | **Neon** | Free Postgres, no CC |
| Backend | **Render** | Free Python web service |
| Frontend | **Vercel** | Free static hosting |

Total time: ~15 min. After this, friends open one URL (your Vercel domain) and sign up with a username + password.

> **Important** — Render's free backend sleeps after ~15 minutes of inactivity. The first request after sleep takes ~30 seconds to wake up. That's the one visible trade-off of staying free.

---

## 0. Push to GitHub

The deploy flow needs a GitHub repo. From the project root:

```bash
git init
git add .
git commit -m "cisa prep app"
# create an empty repo on github.com, then:
git remote add origin https://github.com/<you>/<repo>.git
git branch -M main
git push -u origin main
```

---

## 1. Neon — create the database (3 min)

1. Go to <https://neon.tech>, sign in with GitHub.
2. **Create project** → name it e.g. `cisa-prep`. Default region is fine.
3. On the project dashboard, find the **Connection string** panel.
4. Copy the string that looks like:
   ```
   postgresql://<user>:<pwd>@ep-xyz-123.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```
   Keep this tab open — you'll paste this into Render in step 2.

---

## 2. Render — deploy the backend (5 min)

1. Go to <https://render.com> → sign in with GitHub.
2. **New +** → **Blueprint**.
3. Pick the repo you pushed in step 0. Render reads `exam_app/render.yaml` and offers to create one web service: **cisa-prep-api**.
4. Before clicking **Apply**, it will prompt for the two `sync: false` env vars:
   - `DATABASE_URL` → paste the Neon connection string from step 1.
   - `CORS_ORIGINS` → leave it as a placeholder for now (e.g. `*`); you'll come back here after step 3.
5. Click **Apply**. First build takes 3–5 minutes.
6. When status flips to **Live**, copy the service URL — it looks like `https://cisa-prep-api.onrender.com`. Hit `/healthz` in a new tab to confirm you get `{"ok": true}`.

Keep this URL — you'll paste it into Vercel next.

---

## 3. Vercel — deploy the frontend (5 min)

1. Go to <https://vercel.com> → sign in with GitHub.
2. **Add New…** → **Project** → import the same repo.
3. **Root Directory**: `exam_app/frontend`. Vercel will auto-detect Vite.
4. **Environment Variables**: add
   - `VITE_API_URL` = your Render URL from step 2 (e.g. `https://cisa-prep-api.onrender.com`), **no trailing slash**.
5. Click **Deploy**. ~2 minutes.
6. You get a URL like `https://cisa-prep-xyz.vercel.app`. **Copy it.**

### Fix CORS

Back in Render → your service → **Environment** → edit `CORS_ORIGINS` to your Vercel URL (comma-separated if you have multiple):

```
https://cisa-prep-xyz.vercel.app
```

Render auto-redeploys. 30 seconds later, open the Vercel URL and register — you should be in.

---

## 4. Share

Send your friends `https://cisa-prep-xyz.vercel.app`. Each friend:
1. Clicks **Create one** on the login screen.
2. Picks a username + 6+ character password.
3. Starts studying. Their progress autosaves per pool and is tied to their account.

They can log in from any device with the same URL and credentials — progress follows them.

---

## Troubleshooting

**First request takes ~30s** — Render free-tier cold start. Normal. Keep the tab open; subsequent requests are instant.

**CORS error in browser console** — the Vercel URL isn't in `CORS_ORIGINS`. Fix it in Render env vars.

**"Invalid session" after logging in** — your Vercel URL changed (new deploy, new domain). Add the new one to `CORS_ORIGINS` in Render.

**Questions endpoint returns 500** — check Render logs. Usually a bad `DATABASE_URL`. Confirm the Neon string still works (sometimes Neon rotates — regenerate from the dashboard).

**Want to reset everything** — in Neon dashboard, run `DROP TABLE users, sessions, study_progress, mock_history CASCADE;` then redeploy Render (tables rebuild on startup).

---

## Keeping the backend warm (optional)

If the 30-second cold start is annoying, create a free [cron-job.org](https://cron-job.org) task that hits `https://your-render-url/healthz` every 10 minutes. This keeps Render from sleeping (within its 750 hr/mo free budget, which is more than a single always-on service uses).
