import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Clock,
  Bookmark,
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  Play,
  Pause,
  Send,
  Layers,
  Shield,
  HelpCircle,
  CheckCircle2,
} from 'lucide-react';
import { api, MockExam, getMaterial } from '../api';

function formatTimer(totalSec: number) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function Mock() {
  const [exam, setExam] = useState<MockExam | null>(null);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [flagged, setFlagged] = useState<Record<number, boolean>>({});
  const [remaining, setRemaining] = useState(0);
  const [starting, setStarting] = useState(false);
  const [paused, setPaused] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const nav = useNavigate();
  const submittedRef = useRef(false);

  // Timer countdown
  useEffect(() => {
    if (!exam || paused) return;

    const t = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          clearInterval(t);
          submitExam(true);
          return 0;
        }
        return r - 1;
      });
    }, 1000);

    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam, paused]);

  async function startExam() {
    setStarting(true);
    try {
      const e = await api.startMock(100, getMaterial() || undefined);
      setExam(e);
      setIdx(0);
      setAnswers({});
      setFlagged({});
      setRemaining(e.duration_seconds || 14400); // 240 mins default
    } finally {
      setStarting(false);
    }
  }

  const submitExam = useCallback(
    async (auto = false) => {
      if (submittedRef.current || !exam) return;
      submittedRef.current = true;
      setSubmitting(true);
      try {
        const r = await api.grade(answers);
        sessionStorage.setItem(
          'mockResult',
          JSON.stringify({
            grade: r,
            auto,
            timeSpent: exam.duration_seconds - remaining,
            flaggedIds: Object.keys(flagged).filter((k) => flagged[Number(k)]),
          })
        );
        nav('/mock/results');
      } finally {
        setSubmitting(false);
      }
    },
    [answers, exam, flagged, nav, remaining]
  );

  const chooseOption = useCallback(
    (letter: string) => {
      if (!exam) return;
      const q = exam.questions[idx];
      setAnswers((prev) => ({ ...prev, [q.id]: letter }));
    },
    [exam, idx]
  );

  const toggleFlag = useCallback(() => {
    if (!exam) return;
    const q = exam.questions[idx];
    setFlagged((prev) => ({ ...prev, [q.id]: !prev[q.id] }));
  }, [exam, idx]);

  // Keyboard navigation
  useEffect(() => {
    if (!exam || paused || confirmSubmit) return;

    function onKeyDown(e: KeyboardEvent) {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;

      const key = e.key.toUpperCase();
      if (['A', 'B', 'C', 'D'].includes(key)) {
        chooseOption(key);
      } else if (['1', '2', '3', '4'].includes(key)) {
        const letters = ['A', 'B', 'C', 'D'];
        chooseOption(letters[parseInt(key, 10) - 1]);
      } else if (e.key === 'ArrowRight') {
        if (exam && idx < exam.questions.length - 1) setIdx((i) => i + 1);
      } else if (e.key === 'ArrowLeft') {
        if (idx > 0) setIdx((i) => i - 1);
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFlag();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exam, idx, paused, confirmSubmit, chooseOption, toggleFlag]);

  // Touch swipe handling for mobile phones
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null || !exam) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    const deltaY = e.changedTouches[0].clientY - touchStartY.current;

    if (Math.abs(deltaX) > 50 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
      if (deltaX < 0 && idx < exam.questions.length - 1) {
        setIdx((i) => i + 1);
      } else if (deltaX > 0 && idx > 0) {
        setIdx((i) => i - 1);
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  // Pre-exam instruction screen
  if (!exam) {
    return (
      <div style={{ maxWidth: '820px', margin: '0 auto' }}>
        <div className="card" style={{ padding: '2.5rem 2rem' }}>
          <div className="row" style={{ marginBottom: '1.25rem' }}>
            <div
              style={{
                width: '46px',
                height: '46px',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(59, 130, 246, 0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#60a5fa',
              }}
            >
              <Shield size={26} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>
                CISA Official Simulation Mock Exam
              </h2>
              <span className="muted" style={{ fontSize: '0.9rem' }}>
                Full Standardized ISACA Testing Simulation
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '1rem',
              margin: '1.75rem 0',
            }}
          >
            <div className="stat-box">
              <div className="num" style={{ color: '#60a5fa' }}>100</div>
              <div className="lbl">Exam Questions</div>
            </div>
            <div className="stat-box">
              <div className="num" style={{ color: '#38bdf8' }}>4 Hours</div>
              <div className="lbl">240 Minutes Allotted</div>
            </div>
            <div className="stat-box">
              <div className="num" style={{ color: '#34d399' }}>70% / 450</div>
              <div className="lbl">Pass Benchmark</div>
            </div>
          </div>

          <div
            style={{
              background: 'var(--bg-surface-elevated)',
              padding: '1.25rem 1.5rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              marginBottom: '2rem',
              fontSize: '0.92rem',
              lineHeight: 1.6,
              color: '#cbd5e1',
            }}
          >
            <h4 style={{ margin: '0 0 0.5rem', color: '#f8fafc' }}>Examination Guidelines:</h4>
            <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
              <li>Questions are sampled randomly from all exam domains.</li>
              <li>You may jump back and forth between questions and adjust answers anytime.</li>
              <li>Use the <strong>Bookmark (F)</strong> button to flag questions for final review before submission.</li>
              <li>When the timer reaches 00:00:00, your exam will automatically submit and score.</li>
              <li>Explanations will not be revealed until the entire exam is completed and submitted.</li>
            </ul>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button
              className="primary"
              style={{ padding: '0.85rem 2.5rem', fontSize: '1.05rem', fontWeight: 600 }}
              onClick={startExam}
              disabled={starting}
            >
              <Play size={18} />
              <span>{starting ? 'Generating 100-Question Exam…' : 'Start Mock Exam Now'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const q = exam.questions[idx];
  const letters = Object.keys(q.options).sort();
  const picked = answers[q.id];
  const isFlagged = !!flagged[q.id];
  const answeredCount = Object.keys(answers).length;
  const unansweredCount = exam.questions.length - answeredCount;

  const timerClass =
    remaining < 300
      ? 'timer danger'
      : remaining < 1800
      ? 'timer warn'
      : 'timer';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Sticky Testing Topbar */}
      <div
        className="card"
        style={{
          position: 'sticky',
          top: '0.5rem',
          zIndex: 40,
          padding: '0.85rem 1.25rem',
          backdropFilter: 'blur(12px)',
          borderColor: 'var(--border-medium)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          {/* Timer Display */}
          <div className="row">
            <div className="timer-container">
              <Clock size={18} color="#38bdf8" />
              <div className={timerClass}>{formatTimer(remaining)}</div>
            </div>
            <button
              className="ghost"
              onClick={() => setPaused(!paused)}
              style={{ fontSize: '0.85rem', padding: '0.45rem 0.75rem' }}
              title={paused ? 'Resume exam' : 'Pause exam'}
            >
              {paused ? <Play size={15} /> : <Pause size={15} />}
              <span>{paused ? 'Resume' : 'Pause'}</span>
            </button>
          </div>

          {/* Progress stats */}
          <div className="row">
            <span className="muted" style={{ fontSize: '0.9rem' }}>
              Progress: <strong>{answeredCount}</strong> / {exam.questions.length} answered
            </span>
            <button
              className="danger"
              style={{ padding: '0.5rem 1.15rem' }}
              onClick={() => setConfirmSubmit(true)}
            >
              <Send size={15} />
              <span>Submit Exam</span>
            </button>
          </div>
        </div>

        {/* Linear progress bar */}
        <div className="progress-bar-bg" style={{ marginTop: '0.65rem' }}>
          <div
            className="progress-bar-fill"
            style={{ width: `${Math.round((answeredCount / exam.questions.length) * 100)}%` }}
          />
        </div>
      </div>

      {/* Main Question Card with Mobile Swipe Support */}
      <div
        className="card"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="row">
            <span className="pool-pill">{q.pool}</span>
            <span className="q-counter">
              Question <strong>{idx + 1}</strong> of <strong>{exam.questions.length}</strong>
            </span>
          </div>

          <button
            onClick={toggleFlag}
            style={{
              borderColor: isFlagged ? '#f59e0b' : 'var(--border-medium)',
              background: isFlagged ? 'rgba(245, 158, 11, 0.15)' : 'var(--bg-surface-elevated)',
              color: isFlagged ? '#fbbf24' : 'var(--text-muted)',
              fontSize: '0.85rem',
            }}
          >
            <Bookmark size={15} fill={isFlagged ? '#fbbf24' : 'none'} />
            <span>{isFlagged ? 'Flagged' : 'Flag'}</span>
          </button>
        </div>

        <h3 className="question-text">{q.question}</h3>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {letters.map((L) => {
            const isSelected = picked === L;
            return (
              <div
                key={L}
                className={`option ${isSelected ? 'selected' : ''}`}
                onClick={() => chooseOption(L)}
                role="button"
                tabIndex={0}
              >
                <span className="option-badge">{L}</span>
                <span className="option-text">{q.options[L]}</span>
              </div>
            );
          })}
        </div>

        {/* Bottom Navigation */}
        <div className="q-nav">
          <button
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
            disabled={idx === 0}
          >
            <ArrowLeft size={16} /> Prev
          </button>
          <div className="row">
            <span className="muted" style={{ fontSize: '0.85rem' }}>
              {picked ? `Selected: Option ${picked}` : 'Not answered yet'}
            </span>
          </div>
          <button
            className="primary"
            onClick={() => setIdx((i) => Math.min(exam.questions.length - 1, i + 1))}
            disabled={idx === exam.questions.length - 1}
          >
            Next <ArrowRight size={16} />
          </button>
        </div>

        <div className="swipe-hint">
          <span>👈 Swipe left for Next · Swipe right for Prev 👉</span>
        </div>
      </div>

      {/* Question Jump Grid */}
      <div className="card">
        <div className="row" style={{ marginBottom: '0.5rem' }}>
          <Layers size={17} color="#94a3b8" />
          <h4 style={{ margin: 0, fontSize: '0.95rem' }}>
            Question Navigator (100 Questions)
          </h4>
        </div>

        <div
          style={{
            display: 'flex',
            gap: '1.25rem',
            fontSize: '0.78rem',
            color: 'var(--text-muted)',
            marginBottom: '0.85rem',
            flexWrap: 'wrap',
          }}
        >
          <div className="row" style={{ gap: '0.35rem' }}>
            <span style={{ width: '12px', height: '12px', background: 'rgba(37, 99, 235, 0.35)', border: '1px solid #3b82f6', borderRadius: '3px' }} />
            <span>Answered ({answeredCount})</span>
          </div>
          <div className="row" style={{ gap: '0.35rem' }}>
            <span style={{ width: '12px', height: '12px', border: '1px solid var(--border-medium)', borderRadius: '3px' }} />
            <span>Unanswered ({unansweredCount})</span>
          </div>
          <div className="row" style={{ gap: '0.35rem' }}>
            <span style={{ width: '12px', height: '12px', border: '1px solid #f59e0b', borderRadius: '3px', position: 'relative' }}>
              <span style={{ position: 'absolute', top: '2px', right: '2px', width: '3px', height: '3px', background: '#f59e0b', borderRadius: '50%' }} />
            </span>
            <span>Flagged ({Object.values(flagged).filter(Boolean).length})</span>
          </div>
        </div>

        <div className="jump-grid">
          {exam.questions.map((qq, i) => {
            let cls = '';
            if (answers[qq.id]) cls += ' answered';
            if (flagged[qq.id]) cls += ' flagged';
            if (i === idx) cls += ' current';

            return (
              <button
                key={qq.id}
                className={cls.trim()}
                onClick={() => setIdx(i)}
                title={`Question ${i + 1}`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>

      {/* Paused Modal */}
      {paused && (
        <div className="modal-overlay">
          <div className="modal-content text-center">
            <Pause size={42} color="#38bdf8" style={{ margin: '0 auto 1rem' }} />
            <h3 style={{ margin: '0 0 0.5rem' }}>Exam Paused</h3>
            <p className="muted" style={{ margin: '0 0 1.5rem' }}>
              The timer has been halted. Your answers and progress are safe.
            </p>
            <button
              className="primary"
              style={{ width: '100%', padding: '0.75rem' }}
              onClick={() => setPaused(false)}
            >
              <Play size={16} /> Resume Examination
            </button>
          </div>
        </div>
      )}

      {/* Confirm Submission Modal */}
      {confirmSubmit && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="row" style={{ marginBottom: '1rem' }}>
              <AlertTriangle size={28} color="#f59e0b" />
              <h3 style={{ margin: 0 }}>Ready to Submit Your Exam?</h3>
            </div>

            <p style={{ margin: '0 0 1rem', color: '#cbd5e1', fontSize: '0.95rem', lineHeight: 1.5 }}>
              You have answered <strong>{answeredCount}</strong> out of{' '}
              <strong>{exam.questions.length}</strong> questions.
            </p>

            {unansweredCount > 0 && (
              <div
                style={{
                  background: 'var(--danger-subtle)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  padding: '0.75rem 1rem',
                  borderRadius: 'var(--radius-md)',
                  marginBottom: '1.25rem',
                  color: '#fca5a5',
                  fontSize: '0.88rem',
                }}
              >
                ⚠️ <strong>{unansweredCount} question(s)</strong> are unanswered and will
                receive 0 credit upon grading.
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button onClick={() => setConfirmSubmit(false)} disabled={submitting}>
                Keep Reviewing
              </button>
              <button
                className="danger"
                onClick={() => submitExam()}
                disabled={submitting}
              >
                {submitting ? 'Grading Exam…' : 'Yes, Submit & Grade'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
