import { FormEvent, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth';

export default function Login() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const { login, register } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as any;
  const from = loc.state?.from || '/';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(username, password);
      } else {
        await register(username, password);
      }
      nav(from, { replace: true });
    } catch (ex: any) {
      setErr(ex?.message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 420, margin: '3rem auto' }}>
      <div
        className="card"
        style={{ padding: '2rem', textAlign: 'center' }}
      >
        <div
          style={{
            display: 'inline-flex',
            padding: '0.75rem',
            background: 'rgba(59, 130, 246, 0.15)',
            borderRadius: '14px',
            marginBottom: '1rem',
          }}
        >
          <ShieldCheck size={32} color="#60a5fa" />
        </div>
        <h2 style={{ marginTop: 0 }}>
          {mode === 'login' ? 'Welcome back' : 'Create your account'}
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          {mode === 'login'
            ? 'Sign in to resume where you left off.'
            : 'Your progress and bookmarks stay on this machine.'}
        </p>

        <form onSubmit={submit} style={{ textAlign: 'left', marginTop: '1.5rem' }}>
          <label style={{ display: 'block', marginBottom: '0.75rem' }}>
            <div style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: '0.25rem' }}>
              Username
            </div>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              minLength={3}
              maxLength={50}
              style={{
                width: '100%',
                padding: '0.6rem 0.8rem',
                background: '#0b1220',
                color: '#e2e8f0',
                border: '1px solid #334155',
                borderRadius: 6,
                fontSize: '0.95rem',
              }}
            />
          </label>

          <label style={{ display: 'block', marginBottom: '1rem' }}>
            <div style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: '0.25rem' }}>
              Password
            </div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={6}
              style={{
                width: '100%',
                padding: '0.6rem 0.8rem',
                background: '#0b1220',
                color: '#e2e8f0',
                border: '1px solid #334155',
                borderRadius: 6,
                fontSize: '0.95rem',
              }}
            />
          </label>

          {err && (
            <div
              style={{
                padding: '0.6rem 0.8rem',
                marginBottom: '1rem',
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#fca5a5',
                borderRadius: 6,
                fontSize: '0.9rem',
              }}
            >
              {err}
            </div>
          )}

          <button
            type="submit"
            className="primary"
            disabled={busy}
            style={{ width: '100%', padding: '0.7rem', fontSize: '1rem' }}
          >
            {busy ? '…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div style={{ marginTop: '1rem', fontSize: '0.9rem', color: '#94a3b8' }}>
          {mode === 'login' ? (
            <>
              No account?{' '}
              <a
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  setMode('register');
                  setErr('');
                }}
              >
                Create one
              </a>
            </>
          ) : (
            <>
              Already have one?{' '}
              <a
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  setMode('login');
                  setErr('');
                }}
              >
                Sign in
              </a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
