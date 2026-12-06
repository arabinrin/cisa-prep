import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken, setMaterial } from './api';

interface User {
  id: number;
  username: string;
}

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = getToken();
    if (!t) {
      setLoading(false);
      return;
    }
    api
      .me()
      .then((u) => setUser(u))
      .catch(() => {
        setToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  async function login(username: string, password: string) {
    const r = await api.login(username, password);
    setToken(r.token);
    const u = await api.me();
    setUser(u);
  }

  async function register(username: string, password: string) {
    const r = await api.register(username, password);
    setToken(r.token);
    const u = await api.me();
    setUser(u);
  }

  async function logout() {
    try {
      await api.logout();
    } catch {
      /* ignore */
    }
    setToken(null);
    setMaterial(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}
