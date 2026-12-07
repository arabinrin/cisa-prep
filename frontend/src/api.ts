/**
 * api.ts — the single place that knows how to talk to the backend.
 *
 * Why one file: components call `api.something(...)` and never touch `fetch`
 * directly. If the backend URL changes, or we need to add a header, we only
 * edit here.
 *
 * Also hosts:
 *   - TypeScript interfaces that describe the JSON shapes we send/receive.
 *     Mirror the Pydantic models in backend/main.py — if one side changes,
 *     update the other.
 *   - Tiny helpers for localStorage (token + chosen material).
 *   - A generic `j<T>()` fetch wrapper that handles auth headers, JSON
 *     encoding/decoding, and error cases uniformly.
 */

// ========== Type definitions ==========
// TypeScript `type` and `interface` both describe object shapes. `interface`
// is more common for object-literal records; `type` is handy for aliases and
// unions. They're nearly interchangeable for this codebase.

// `Record<string, string>` = "an object whose keys are strings and whose values
// are strings". Here it represents option letters -> option text, e.g.
// { A: "First option", B: "Second option", ... }
export type Options = Record<string, string>;

// What a question looks like when the backend sends it to us.
// Note there's no `answer` or `explanation` — those come from a separate
// /reveal endpoint, so the correct answer can't be snooped in dev tools
// before the user chooses to reveal it.
export interface Question {
  id: number;
  pool: string;
  pdf_number: number;
  question: string;
  options: Options;
}

// The payload from the /reveal endpoint.
export interface AnswerReveal {
  id: number;
  answer: string;       // "A" | "B" | "C" | "D"
  explanation: string;
}

export interface PoolInfo {
  name: string;
  count: number;
}

// Returned by /api/materials.
export interface MaterialInfo {
  key: string;      // 'dom' or 'qae' — the short id used in URLs/storage
  label: string;    // Human-readable name shown in the UI
  count: number;    // Total questions in this material
  pools: string[];  // The pool names the material is split into
}

// ---------- Which material is the user studying? ----------
// Persisted in localStorage so it survives page reloads.
const MATERIAL_KEY = 'cisa_material';

export function getMaterial(): string | null {
  return localStorage.getItem(MATERIAL_KEY);
}
export function setMaterial(m: string | null) {
  // Passing null means "forget the current material" — used at logout and
  // on the Materials page's "clear selection" flow.
  if (m) localStorage.setItem(MATERIAL_KEY, m);
  else localStorage.removeItem(MATERIAL_KEY);
}

// ---------- Mock-exam types ----------

export interface MockExam {
  id: string;
  duration_seconds: number;
  question_ids: number[];
  questions: Question[];
  // Set by the backend when it shrinks the mock because the user ran low
  // on unanswered questions. `actual` <= `requested`. Optional so an old
  // backend (or a new one without filtering) still parses cleanly.
  requested?: number;
  actual?: number;
  available?: number;
}

// Output of /api/mock/grade. `Array<...>` and `Type[]` mean the same thing;
// Array<...> is used here because the inline object type would be ugly with []
export interface GradeResult {
  total: number;
  correct: number;
  score_pct: number;
  results: Array<{
    id: number;
    question: string;
    options: Options;
    your_answer: string;
    correct_answer: string;
    is_correct: boolean;
    explanation: string;
    pool: string;
  }>;
}

// ---------- Progress types ----------

// Returned by GET /api/progress/<pool_key>.
// `Record<string, string>` because JSON object keys are always strings — even
// though the values are question IDs that originated as numbers in the UI.
// We convert back to numbers when reading on the frontend.
export interface Progress {
  pool_key: string;
  last_index: number;
  answers: Record<string, string>;       // qid -> chosen letter
  revealed: Record<string, boolean>;     // qid -> true (presence = revealed)
  flagged: Record<string, boolean>;      // qid -> true (presence = flagged)
  updated_at: number | null;             // null only on first load (no row yet)
}

// A lightweight row from GET /api/progress — one per touched pool.
export interface ProgressSummaryItem {
  pool_key: string;
  last_index: number;
  answered_count: number;  // Server sends a count, not the whole dict
  updated_at: number;
}

export interface MockHistoryItem {
  id: number;
  score_pct: number;
  correct: number;
  total: number;
  time_spent: number | null;
  taken_at: number;
}

// ========== Session token (localStorage) ==========

const TOKEN_KEY = 'cisa_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

// ========== Error type ==========
// Custom Error so callers can check `err.status` without parsing message strings.
class ApiError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);           // super(...) calls Error's constructor
    this.status = status;
  }
}

// `import.meta.env.VITE_API_URL` is baked in at build time by Vite.
// In local dev it's unset → empty string → requests go to the same origin,
// where the vite.config.ts proxy rewrites /api to http://localhost:8010.
// In production it's set to the Render backend URL.
// The replace strips any trailing '/' so we don't double-slash later.
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

/**
 * Tiny JSON fetch wrapper. Named `j` so route-definition lines below stay compact.
 *
 * <T> is a generic type parameter — the caller tells us what shape of data
 * they expect, and TypeScript uses that to type the returned Promise.
 * Example: `j<Progress>('/api/progress/...')` → Promise<Progress>.
 */
