import { useRef, useState } from 'react';
import { useIasosStore } from '../state/useIasosStore.ts';

/**
 * Dual-touch mobile controls (left thumb move pad, right drag look, plus UP/DN altitude
 * buttons in Drone mode) with pointerId tracking so simultaneous move + look work cleanly.
 */
export function TouchControls() {
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const show = useIasosStore(
    (s) =>
      s.settings.showTouchControls &&
      s.started &&
      (s.cameraMode === 'walk' || s.cameraMode === 'drone') &&
      !s.historianTourActive &&
      s.droneFlightStatus !== 'playing'
  );
  const setVirtualMove = useIasosStore((s) => s.setVirtualMove);
  const addLookDelta = useIasosStore((s) => s.addLookDelta);

  const moveIdRef = useRef<number | null>(null);
  const moveOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookIdRef = useRef<number | null>(null);
  const lookLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const altIdRef = useRef<number | null>(null);
  const [altDir, setAltDir] = useState<-1 | 0 | 1>(0);

  if (!show) return null;

  const setAlt = (dir: -1 | 0 | 1) => {
    setAltDir(dir);
    const cur = useIasosStore.getState().virtualMove;
    setVirtualMove({ forward: cur.forward, right: cur.right, vertical: dir });
  };

  return (
    <div className="touch-layer" aria-label="Touch movement and look controls">
      <div
        className="touch-pad touch-move"
        onPointerDown={(e) => {
          moveIdRef.current = e.pointerId;
          moveOriginRef.current = { x: e.clientX, y: e.clientY };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.pointerId !== moveIdRef.current) return;
          const dx = e.clientX - moveOriginRef.current.x;
          const dy = e.clientY - moveOriginRef.current.y;
          const maxR = 44;
          const cur = useIasosStore.getState().virtualMove;
          setVirtualMove({
            right: Math.max(-1, Math.min(1, dx / maxR)),
            forward: Math.max(-1, Math.min(1, -dy / maxR)),
            vertical: cur.vertical ?? 0,
          });
        }}
        onPointerUp={(e) => {
          if (e.pointerId === moveIdRef.current) {
            moveIdRef.current = null;
            const cur = useIasosStore.getState().virtualMove;
            setVirtualMove({ forward: 0, right: 0, vertical: cur.vertical ?? 0 });
          }
        }}
        onPointerCancel={() => {
          moveIdRef.current = null;
          const cur = useIasosStore.getState().virtualMove;
          setVirtualMove({ forward: 0, right: 0, vertical: cur.vertical ?? 0 });
        }}
      >
        <span>MOVE</span>
      </div>

      <div className="touch-right-group">
        {cameraMode === 'drone' && (
          <div className="touch-drone-alt" role="group" aria-label="Drone altitude controls">
            <button
              type="button"
              className={`touch-alt-btn ${altDir === 1 ? 'active' : ''}`}
              aria-label="Elevate drone"
              onPointerDown={(e) => {
                altIdRef.current = e.pointerId;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setAlt(1);
              }}
              onPointerUp={(e) => {
                if (e.pointerId === altIdRef.current) {
                  altIdRef.current = null;
                  setAlt(0);
                }
              }}
              onPointerCancel={() => {
                altIdRef.current = null;
                setAlt(0);
              }}
            >
              UP
            </button>
            <button
              type="button"
              className={`touch-alt-btn ${altDir === -1 ? 'active' : ''}`}
              aria-label="Descend drone"
              onPointerDown={(e) => {
                altIdRef.current = e.pointerId;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setAlt(-1);
              }}
              onPointerUp={(e) => {
                if (e.pointerId === altIdRef.current) {
                  altIdRef.current = null;
                  setAlt(0);
                }
              }}
              onPointerCancel={() => {
                altIdRef.current = null;
                setAlt(0);
              }}
            >
              DN
            </button>
          </div>
        )}

        <div
          className="touch-pad touch-look"
          onPointerDown={(e) => {
            lookIdRef.current = e.pointerId;
            lookLastRef.current = { x: e.clientX, y: e.clientY };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.pointerId !== lookIdRef.current) return;
            const dx = e.clientX - lookLastRef.current.x;
            const dy = e.clientY - lookLastRef.current.y;
            lookLastRef.current = { x: e.clientX, y: e.clientY };
            addLookDelta(dx, dy);
          }}
          onPointerUp={(e) => {
            if (e.pointerId === lookIdRef.current) lookIdRef.current = null;
          }}
          onPointerCancel={() => {
            lookIdRef.current = null;
          }}
        >
          <span>LOOK</span>
        </div>
      </div>
    </div>
  );
}
