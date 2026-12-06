import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldCheck, BookOpen, Clock, Home as HomeIcon, LogOut, Library } from 'lucide-react';
import { AuthProvider, useAuth } from './auth';
import Home from './pages/Home';
import Study from './pages/Study';
import Mock from './pages/Mock';
import MockResults from './pages/MockResults';
import Login from './pages/Login';
import Materials from './pages/Materials';
import { getMaterial } from './api';

function RequireAuth({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) {
    return (
      <div className="card text-center" style={{ padding: '3rem', margin: '3rem auto', maxWidth: 420 }}>
        Loading…
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  }
  return children;
}

function RequireMaterial({ children }: { children: JSX.Element }) {
  const loc = useLocation();
  if (!getMaterial() && loc.pathname !== '/materials') {
    return <Navigate to="/materials" replace />;
  }
  return children;
}

function Topbar() {
  const { user, logout } = useAuth();
  return (
    <header className="topbar">
      <NavLink to="/" className="brand">
        <div className="brand-icon">
          <ShieldCheck size={22} strokeWidth={2.4} />
        </div>
        <div className="brand-text">
          <h1>CISA Prep Studio</h1>
          <span>2025–2026 Certified Information Systems Auditor</span>
        </div>
      </NavLink>

      {user && (
        <nav>
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <HomeIcon size={16} />
            <span>Dashboard</span>
          </NavLink>
          <NavLink to="/study" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <BookOpen size={16} />
            <span>Study Bank</span>
          </NavLink>
          <NavLink to="/mock" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Clock size={16} />
            <span>Mock Exam</span>
          </NavLink>
          <NavLink to="/materials" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Library size={16} />
            <span>Materials</span>
          </NavLink>
          <span className="nav-link" style={{ opacity: 0.75 }}>
            {user.username}
          </span>
          <button
            onClick={logout}
            title="Sign out"
            style={{ padding: '0.4rem 0.7rem', fontSize: '0.85rem' }}
          >
            <LogOut size={14} />
          </button>
        </nav>
      )}
    </header>
  );
}

function BottomNav() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <nav className="bottom-nav">
      <NavLink
        to="/"
        end
        className={({ isActive }) => `bottom-nav-item ${isActive ? 'active' : ''}`}
      >
        <HomeIcon size={20} />
        <span>Home</span>
      </NavLink>
      <NavLink
        to="/study"
        className={({ isActive }) => `bottom-nav-item ${isActive ? 'active' : ''}`}
      >
        <BookOpen size={20} />
        <span>Study</span>
      </NavLink>
      <NavLink
        to="/mock"
        className={({ isActive }) => `bottom-nav-item ${isActive ? 'active' : ''}`}
      >
        <Clock size={20} />
        <span>Mock</span>
      </NavLink>
    </nav>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <div className="app">
        <Topbar />
        <main>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/materials" element={<RequireAuth><Materials /></RequireAuth>} />
            <Route path="/" element={<RequireAuth><RequireMaterial><Home /></RequireMaterial></RequireAuth>} />
            <Route path="/study" element={<RequireAuth><RequireMaterial><Study /></RequireMaterial></RequireAuth>} />
            <Route path="/study/:pool" element={<RequireAuth><RequireMaterial><Study /></RequireMaterial></RequireAuth>} />
            <Route path="/mock" element={<RequireAuth><RequireMaterial><Mock /></RequireMaterial></RequireAuth>} />
            <Route path="/mock/results" element={<RequireAuth><MockResults /></RequireAuth>} />
          </Routes>
        </main>
        <BottomNav />
      </div>
    </AuthProvider>
  );
}