async function j<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  const tok = getToken();
  // Attach the session token as a Bearer header if we have one.
  if (tok) headers.set('Authorization', `Bearer ${tok}`);
  // Auto-set Content-Type when there's a body (we always send JSON).
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const fullUrl = API_BASE + url;
  // Spread syntax `...init` copies all properties from `init`, then our
  // `headers` overrides the headers key.
  const r = await fetch(fullUrl, { ...init, headers });
  if (!r.ok) {
    // r.statusText is a short human description ("Unauthorized"); try to
    // pull the richer `detail` field FastAPI puts in error bodies.
    let detail = r.statusText;
    try {
      const body = await r.json();
      detail = body.detail || detail;
    } catch {
      /* body wasn't JSON — fine, we fall back to statusText */
    }
    if (r.status === 401) {
      // The stored token is no longer valid (expired on the server or wiped
      // by a logout on another device). Drop it so the AuthProvider kicks
      // the user back to /login on the next render.
      setToken(null);
    }
    throw new ApiError(r.status, detail);
  }
  // At this point response was 2xx — parse body as JSON and return.
  return r.json();
}

// ========== Key helpers ==========

// Sentinel string used when "no specific pool" (studying the whole material).
const POOL_KEY_ALL = '__ALL__';

/**
 * Build the pool_key string the backend uses as a DB primary key component.
 * Shape: "<material>/<pool-name-or-__ALL__>". The '/' separator means the
 * backend route must use `{pool_key:path}` to accept it (see main.py).
 */
export function poolKey(material?: string, pool?: string) {
  const m = material || 'default';
  const p = pool || POOL_KEY_ALL;
  return `${m}/${p}`;  // Template literal — same as m + '/' + p
}

/**
 * Turn an object like { material: 'dom', pool: 'A' } into '?material=dom&pool=A'.
 * - Drops keys whose values are undefined/empty so we don't emit `?x=&y=`.
 * - URL-encodes values so pool names with spaces/'&' don't break the query.
 * - Returns '' (not '?') when all values are missing, so callers can concat
 *   unconditionally without adding stray '?'.
 */
function qs(params: Record<string, string | undefined>) {
  const parts = Object.entries(params)
    // Destructuring in the callback: `[, v]` keeps only the value, skips the key.
    .filter(([, v]) => v != null && v !== '')
    // `v as string` is a type assertion — we just filtered nulls so this is safe.
    .map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

// ========== Route object ==========
// Each property is a function that makes one API call. Grouped roughly by
// feature (auth, materials, questions, progress, mock) for discoverability.
//
// Arrow-function shorthand: `(args) => j<T>(...)` is a function that takes
// `args` and returns `j<T>(...)`. We don't need `return` because the function
// body is a single expression (no braces).
export const api = {
  // ---------- auth ----------
  register: (username: string, password: string) =>
    j<{ token: string; username: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  login: (username: string, password: string) =>
    j<{ token: string; username: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => j<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => j<{ id: number; username: string }>('/api/auth/me'),

  // ---------- materials ----------
  materials: () => j<{ materials: MaterialInfo[] }>('/api/materials'),

  // ---------- questions ----------
  pools: (material?: string) =>
    j<{ pools: PoolInfo[]; total: number }>('/api/pools' + qs({ material })),
  questions: (pool?: string, material?: string) =>
    j<{ questions: Question[]; count: number }>(
      '/api/questions' + qs({ pool, material })
    ),
  reveal: (id: number) => j<AnswerReveal>(`/api/questions/${id}/answer`),

  // ---------- progress ----------
  getProgress: (material?: string, pool?: string) =>
    j<Progress>(`/api/progress/${encodeURIComponent(poolKey(material, pool))}`),
  // `Omit<Progress, 'pool_key' | 'updated_at'>` = Progress minus those two
  // fields — the backend fills them in, so the client doesn't need to send them.
  saveProgress: (
    material: string | undefined,
    pool: string | undefined,
    payload: Omit<Progress, 'pool_key' | 'updated_at'>
  ) =>
    j<{ ok: boolean }>(`/api/progress/${encodeURIComponent(poolKey(material, pool))}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  progressSummary: () => j<{ items: ProgressSummaryItem[] }>('/api/progress'),

  // ---------- mastered ----------
  masteredSummary: (material?: string) =>
    j<{ mastered: number; total: number; remaining: number; material: string | null; qids: number[] }>(
      '/api/mastered/summary' + qs({ material })
    ),
  resetMastered: (material?: string) =>
    j<{ ok: boolean }>('/api/mastered/reset' + qs({ material }), { method: 'POST' }),

  // ---------- mock ----------
  // Default-argument syntax: count defaults to 100 if the caller omits it.
  startMock: (count = 100, material?: string, pool?: string) =>
    j<MockExam>(
      '/api/mock/start' + qs({ count: String(count), material, pool }),
      { method: 'POST' }
    ),
  grade: (answers: Record<number, string>, timeSpent?: number) =>
    j<GradeResult>('/api/mock/grade', {
      method: 'POST',
      // Field name mismatch: JS idiom is camelCase (`timeSpent`), Python's is
      // snake_case (`time_spent`). We map it here at the boundary.
      body: JSON.stringify({ answers, time_spent: timeSpent }),
    }),
  mockHistory: () => j<{ items: MockHistoryItem[] }>('/api/mock/history'),
};
