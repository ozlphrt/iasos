import { useEffect, useState } from 'react';
import type { StartupProgressState } from '../world/startupPreloader.ts';

interface StartupProgressOverlayProps {
  progress: StartupProgressState;
  visible: boolean;
}

export function StartupProgressOverlay({ progress, visible }: StartupProgressOverlayProps) {
  const [mounted, setMounted] = useState(true);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), 480);
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!mounted) return null;

  const pct = Math.max(0, Math.min(100, Math.round(progress.percent)));
  const elapsedSec = (Math.max(0, progress.elapsedMs) / 1000).toFixed(1);

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background:
          'radial-gradient(ellipse at 50% 35%, rgba(36, 48, 66, 0.94) 0%, rgba(11, 16, 24, 0.98) 72%)',
        color: '#f4efe4',
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        opacity: visible ? 1 : 0,
        pointerEvents: visible ? 'auto' : 'none',
        transition: 'opacity 0.45s ease-out',
      }}
    >
      <div
        style={{
          width: 'min(540px, 100%)',
          background: 'rgba(14, 19, 27, 0.82)',
          border: '1px solid rgba(232, 194, 122, 0.34)',
          borderRadius: 16,
          padding: '28px 30px 24px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)',
          backdropFilter: 'blur(12px)',
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: '#e8bf70',
            marginBottom: 8,
          }}
        >
          Iasos · Caria, Aegean Coast
        </div>
        <h1
          style={{
            margin: 0,
            fontSize: 24,
            fontWeight: 700,
            letterSpacing: '-0.01em',
            color: '#faf7f0',
          }}
        >
          Preparing 3D Reconstruction
        </h1>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            marginTop: 20,
            marginBottom: 8,
            fontSize: 13,
          }}
        >
          <span style={{ fontWeight: 700, color: '#e8bf70', fontVariantNumeric: 'tabular-nums' }}>
            {pct}%
          </span>
          <span style={{ color: '#9ca8b8', fontVariantNumeric: 'tabular-nums' }}>
            {elapsedSec}s elapsed
          </span>
        </div>

        <div
          style={{
            width: '100%',
            height: 7,
            borderRadius: 999,
            background: 'rgba(255, 255, 255, 0.09)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${pct}%`,
              borderRadius: 999,
              background: 'linear-gradient(90deg, #c99645 0%, #f0ca7d 100%)',
              transition: 'width 0.35s ease-out',
            }}
          />
        </div>

        <div
          style={{
            marginTop: 18,
            padding: '12px 14px',
            borderRadius: 10,
            background: 'rgba(232, 194, 122, 0.08)',
            border: '1px solid rgba(232, 194, 122, 0.20)',
            fontSize: 13,
            lineHeight: 1.45,
            color: '#e9e2d2',
            minHeight: 42,
          }}
        >
          {progress.activeDetail}
        </div>

        <ul
          style={{
            listStyle: 'none',
            margin: '18px 0 0',
            padding: 0,
            display: 'grid',
            gap: 9,
          }}
        >
          {progress.stages.map((st) => {
            const isDone = st.status === 'done';
            const isActive = st.status === 'active';
            return (
              <li
                key={st.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 13,
                  color: isDone ? '#f4efe4' : isActive ? '#f7d894' : '#7b8798',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <span
                    aria-hidden="true"
                    style={{
                      display: 'inline-block',
                      width: 16,
                      textAlign: 'center',
                      fontWeight: 700,
                      color: isDone ? '#e8bf70' : isActive ? '#f7d894' : '#556070',
                    }}
                  >
                    {isDone ? '✓' : isActive ? '◉' : '○'}
                  </span>
                  <span style={{ fontWeight: isActive ? 600 : 400 }}>{st.label}</span>
                </span>
                {typeof st.durationMs === 'number' && (
                  <span
                    style={{
                      fontSize: 11.5,
                      color: '#9ca8b8',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {(st.durationMs / 1000).toFixed(1)} s
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        <div
          style={{
            marginTop: 18,
            paddingTop: 12,
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            fontSize: 11.5,
            color: '#8f9bad',
            textAlign: 'center',
          }}
        >
          Assets are generated locally in your browser — the guided tour begins automatically once ready.
        </div>
      </div>
    </div>
  );
}
