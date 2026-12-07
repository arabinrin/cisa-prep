/**
 * Home.tsx — the main dashboard.
 *
 * What the page shows (top to bottom):
 *   1. Active-material banner (which bank the user is currently studying)
 *   2. Hero banner with headline + two primary CTA buttons
 *   3. Two mode-comparison cards (Mock Exam vs Study & Drill)
 *   4. Grid of pool cards — click one to drill just that pool
 *   5. CISA exam-strategy tip card
 *
 * Data fetched once on mount: the active material's pools + the full
 * materials list (so we can display the active material's label).
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
// Icon imports — each name is a tiny React component that renders an SVG.
import {
  Clock,
  BookOpen,
  ArrowRight,
  Sparkles,
  Layers,
  Award,
  CheckCircle2,
  FileText,
  Library,
} from 'lucide-react';
import { api, PoolInfo, MaterialInfo, getMaterial } from '../api';

export default function Home() {
  // ---- Local state ----
  const [pools, setPools] = useState<PoolInfo[]>([]);       // Pools in the active material
  const [total, setTotal] = useState(0);                     // Total question count for banner text
  const [loading, setLoading] = useState(true);
  // Full details of the active material (label, pool list). `null` while loading
  // or if the stored key doesn't match any returned material.
  const [material, setMaterialState] = useState<MaterialInfo | null>(null);
  const nav = useNavigate();
  // Read material from localStorage. If missing, this page should never have
  // rendered — RequireMaterial would have redirected. `|| undefined` so we pass
  // undefined (not empty string or null) to the API call.
  const materialKey = getMaterial() || undefined;

  // Mastered-set stats for the active material. `null` while loading.
  const [mastered, setMasteredStats] = useState<{ mastered: number; remaining: number; total: number } | null>(null);
  const [resetting, setResetting] = useState(false);

  // Fetch pools, materials, and mastered summary in parallel.
  useEffect(() => {
    Promise.all([
      api.pools(materialKey),
      api.materials(),
      api.masteredSummary(materialKey).catch(() => null),
    ])
      .then(([r, mr, ms]) => {
        setPools(r.pools);
        setTotal(r.total);
        setMaterialState(mr.materials.find((m) => m.key === materialKey) || null);
        if (ms) setMasteredStats(ms);
      })
      .finally(() => setLoading(false));
  }, [materialKey]);

  const doReset = async () => {
    if (!confirm('Reset your mastered questions for this material? All correctly-answered questions will reappear in mocks and the study bank.')) return;
    setResetting(true);
    try {
      await api.resetMastered(materialKey);
      const ms = await api.masteredSummary(materialKey);
      setMasteredStats(ms);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
      {/*
        SECTION 1: Active material bar.
        Only renders when `material` has loaded (short-circuit AND).
        Shows the label and gives a shortcut to re-pick on the Materials page.
      */}
      {material && (
        <div
          className="card"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            padding: '0.85rem 1.1rem',
            background: 'rgba(16, 185, 129, 0.08)',
            borderColor: 'rgba(16, 185, 129, 0.35)',
          }}
        >
          <Library size={18} color="#34d399" />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.78rem', color: '#94a3b8', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
              Studying
            </div>
            <div style={{ fontWeight: 700 }}>{material.label}</div>
          </div>
          <button onClick={() => nav('/materials')} style={{ padding: '0.4rem 0.9rem', fontSize: '0.85rem' }}>
            Change material
          </button>
        </div>
      )}

      {/*
        SECTION 1b: Mastered-questions bar — shows how many unanswered
        questions remain and a Reset button to bring the mastered set back.
      */}
      {mastered && (
        <div
          className="card"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '0.75rem',
            padding: '0.75rem 1.1rem',
            background: 'rgba(59, 130, 246, 0.06)',
            borderColor: 'rgba(59, 130, 246, 0.25)',
            fontSize: '0.9rem',
          }}
        >
          <CheckCircle2 size={16} color="#60a5fa" />
          <span>
            Mastered <strong>{mastered.mastered}</strong> of <strong>{mastered.total}</strong>
            {' · '}
            <span style={{ color: mastered.remaining < 10 ? '#f87171' : '#cbd5e1' }}>
              {mastered.remaining} unanswered remaining
            </span>
          </span>
          <div style={{ flex: 1 }} />
          <button
            onClick={doReset}
            disabled={resetting || mastered.mastered === 0}
            style={{ padding: '0.35rem 0.8rem', fontSize: '0.82rem' }}
            title="Clear your mastered set for this material"
          >
            {resetting ? 'Resetting…' : 'Reset mastered'}
          </button>
        </div>
      )}

      {/*
        SECTION 2: Hero banner with headline + primary CTAs.
        The `|| 633` fallback is just to avoid showing "0 questions" during
        the brief loading moment.
      */}
      {/* Hero Banner */}
      <div
        className="card"
        style={{
          background:
            'linear-gradient(135deg, rgba(37, 99, 235, 0.18) 0%, rgba(124, 58, 237, 0.12) 100%), var(--bg-surface-card)',
          borderColor: 'rgba(59, 130, 246, 0.35)',
          padding: '2.25rem 2rem',
        }}
      >
        <div style={{ maxWidth: '780px' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.25rem 0.75rem',
              borderRadius: 'var(--radius-full)',
              background: 'rgba(59, 130, 246, 0.2)',
              border: '1px solid rgba(59, 130, 246, 0.4)',
              color: '#93c5fd',
              fontSize: '0.8rem',
              fontWeight: 600,
              marginBottom: '1rem',
            }}
          >
            <Sparkles size={14} />
            <span>2025/2026 Examination Bank Ready</span>
          </div>

          <h2
            style={{
              fontSize: '2rem',
              fontWeight: 800,
              margin: '0 0 0.75rem',
              letterSpacing: '-0.02em',
              lineHeight: 1.2,
            }}
          >
            Master the CISA Exam with Zero Spoiler Pressure
          </h2>
          <p
            style={{
              fontSize: '1.05rem',
              color: '#cbd5e1',
              margin: '0 0 1.75rem',
              lineHeight: 1.6,
            }}
          >
            Practice against <strong>{total || 633} parsed questions</strong> directly sourced
            from your PDF with explanations and answers hidden until you choose to reveal them,
            or test your readiness under official 4-hour mock conditions.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
            <button
              className="primary"
              style={{ padding: '0.75rem 1.5rem', fontSize: '1rem' }}
              onClick={() => nav('/mock')}
            >
              <Clock size={18} />
              <span>Start 4-Hour Mock Exam (100 Qs)</span>
            </button>
            <button
              style={{ padding: '0.75rem 1.5rem', fontSize: '1rem' }}
              onClick={() => nav('/study')}
            >
              <BookOpen size={18} />
              <span>Browse All Questions ({total})</span>
            </button>
          </div>
        </div>
      </div>

      {/*
        SECTION 3: Two side-by-side cards comparing Mock vs Study mode.
        CSS grid with `auto-fit` + `minmax(320px, 1fr)` auto-stacks the cards
        vertically on narrow screens — a lightweight "responsive" layout.
      */}
      {/* Mode Comparison Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
        <div
          className="card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div
              style={{
                display: 'inline-flex',
                padding: '0.5rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(59, 130, 246, 0.15)',
                color: '#60a5fa',
                marginBottom: '1rem',
              }}
            >
              <Clock size={24} />
            </div>
            <h3 style={{ margin: '0 0 0.5rem', fontSize: '1.25rem' }}>
              Full Simulation Mock Exam
            </h3>
            <p className="muted" style={{ fontSize: '0.92rem', lineHeight: 1.5, margin: '0 0 1.25rem' }}>
              Simulates official ISACA test parameters. 100 randomized questions,
              strict 240-minute countdown timer, jump navigation, and a comprehensive
              post-exam diagnostic report.
            </p>
            <ul
              style={{
                listStyle: 'none',
                padding: 0,
                margin: '0 0 1.5rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                fontSize: '0.88rem',
                color: '#cbd5e1',
              }}
            >
              <li style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle2 size={16} color="#10b981" /> 100 randomly sampled questions
              </li>
              <li style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle2 size={16} color="#10b981" /> 4-hour official exam time limit
              </li>
              <li style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle2 size={16} color="#10b981" /> Detailed domain analytics & review
              </li>
            </ul>
          </div>
          <button className="primary" onClick={() => nav('/mock')}>
            Begin Simulation <ArrowRight size={16} />
          </button>
        </div>

        <div
          className="card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div
              style={{
                display: 'inline-flex',
                padding: '0.5rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#34d399',
                marginBottom: '1rem',
              }}
            >
              <BookOpen size={24} />
            </div>
            <h3 style={{ margin: '0 0 0.5rem', fontSize: '1.25rem' }}>
              Study & Drill Mode
            </h3>
            <p className="muted" style={{ fontSize: '0.92rem', lineHeight: 1.5, margin: '0 0 1.25rem' }}>
              Untimed question-by-question mastery. Read the prompt, select your
              option, and click Reveal to inspect the exact ISACA reasoning and correct answer.
            </p>
            <ul
              style={{
                listStyle: 'none',
                padding: 0,
                margin: '0 0 1.5rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                fontSize: '0.88rem',
                color: '#cbd5e1',
              }}
            >
              <li style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle2 size={16} color="#10b981" /> Answers masked to avoid spoilers
              </li>
              <li style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle2 size={16} color="#10b981" /> Instant explanation reveal on click
              </li>
              <li style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle2 size={16} color="#10b981" /> Interactive question jump grid
              </li>
            </ul>
          </div>
          <button onClick={() => nav('/study')}>
            Open Study Bank <ArrowRight size={16} />
          </button>
        </div>
      </div>

      {/*
        SECTION 4: Pool breakdown — one card per pool in the active material.
        Each card links to /study/<pool-name>; the pool name goes through
        `encodeURIComponent` because pool names contain spaces (e.g. "Exam Pool A").
      */}
      {/* Pool Breakdown Section */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>
              Practice by Exam Pool
            </h3>
            <p className="muted" style={{ margin: '0.2rem 0 0', fontSize: '0.88rem' }}>
              Drill questions categorized by question set and domain
            </p>
          </div>
          <span className="badge badge-success">
            <Layers size={13} /> {pools.length} Exam Sets Available
          </span>
        </div>

        {loading ? (
          <div className="card text-center muted" style={{ padding: '2rem' }}>
            Loading exam pools…
          </div>
        ) : (
          <div className="pool-grid">
            {pools.map((p) => (
              <Link
                key={p.name}
                to={`/study/${encodeURIComponent(p.name)}`}
                style={{ color: 'inherit' }}
              >
                <div className="pool-card">
                  <div>
                    <div className="row" style={{ marginBottom: '0.75rem' }}>
                      <span className="pool-pill">{p.name}</span>
                      <div className="space" />
                      <span style={{ fontSize: '0.8rem', color: '#60a5fa', fontWeight: 600 }}>
                        Practice →
                      </span>
                    </div>
                    <h3>Exam Set: {p.name}</h3>
                    <div className="count" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <FileText size={15} color="#94a3b8" />
                      <span>{p.count} Questions in this set</span>
                    </div>
                  </div>
                  <div style={{ marginTop: '1.25rem' }}>
                    <div className="progress-bar-bg" style={{ height: '6px' }}>
                      <div className="progress-bar-fill" style={{ width: '100%' }} />
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/*
        SECTION 5: Static exam-strategy tip card. Pure content, no state —
        kept here to avoid proliferating tiny files.
      */}
      {/* CISA Exam Strategy Tips */}
      <div
        className="card"
        style={{
          borderLeft: '4px solid #f59e0b',
          background: 'rgba(245, 158, 11, 0.05)',
        }}
      >
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Award size={22} color="#fbbf24" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <h4 style={{ margin: '0 0 0.35rem', color: '#fef08a' }}>
              ISACA Question Solving Tips
            </h4>
            <p style={{ margin: 0, fontSize: '0.9rem', color: '#cbd5e1', lineHeight: 1.5 }}>
              Remember that CISA questions emphasize terms like <strong>"PRIMARY"</strong>,{' '}
              <strong>"BEST"</strong>, <strong>"FIRST"</strong>, and <strong>"GREATEST"</strong>.
              Always think like an IS Auditor: evaluate business impact, risk assessment, and
              senior management accountability rather than merely technical fix-its.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
