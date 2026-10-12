export type Options = Record<string, string>;

export interface Question {
  id: number;
  pool: string;
  pdf_number: number;
  question: string;
  options: Options;
}

export interface AnswerReveal {
  id: number;
  answer: string;
  explanation: string;
}

export interface PoolInfo {
  name: string;
  count: number;
}

export interface MockExam {
  id: string;
  duration_seconds: number;
  question_ids: number[];
  questions: Question[];
}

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

export interface Progress {
  pool_key: string;
  last_index: number;
  answers: Record<string, string>;
  revealed: Record<string, boolean>;
  flagged: Record<string, boolean>;
  updated_at: number | null;
}

export interface ProgressSummaryItem {
  pool_key: string;
  last_index: number;
  answered_count: number;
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

const TOKEN_KEY = 'cisa_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

class ApiError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function j<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  const tok = getToken();
  if (tok) headers.set('Authorization', `Bearer ${tok}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const fullUrl = API_BASE + url;
  const r = await fetch(fullUrl, { ...init, headers });
  if (!r.ok) {
    let detail = r.statusText;
    try {
      const body = await r.json();
      detail = body.detail || detail;
    } catch {
      /* ignore */
    }
    if (r.status === 401) {
      // Session invalid — clear so UI drops back to login
      setToken(null);
    }
    throw new ApiError(r.status, detail);
  }
  return r.json();
}

const POOL_KEY_ALL = '__ALL__';
export function poolKey(pool?: string) {
  return pool || POOL_KEY_ALL;
}

export const api = {
  // auth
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

  // questions
  pools: () => j<{ pools: PoolInfo[]; total: number }>('/api/pools'),
  questions: (pool?: string) =>
    j<{ questions: Question[]; count: number }>(
      '/api/questions' + (pool ? `?pool=${encodeURIComponent(pool)}` : '')
    ),
  reveal: (id: number) => j<AnswerReveal>(`/api/questions/${id}/answer`),

  // progress
  getProgress: (pool?: string) =>
    j<Progress>(`/api/progress/${encodeURIComponent(poolKey(pool))}`),
  saveProgress: (pool: string | undefined, payload: Omit<Progress, 'pool_key' | 'updated_at'>) =>
    j<{ ok: boolean }>(`/api/progress/${encodeURIComponent(poolKey(pool))}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  progressSummary: () => j<{ items: ProgressSummaryItem[] }>('/api/progress'),

  // mock
  startMock: (count = 100) =>
    j<MockExam>(`/api/mock/start?count=${count}`, { method: 'POST' }),
  grade: (answers: Record<number, string>, timeSpent?: number) =>
    j<GradeResult>('/api/mock/grade', {
      method: 'POST',
      body: JSON.stringify({ answers, time_spent: timeSpent }),
    }),
  mockHistory: () => j<{ items: MockHistoryItem[] }>('/api/mock/history'),
};
