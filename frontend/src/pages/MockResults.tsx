import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  AlertCircle,
  CheckCircle2,
  XCircle,
  RotateCcw,
  BookOpen,
  Filter,
  Lightbulb,
  Clock,
  Bookmark,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { GradeResult } from '../api';

function formatDuration(sec: number) {
  if (!sec || sec < 0) return 'N/A';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
}

export default function MockResults() {
  const [data, setData] = useState<{
    grade: GradeResult;
    auto: boolean;
    timeSpent?: number;
    flaggedIds?: string[];
  } | null>(null);

  const [filter, setFilter] = useState<'all' | 'wrong' | 'flagged'>('wrong');
  const [expandedExplanations, setExpandedExplanations] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const raw = sessionStorage.getItem('mockResult');
    if (raw) {
      const parsed = JSON.parse(raw);
      setData(parsed);

      // Trigger celebratory confetti if passed!
      if (parsed.grade && parsed.grade.score_pct >= 70) {
        try {
          confetti({
            particleCount: 80,
            spread: 70,
            origin: { y: 0.6 },
          });
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const flaggedSet = useMemo(() => {
    return new Set(data?.flaggedIds?.map(Number) || []);
  }, [data]);

  if (!data) {
    return (
      <div className="card text-center" style={{ padding: '3rem' }}>
        <h3>No Exam Session Found</h3>
        <p className="muted" style={{ margin: '0 0 1.5rem' }}>
          Take a mock exam to generate performance results and analysis.
        </p>
        <Link to="/mock">
          <button className="primary">Start a New Mock Exam</button>
        </Link>
      </div>
    );
  }

  const { grade, auto, timeSpent } = data;
  const isPass = grade.score_pct >= 70; // 450/800 scaled proxy
  const unansweredCount = grade.total - grade.results.filter((r) => r.your_answer).length;
  const incorrectCount = grade.total - grade.correct;

  // Domain pool analytics
  const byPool: Record<string, { total: number; correct: number }> = {};
  for (const r of grade.results) {
    byPool[r.pool] ??= { total: 0, correct: 0 };
    byPool[r.pool].total++;
    if (r.is_correct) byPool[r.pool].correct++;
  }

  // Filtered review list
  const filteredResults = grade.results.filter((r) => {
    if (filter === 'wrong') return !r.is_correct;
    if (filter === 'flagged') return flaggedSet.has(r.id);
    return true;
  });

  const toggleExpand = (id: number) => {
    setExpandedExplanations((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Hero Score Diagnostic */}
      <div className="score-hero">
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            padding: '0.35rem 0.9rem',
            borderRadius: 'var(--radius-full)',
            background: isPass ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
            border: `1px solid ${isPass ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
            color: isPass ? '#34d399' : '#f87171',
            fontSize: '0.88rem',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
          }}
        >
          {isPass ? <Award size={18} /> : <AlertCircle size={18} />}
          <span>{isPass ? 'Simulated Result: PASS' : 'Simulated Result: NEEDS STUDY'}</span>
        </div>

        <div className={`score-big ${isPass ? 'score-pass' : 'score-fail'}`}>
          {grade.score_pct}%
        </div>

        <p style={{ margin: '0 0 0.5rem', color: '#cbd5e1', fontSize: '1.1rem', fontWeight: 600 }}>
          {grade.correct} out of {grade.total} questions answered correctly
          {auto && <span className="muted"> (auto-submitted upon timer expiration)</span>}
        </p>

        <p className="muted" style={{ margin: '0 auto', maxWidth: '580px', fontSize: '0.85rem' }}>
          *ISACA uses a scaled score model where 450/800 is the minimum passing grade.
          A 70% raw score serves as a strong target during practice.
        </p>

        {/* Statistics Tiles */}
        <div className="stat-grid" style={{ maxWidth: '680px', margin: '2rem auto 0' }}>
          <div className="stat-box">
            <div className="num" style={{ color: '#34d399' }}>{grade.correct}</div>
            <div className="lbl">Correct</div>
          </div>
          <div className="stat-box">
            <div className="num" style={{ color: '#f87171' }}>{incorrectCount}</div>
            <div className="lbl">Incorrect</div>
          </div>
          <div className="stat-box">
            <div className="num" style={{ color: '#94a3b8' }}>{unansweredCount}</div>
            <div className="lbl">Unanswered</div>
          </div>
          <div className="stat-box">
            <div className="num" style={{ color: '#38bdf8' }}>
              {formatDuration(timeSpent || 0)}
            </div>
            <div className="lbl">Time Elapsed</div>
          </div>
        </div>
      </div>

      {/* Domain Breakdown */}
      <div className="card">
        <h3 style={{ margin: '0 0 1.25rem', fontSize: '1.15rem' }}>
          Domain Pool Performance Breakdown
        </h3>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {Object.entries(byPool).map(([pool, s]) => {
            const pct = Math.round((100 * s.correct) / s.total);
            const poolPass = pct >= 70;
            return (
              <div key={pool}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <div className="row">
                    <span className="pool-pill">{pool}</span>
                    <span style={{ fontSize: '0.9rem', color: '#cbd5e1' }}>
                      {s.correct} / {s.total} questions
                    </span>
                  </div>
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontWeight: 700,
                      fontSize: '0.95rem',
                      color: poolPass ? '#34d399' : '#f87171',
                    }}
                  >
                    {pct}%
                  </span>
                </div>
                <div className="progress-bar-bg" style={{ height: '7px' }}>
                  <div
                    className="progress-bar-fill"
                    style={{
                      width: `${pct}%`,
                      background: poolPass
                        ? 'linear-gradient(90deg, #10b981, #34d399)'
                        : 'linear-gradient(90deg, #ef4444, #f87171)',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Question Results Navigator Map */}
      <div className="card">
        <div className="row" style={{ marginBottom: '0.5rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.1rem' }}>
            Exam Score Map ({grade.correct} Correct · {incorrectCount} Missed)
          </h3>
        </div>

        <div className="jump-grid-legend">
          <div className="legend-chip">
            <span className="legend-box correct" />
            <span>Correct ({grade.correct})</span>
          </div>
          <div className="legend-chip">
            <span className="legend-box missed" />
            <span>Missed / Incorrect ({incorrectCount})</span>
          </div>
          <div className="legend-chip">
            <span className="legend-box flagged" />
            <span>Flagged ({flaggedSet.size})</span>
          </div>
        </div>

        <div className="jump-grid" style={{ marginTop: '0.85rem' }}>
          {grade.results.map((r, i) => {
            const isFlagged = flaggedSet.has(r.id);
            const cls = (r.is_correct ? 'correct' : 'missed') + (isFlagged ? ' flagged' : '');

            return (
              <button
                key={r.id}
                className={cls}
                onClick={() => {
                  setFilter('all');
                  setTimeout(() => {
                    document.getElementById(`review-q-${r.id}`)?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'center',
                    });
                  }, 50);
                }}
                title={`Q${i + 1} (${r.is_correct ? 'Correct' : 'Missed'}) · Click to view`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>

      {/* Questions Review Filter Header */}
      <div className="card" style={{ padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
          <div className="row">
            <h3 style={{ margin: 0, fontSize: '1.1rem' }}>Detailed Answer Review</h3>
            <span className="muted" style={{ fontSize: '0.85rem' }}>
              Showing {filteredResults.length} questions
            </span>
          </div>

          <div style={{ display: 'flex', background: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-md)', padding: '2px', border: '1px solid var(--border-subtle)' }}>
            <button
              className={`ghost ${filter === 'wrong' ? 'primary' : ''}`}
              style={{ padding: '0.4rem 0.85rem', fontSize: '0.82rem' }}
              onClick={() => setFilter('wrong')}
            >
              <XCircle size={14} color="#f87171" />
              <span>Incorrect Only ({incorrectCount})</span>
            </button>
            <button
              className={`ghost ${filter === 'flagged' ? 'primary' : ''}`}
              style={{ padding: '0.4rem 0.85rem', fontSize: '0.82rem' }}
              onClick={() => setFilter('flagged')}
            >
              <Bookmark size={14} color="#fbbf24" />
              <span>Flagged ({flaggedSet.size})</span>
            </button>
            <button
              className={`ghost ${filter === 'all' ? 'primary' : ''}`}
              style={{ padding: '0.4rem 0.85rem', fontSize: '0.82rem' }}
              onClick={() => setFilter('all')}
            >
              <span>All Questions ({grade.total})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Question Review Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {filteredResults.map((r, i) => {
          const isFlagged = flaggedSet.has(r.id);
          const isExpanded = expandedExplanations[r.id] ?? true; // default expanded

          return (
            <div
              key={r.id}
              id={`review-q-${r.id}`}
              className="card"
              style={{
                borderColor: r.is_correct ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <div className="row">
                  <span className="pool-pill">{r.pool}</span>
                  <span className="q-counter">Q#{r.id}</span>
                  <span
                    className={`badge ${r.is_correct ? 'badge-success' : 'badge-danger'}`}
                  >
                    {r.is_correct ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                    {r.is_correct ? 'Correct' : r.your_answer ? 'Incorrect' : 'Unanswered'}
                  </span>
                  {isFlagged && (
                    <span className="badge badge-warning">
                      <Bookmark size={12} fill="#fbbf24" /> Flagged
                    </span>
                  )}
                </div>

                <button
                  className="ghost"
                  onClick={() => toggleExpand(r.id)}
                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.8rem' }}
                >
                  {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
              </div>

              <h4 style={{ margin: '0.75rem 0 1rem', fontSize: '1.05rem', lineHeight: 1.5, color: '#f8fafc' }}>
                {r.question}
              </h4>

              {/* Options */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1rem' }}>
                {Object.keys(r.options)
                  .sort()
                  .map((L) => {
                    let cls = 'option';
                    if (L === r.correct_answer) cls += ' correct';
                    else if (L === r.your_answer) cls += ' wrong';

                    return (
                      <div key={L} className={cls}>
                        <span className="option-badge">{L}</span>
                        <span className="option-text">{r.options[L]}</span>
                        {L === r.correct_answer && (
                          <span className="badge badge-success" style={{ marginLeft: 'auto', flexShrink: 0 }}>
                            Official Answer
                          </span>
                        )}
                        {L === r.your_answer && L !== r.correct_answer && (
                          <span className="badge badge-danger" style={{ marginLeft: 'auto', flexShrink: 0 }}>
                            Your Choice
                          </span>
                        )}
                      </div>
                    );
                  })}
              </div>

              {/* Explanation section */}
              {isExpanded && r.explanation && (
                <div className={`explanation ${r.is_correct ? 'correct-box' : 'wrong-box'}`}>
                  <div className="label">
                    <Lightbulb size={16} />
                    <span>ISACA Rationale & Explanation</span>
                  </div>
                  <p style={{ margin: '0.4rem 0 0', color: '#cbd5e1', fontSize: '0.92rem' }}>
                    {r.explanation}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Sticky Action Bar */}
      <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'center' }}>
        <Link to="/mock">
          <button className="primary" style={{ padding: '0.75rem 1.75rem' }}>
            <RotateCcw size={16} /> Start Another Mock Exam
          </button>
        </Link>
        <Link to="/study">
          <button style={{ padding: '0.75rem 1.75rem' }}>
            <BookOpen size={16} /> Continue Study Mode
          </button>
        </Link>
      </div>
    </div>
  );
}
