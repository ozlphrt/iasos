import { useRef } from 'react';
import { useIasosStore } from '../state/useIasosStore.ts';

/**
 * Dual-touch mobile controls (left thumb move pad, right drag look) with pointerId tracking
 * so simultaneous move + look work cleanly without stuck motion.
 */
export function TouchControls() {
  const show = useIasosStore((s) => s.settings.showTouchControls && s.started && s.cameraMode === 'walk');
  const setVirtualMove = useIasosStore((s) => s.setVirtualMove);
  const addLookDelta = useIasosStore((s) => s.addLookDelta);

  const moveIdRef = useRef<number | null>(null);
  const moveOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookIdRef = useRef<number | null>(null);
  const lookLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  if (!show) return null;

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
          setVirtualMove({
            right: Math.max(-1, Math.min(1, dx / maxR)),
            forward: Math.max(-1, Math.min(1, -dy / maxR)),
          });
        }}
        onPointerUp={(e) => {
          if (e.pointerId === moveIdRef.current) {
            moveIdRef.current = null;
            setVirtualMove({ forward: 0, right: 0 });
          }
        }}
        onPointerCancel={() => {
          moveIdRef.current = null;
          setVirtualMove({ forward: 0, right: 0 });
        }}
      >
        <span>MOVE</span>
      </div>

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
  );
}
