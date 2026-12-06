import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  XCircle,
  Lightbulb,
  Eye,
  Layers,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Award,
  Clock,
  RotateCcw,
} from 'lucide-react';
import { api, AnswerReveal, Question, getMaterial } from '../api';

export default function Study() {
  const { pool } = useParams();
  const poolArg = pool ? decodeURIComponent(pool) : undefined;
  const materialArg = getMaterial() || undefined;
  const [questions, setQuestions] = useState<Question[]>([]);
  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState<Record<number, string>>({});
  const [revealed, setRevealed] = useState<Record<number, AnswerReveal>>({});
  const [flagged, setFlagged] = useState<Record<number, boolean>>({});
  const [filterMode, setFilterMode] = useState<
    'all' | 'correct' | 'missed' | 'flagged' | 'unanswered'
  >('all');
  const [showGrid, setShowGrid] = useState(true);
  const [loading, setLoading] = useState(true);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const hydratedRef = useRef(false);

  // Load questions + server-side progress together
  useEffect(() => {
    hydratedRef.current = false;
    setIdx(0);
    setSelected({});
    setRevealed({});
    setFlagged({});
    setLoading(true);
    setResumeNotice(null);

    Promise.all([
      api.questions(poolArg, materialArg),
      api.getProgress(materialArg, poolArg).catch(() => null),
    ])
      .then(async ([qr, prog]) => {
        setQuestions(qr.questions);
        if (prog) {
          const toNumKeys = (o: Record<string, any>) =>
            Object.fromEntries(Object.entries(o).map(([k, v]) => [Number(k), v]));
          setSelected(toNumKeys(prog.answers));
          setFlagged(toNumKeys(prog.flagged));
          const safeIdx = Math.min(prog.last_index, Math.max(0, qr.questions.length - 1));
          setIdx(safeIdx);
          const revealedIds = Object.keys(prog.revealed || {}).map(Number);
          if (revealedIds.length) {
            const fetched = await Promise.all(
              revealedIds.map((id) => api.reveal(id).catch(() => null))
            );
            const r: Record<number, AnswerReveal> = {};
            for (const f of fetched) if (f) r[f.id] = f;
            setRevealed(r);
          }
          if (prog.updated_at) {
            setResumeNotice(`Resumed where you left off — question ${safeIdx + 1}`);
            setTimeout(() => setResumeNotice(null), 4000);
          }
        }
      })
      .finally(() => {
        setLoading(false);
        hydratedRef.current = true;
      });
  }, [poolArg]);

  // Debounced server-side autosave of progress
  useEffect(() => {
    if (!hydratedRef.current) return;
    const t = setTimeout(() => {
      const revealedMap: Record<string, boolean> = {};
      for (const id of Object.keys(revealed)) revealedMap[id] = true;
      api
        .saveProgress(materialArg, poolArg, {
          last_index: idx,
          answers: selected as any,
          revealed: revealedMap,
          flagged: flagged as any,
        })
        .catch(() => {
          /* non-fatal */
        });
    }, 600);
    return () => clearTimeout(t);
  }, [idx, selected, revealed, flagged, poolArg, materialArg]);

  // Performance tracking statistics
  const stats = useMemo(() => {
    let correct = 0;
    let missed = 0;
    let pending = 0;

    for (const q of questions) {
      const pick = selected[q.id];
      const rev = revealed[q.id];
      if (pick && rev) {
        if (pick === rev.answer) {
          correct++;
        } else {
          missed++;
        }
      } else if (pick) {
        pending++;
      }
    }

    const evaluated = correct + missed;
    const accuracy = evaluated > 0 ? Math.round((correct / evaluated) * 100) : 0;
    const answeredTotal = Object.keys(selected).length;

    return {
      correct,
      missed,
      pending,
      evaluated,
      accuracy,
      answeredTotal,
    };
  }, [questions, selected, revealed]);

  // Filtered questions subset
  const filteredQuestions = useMemo(() => {
    if (filterMode === 'correct') {
      return questions.filter((q) => {
        const pick = selected[q.id];
        const rev = revealed[q.id];
        return pick && rev && pick === rev.answer;
      });
    }
    if (filterMode === 'missed') {
      return questions.filter((q) => {
        const pick = selected[q.id];
        const rev = revealed[q.id];
        return pick && rev && pick !== rev.answer;
      });
    }
    if (filterMode === 'flagged') {
      return questions.filter((q) => flagged[q.id]);
    }
    if (filterMode === 'unanswered') {
      return questions.filter((q) => !selected[q.id]);
    }
    return questions;
  }, [questions, filterMode, flagged, selected, revealed]);

  const currentQ = filteredQuestions[idx] || questions[0];

  const toggleFlag = useCallback((id: number) => {
    setFlagged((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const choose = useCallback(
    (letter: string) => {
      if (!currentQ || revealed[currentQ.id]) return;
      setSelected((prev) => ({ ...prev, [currentQ.id]: letter }));
    },
    [currentQ, revealed]
  );

  const doReveal = useCallback(async () => {
    if (!currentQ || revealed[currentQ.id]) return;
    const r = await api.reveal(currentQ.id);
    setRevealed((prev) => ({ ...prev, [currentQ.id]: r }));
  }, [currentQ, revealed]);

  const next = useCallback(() => {
    if (idx < filteredQuestions.length - 1) {
      setIdx((i) => i + 1);
    }
  }, [idx, filteredQuestions.length]);

  const prev = useCallback(() => {
    if (idx > 0) {
      setIdx((i) => i - 1);
    }
  }, [idx]);

  // Touch swipe handling for mobile phone interaction
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    const deltaY = e.changedTouches[0].clientY - touchStartY.current;

    // Trigger only if horizontal movement is dominant and > 50px
    if (Math.abs(deltaX) > 50 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
      if (deltaX < 0) {
        next();
      } else {
        prev();
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  // Keyboard navigation
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;

      const key = e.key.toUpperCase();
      if (['A', 'B', 'C', 'D'].includes(key)) {
        choose(key);
      } else if (['1', '2', '3', '4'].includes(key)) {
        const letters = ['A', 'B', 'C', 'D'];
        choose(letters[parseInt(key, 10) - 1]);
      } else if (e.key === 'ArrowRight') {
        next();
      } else if (e.key === 'ArrowLeft') {
        prev();
      } else if (e.key === 'f' || e.key === 'F') {
        if (currentQ) toggleFlag(currentQ.id);
      } else if (e.key === ' ' || e.key === 'Enter') {
        if (currentQ && selected[currentQ.id] && !revealed[currentQ.id]) {
          e.preventDefault();
          doReveal();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [choose, next, prev, currentQ, selected, revealed, toggleFlag, doReveal]);

  if (loading) {
    return (
      <div className="card text-center" style={{ padding: '3rem' }}>
        <p className="muted">Loading question bank…</p>
      </div>
    );
  }

  if (!questions.length) {
    return (
      <div className="card text-center" style={{ padding: '2rem' }}>
        <h3>No questions found</h3>
        <p className="muted">Please check your backend question database.</p>
        <Link to="/"><button className="primary">Back to Home</button></Link>
      </div>
    );
  }

  if (!filteredQuestions.length) {
    let emptyMsg = 'All questions have been answered.';
    if (filterMode === 'flagged') {
      emptyMsg = "You haven't bookmarked any questions yet. Click the bookmark icon on any question to add it here.";
    } else if (filterMode === 'correct') {
      emptyMsg = "No questions have been answered correctly yet. Answer questions and click 'Reveal' to evaluate them.";
    } else if (filterMode === 'missed') {
      emptyMsg =
        stats.correct > 0
          ? 'Awesome job! You have not missed any revealed questions so far.'
          : "No missed questions yet. Answer questions and click 'Reveal' to check your work.";
    }

    return (
      <div className="card text-center" style={{ padding: '2.5rem' }}>
        <HelpCircle size={36} color="#94a3b8" style={{ marginBottom: '0.75rem' }} />
        <h3>No questions match this filter</h3>
        <p className="muted" style={{ marginBottom: '1.25rem' }}>
          {emptyMsg}
        </p>
        <button
          className="primary"
          onClick={() => {
            setFilterMode('all');
            setIdx(0);
          }}
        >
          Show All Questions
        </button>
      </div>
    );
  }

  const q = currentQ;
  const letters = Object.keys(q.options).sort();
  const reveal = revealed[q.id];
  const picked = selected[q.id];
  const isFlagged = !!flagged[q.id];
  const isCorrect = reveal && picked === reveal.answer;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {resumeNotice && (
        <div
          style={{
            padding: '0.6rem 1rem',
            background: 'rgba(37, 99, 235, 0.15)',
            border: '1px solid rgba(59, 130, 246, 0.35)',
            borderRadius: 8,
            color: '#93c5fd',
            fontSize: '0.9rem',
          }}
        >
          ⏮ {resumeNotice}
        </div>
      )}

      {/* Top Filter, Stats and Live Tracker Header */}
      <div className="card" style={{ padding: '1.15rem 1.25rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div className="row">
            <span className="pool-pill">{q.pool}</span>
            <span className="q-counter">
              Question <strong>{idx + 1}</strong> of <strong>{filteredQuestions.length}</strong>
              {q.pdf_number ? ` · Source PDF #${q.pdf_number}` : ''}
            </span>
          </div>

          <div className="row" style={{ flexWrap: 'wrap' }}>
            {/* Filter Pills with Live Counts */}
            <div
              className="scroll-tabs"
              style={{
                background: 'var(--bg-surface-elevated)',
                borderRadius: 'var(--radius-md)',
                padding: '2px',
                border: '1px solid var(--border-subtle)',
                gap: '4px',
              }}
            >
              <button
                className={`ghost ${filterMode === 'all' ? 'primary' : ''}`}
                style={{ padding: '0.35rem 0.75rem', fontSize: '0.82rem', borderRadius: 'var(--radius-sm)' }}
                onClick={() => {
                  setFilterMode('all');
                  setIdx(0);
                }}
              >
                All ({questions.length})
              </button>
              <button
                className={`ghost ${filterMode === 'correct' ? 'primary' : ''}`}
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.82rem',
                  borderRadius: 'var(--radius-sm)',
                  color: filterMode === 'correct' ? '#ffffff' : '#34d399',
                }}
                onClick={() => {
                  setFilterMode('correct');
                  setIdx(0);
                }}
              >
                <CheckCircle2 size={13} color={filterMode === 'correct' ? '#ffffff' : '#10b981'} />
                Correct ({stats.correct})
              </button>
              <button
                className={`ghost ${filterMode === 'missed' ? 'primary' : ''}`}
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.82rem',
                  borderRadius: 'var(--radius-sm)',
                  color: filterMode === 'missed' ? '#ffffff' : '#f87171',
                }}
                onClick={() => {
                  setFilterMode('missed');
                  setIdx(0);
                }}
              >
                <XCircle size={13} color={filterMode === 'missed' ? '#ffffff' : '#ef4444'} />
                Missed ({stats.missed})
              </button>
              <button
                className={`ghost ${filterMode === 'flagged' ? 'primary' : ''}`}
                style={{ padding: '0.35rem 0.75rem', fontSize: '0.82rem', borderRadius: 'var(--radius-sm)' }}
                onClick={() => {
                  setFilterMode('flagged');
                  setIdx(0);
                }}
              >
                <Bookmark size={13} color="#f59e0b" />
                Bookmarked ({Object.values(flagged).filter(Boolean).length})
              </button>
              <button
                className={`ghost ${filterMode === 'unanswered' ? 'primary' : ''}`}
                style={{ padding: '0.35rem 0.75rem', fontSize: '0.82rem', borderRadius: 'var(--radius-sm)' }}
                onClick={() => {
                  setFilterMode('unanswered');
                  setIdx(0);
                }}
              >
                Unanswered ({questions.length - stats.answeredTotal})
              </button>
            </div>

            {/* Bookmark button */}
            <button
              onClick={() => toggleFlag(q.id)}
              style={{
                borderColor: isFlagged ? '#f59e0b' : 'var(--border-medium)',
                background: isFlagged ? 'rgba(245, 158, 11, 0.15)' : 'var(--bg-surface-elevated)',
                color: isFlagged ? '#fbbf24' : 'var(--text-muted)',
              }}
              title="Bookmark for review (Shortcut: F)"
            >
              <Bookmark size={15} fill={isFlagged ? '#fbbf24' : 'none'} />
              <span>{isFlagged ? 'Bookmarked' : 'Bookmark'}</span>
            </button>
          </div>
        </div>

        {/* Live Answer Performance Tracker Bar */}
        <div className="study-tracker">
          <div className="tracker-stats">
            <div className="tracker-item answered">
              <CheckCircle2 size={16} />
              <span>Answered:</span>
              <span className="val">
                {stats.answeredTotal} <span className="muted" style={{ fontWeight: 400, fontSize: '0.82rem' }}>/ {questions.length}</span>
              </span>
            </div>

            <div className="tracker-item correct">
              <CheckCircle2 size={16} color="#10b981" />
              <span>Correct:</span>
              <span className="val">{stats.correct}</span>
            </div>

            <div className="tracker-item missed">
              <XCircle size={16} color="#ef4444" />
              <span>Missed:</span>
              <span className="val">{stats.missed}</span>
            </div>

            {stats.evaluated > 0 && (
              <div className="tracker-item accuracy">
                <Award size={16} color={stats.accuracy >= 70 ? '#34d399' : '#fbbf24'} />
                <span>Accuracy:</span>
                <span
                  className="val"
                  style={{
                    color:
                      stats.accuracy >= 70
                        ? '#34d399'
                        : stats.accuracy >= 50
                        ? '#fbbf24'
                        : '#f87171',
                  }}
                >
                  {stats.accuracy}%
                </span>
              </div>
            )}
          </div>

          {/* Segmented Progress Distribution Bar */}
          <div className="segmented-progress-bar">
            <div
              className="seg-correct"
              style={{ width: `${(stats.correct / questions.length) * 100}%` }}
              title={`${stats.correct} Correct (${Math.round((stats.correct / questions.length) * 100)}%)`}
            />
            <div
              className="seg-missed"
              style={{ width: `${(stats.missed / questions.length) * 100}%` }}
              title={`${stats.missed} Missed (${Math.round((stats.missed / questions.length) * 100)}%)`}
            />
            <div
              className="seg-pending"
              style={{ width: `${(stats.pending / questions.length) * 100}%` }}
              title={`${stats.pending} Attempted without reveal`}
            />
          </div>
        </div>
      </div>

      {/* Main Question Card with Mobile Swipe Support */}
      <div
        className="card"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 className="question-text" style={{ margin: '0.25rem 0 1.25rem' }}>
            {q.question}
          </h3>

          {reveal && (
            <span
              className={`badge ${isCorrect ? 'badge-success' : 'badge-danger'}`}
              style={{ flexShrink: 0, marginLeft: '1rem' }}
            >
              {isCorrect ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
              {isCorrect ? 'Correct' : 'Missed'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {letters.map((L) => {
            let cls = 'option';
            if (reveal) {
              if (L === reveal.answer) cls += ' correct';
              else if (L === picked) cls += ' wrong';
            } else if (picked === L) {
              cls += ' selected';
            }

            return (
              <div
                key={L}
                className={cls}
                onClick={() => choose(L)}
                role="button"
                tabIndex={0}
              >
                <span className="option-badge">{L}</span>
                <span className="option-text">{q.options[L]}</span>
                {reveal && L === reveal.answer && (
                  <CheckCircle2 size={20} color="#10b981" style={{ flexShrink: 0, marginTop: '2px' }} />
                )}
                {reveal && L === picked && L !== reveal.answer && (
                  <XCircle size={20} color="#ef4444" style={{ flexShrink: 0, marginTop: '2px' }} />
                )}
              </div>
            );
          })}
        </div>

        {/* Action Controls */}
        <div className="q-nav">
          <div className="row">
            <button onClick={prev} disabled={idx === 0} title="Previous question (←)">
              <ArrowLeft size={16} /> Prev
            </button>
            <button
              onClick={next}
              disabled={idx === filteredQuestions.length - 1}
              title="Next question (→)"
            >
              Next <ArrowRight size={16} />
            </button>
          </div>

          <div className="row">
            {!reveal ? (
              <button
                className="primary"
                onClick={doReveal}
                disabled={!picked}
                style={{ padding: '0.65rem 1.4rem' }}
              >
                <Eye size={17} />
                <span>Reveal Answer & Explanation</span>
              </button>
            ) : (
              <button
                className="primary"
                onClick={next}
                disabled={idx === filteredQuestions.length - 1}
              >
                <span>Continue to Next</span>
                <ArrowRight size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Explanation Card */}
        {reveal && (
          <div className={`explanation ${isCorrect ? 'correct-box' : 'wrong-box'}`}>
            <div className="label">
              <Lightbulb size={17} />
              <span>
                {isCorrect
                  ? 'Correct Choice: ' + reveal.answer
                  : `Official Answer: ${reveal.answer} (Your pick: ${picked || 'None'})`}
              </span>
            </div>
            <p style={{ margin: '0.6rem 0 0', color: '#e2e8f0', fontSize: '0.98rem' }}>
              {reveal.explanation || 'No detailed explanation provided in source PDF.'}
            </p>
          </div>
        )}

        <div className="swipe-hint">
          <span>👈 Swipe left for Next · Swipe right for Prev 👉</span>
        </div>
      </div>

      {/* Jump Grid / Question Navigator Map */}
      <div className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            cursor: 'pointer',
          }}
          onClick={() => setShowGrid(!showGrid)}
        >
          <div className="row">
            <Layers size={17} color="#94a3b8" />
            <h4 style={{ margin: 0, fontSize: '0.95rem' }}>
              Question Map ({stats.answeredTotal} / {questions.length} answered · {stats.correct} correct · {stats.missed} missed)
            </h4>
          </div>
          <button className="ghost" style={{ padding: '0.2rem 0.5rem' }}>
            {showGrid ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>

        {showGrid && (
          <>
            {/* Visual Legend */}
            <div className="jump-grid-legend">
              <div className="legend-chip">
                <span className="legend-box correct" />
                <span>Correct ({stats.correct})</span>
              </div>
              <div className="legend-chip">
                <span className="legend-box missed" />
                <span>Missed ({stats.missed})</span>
              </div>
              <div className="legend-chip">
                <span className="legend-box answered" />
                <span>Attempted ({stats.pending})</span>
              </div>
              <div className="legend-chip">
                <span className="legend-box unanswered" />
                <span>Unanswered</span>
              </div>
              <div className="legend-chip">
                <span className="legend-box flagged" />
                <span>Bookmarked ({Object.values(flagged).filter(Boolean).length})</span>
              </div>
              <div className="legend-chip">
                <span className="legend-box current" />
                <span>Current</span>
              </div>
            </div>

            {/* Number Boxes Grid */}
            <div className="jump-grid">
              {filteredQuestions.map((qq, i) => {
                const pick = selected[qq.id];
                const rev = revealed[qq.id];
                let stateCls = '';
                let statusLabel = 'Unanswered';

                if (pick && rev) {
                  if (pick === rev.answer) {
                    stateCls = 'correct';
                    statusLabel = '✓ Correct';
                  } else {
                    stateCls = 'missed';
                    statusLabel = `✗ Missed (Picked ${pick}, Official: ${rev.answer})`;
                  }
                } else if (pick) {
                  stateCls = 'answered';
                  statusLabel = `Attempted (Picked ${pick}, unrevealed)`;
                }

                if (flagged[qq.id]) stateCls += ' flagged';
                if (i === idx) stateCls += ' current';

                // Real 1-based question number in full bank
                const originalNum = questions.findIndex((q) => q.id === qq.id) + 1 || (i + 1);

                return (
                  <button
                    key={qq.id}
                    className={stateCls.trim()}
                    onClick={() => setIdx(i)}
                    title={`Question #${originalNum} · ${statusLabel}`}
                  >
                    {originalNum}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Keyboard Shortcuts Hint Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: '1.5rem',
          fontSize: '0.78rem',
          color: 'var(--text-dim)',
          flexWrap: 'wrap',
        }}
      >
        <span>
          <kbd style={{ background: '#1e293b', padding: '2px 6px', borderRadius: '4px', border: '1px solid #334155' }}>A/B/C/D</kbd> Select Option
        </span>
        <span>
          <kbd style={{ background: '#1e293b', padding: '2px 6px', borderRadius: '4px', border: '1px solid #334155' }}>Space/Enter</kbd> Reveal Answer
        </span>
        <span>
          <kbd style={{ background: '#1e293b', padding: '2px 6px', borderRadius: '4px', border: '1px solid #334155' }}>← / →</kbd> Previous / Next
        </span>
        <span>
          <kbd style={{ background: '#1e293b', padding: '2px 6px', borderRadius: '4px', border: '1px solid #334155' }}>F</kbd> Bookmark
        </span>
      </div>
    </div>
  );
}
