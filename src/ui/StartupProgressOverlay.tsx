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
          width: 'min(560px, 100%)',
          background: 'rgba(14, 19, 27, 0.84)',
          border: '1px solid rgba(232, 194, 122, 0.34)',
          borderRadius: 18,
          padding: '36px 40px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)',
          backdropFilter: 'blur(12px)',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
            color: '#e8bf70',
            marginBottom: 10,
          }}
        >
          Ancient Iasos
        </div>
        <h1
          style={{
            margin: 0,
            fontSize: 34,
            fontWeight: 700,
            letterSpacing: '-0.015em',
            color: '#faf7f0',
          }}
        >
          Building the 3D World
        </h1>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            marginTop: 28,
          }}
        >
          <div
            style={{
              flex: 1,
              height: 8,
              borderRadius: 999,
              background: 'rgba(255, 255, 255, 0.10)',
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
          <span
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: '#e8bf70',
              fontVariantNumeric: 'tabular-nums',
              minWidth: 58,
              textAlign: 'right',
            }}
          >
            {pct}%
          </span>
        </div>

        <p
          style={{
            margin: '22px 0 0',
            fontSize: 18,
            lineHeight: 1.5,
            color: '#ebe4d5',
            minHeight: 54,
          }}
        >
          {progress.activeDetail}
        </p>
      </div>
    </div>
  );
}
