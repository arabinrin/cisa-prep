import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, ArrowRight, Layers } from 'lucide-react';
import { api, MaterialInfo, setMaterial } from '../api';

export default function Materials() {
  const [materials, setMaterials] = useState<MaterialInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const nav = useNavigate();

  useEffect(() => {
    api.materials()
      .then((r) => setMaterials(r.materials))
      .finally(() => setLoading(false));
  }, []);

  const pick = (key: string) => {
    setMaterial(key);
    nav('/');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div>
        <h2 style={{ margin: '0 0 0.4rem', fontSize: '1.75rem', fontWeight: 800 }}>
          Choose your study material
        </h2>
        <p className="muted" style={{ margin: 0, fontSize: '0.95rem' }}>
          Progress is tracked independently per material. You can switch at any time.
        </p>
      </div>

      {loading ? (
        <div className="card text-center muted" style={{ padding: '2rem' }}>
          Loading materials…
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
          {materials.map((m) => (
            <button
              key={m.key}
              onClick={() => pick(m.key)}
              className="card"
              style={{
                textAlign: 'left',
                padding: '1.5rem',
                background: 'var(--bg-surface-card)',
                border: '1px solid var(--border)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                <div
                  style={{
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(59, 130, 246, 0.15)',
                    color: '#60a5fa',
                  }}
                >
                  <BookOpen size={22} />
                </div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{m.label}</h3>
              </div>
              <div className="muted" style={{ fontSize: '0.88rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.3rem' }}>
                  <Layers size={14} />
                  <span>{m.pools.length} pool{m.pools.length === 1 ? '' : 's'} · {m.count} questions</span>
                </div>
                <div style={{ fontSize: '0.8rem', opacity: 0.75 }}>
                  {m.pools.slice(0, 3).join(' · ')}
                  {m.pools.length > 3 ? ` · +${m.pools.length - 3} more` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', color: '#60a5fa', fontWeight: 600, fontSize: '0.9rem' }}>
                Start studying <ArrowRight size={16} style={{ marginLeft: '0.3rem' }} />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
