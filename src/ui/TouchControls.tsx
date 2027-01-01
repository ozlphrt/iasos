import { useEffect, useRef, useState } from 'react';
import {
  computeJoystickAxes,
  TOUCH_JOYSTICK_MAX_RADIUS_PX,
} from '../navigation/touchLookMath.ts';
import { useIasosStore } from '../state/useIasosStore.ts';

const KNOB_MAX_OFFSET_PX = 24;

function clampKnobOffset(dx: number, dy: number): { x: number; y: number } {
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist <= 0) return { x: 0, y: 0 };
  if (dist <= KNOB_MAX_OFFSET_PX) return { x: dx, y: dy };
  const s = KNOB_MAX_OFFSET_PX / dist;
  return { x: dx * s, y: dy * s };
}

/**
 * Dual-touch mobile controls (left thumb move joystick, right thumb continuous look
 * joystick whose drag magnitude controls rotation speed, plus UP/DN altitude buttons
 * in Drone mode) with independent pointerId tracking and selection suppression.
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
  const setVirtualLook = useIasosStore((s) => s.setVirtualLook);

  const moveIdRef = useRef<number | null>(null);
  const moveOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookIdRef = useRef<number | null>(null);
  const lookOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const altIdRef = useRef<number | null>(null);
  const [altDir, setAltDir] = useState<-1 | 0 | 1>(0);
  const [moveKnob, setMoveKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [lookKnob, setLookKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [moveActive, setMoveActive] = useState(false);
  const [lookActive, setLookActive] = useState(false);

  const resetMove = () => {
    moveIdRef.current = null;
    setMoveActive(false);
    setMoveKnob({ x: 0, y: 0 });
    const cur = useIasosStore.getState().virtualMove;
    setVirtualMove({ forward: 0, right: 0, vertical: cur.vertical ?? 0 });
  };

  const resetLook = () => {
    lookIdRef.current = null;
    setLookActive(false);
    setLookKnob({ x: 0, y: 0 });
    setVirtualLook({ yaw: 0, pitch: 0 });
  };

  const setAlt = (dir: -1 | 0 | 1) => {
    setAltDir(dir);
    const cur = useIasosStore.getState().virtualMove;
    setVirtualMove({ forward: cur.forward, right: cur.right, vertical: dir });
  };

  const resetAlt = () => {
    altIdRef.current = null;
    setAlt(0);
  };

  useEffect(() => {
    if (!show) {
      moveIdRef.current = null;
      lookIdRef.current = null;
      altIdRef.current = null;
      setMoveActive(false);
      setLookActive(false);
      setMoveKnob({ x: 0, y: 0 });
      setLookKnob({ x: 0, y: 0 });
      setAltDir(0);
      setVirtualMove({ forward: 0, right: 0, vertical: 0 });
      setVirtualLook({ yaw: 0, pitch: 0 });
    }
    return () => {
      moveIdRef.current = null;
      lookIdRef.current = null;
      altIdRef.current = null;
      useIasosStore.getState().setVirtualMove({ forward: 0, right: 0, vertical: 0 });
      useIasosStore.getState().setVirtualLook({ yaw: 0, pitch: 0 });
    };
  }, [show, setVirtualMove, setVirtualLook]);

  if (!show) return null;

  return (
    <div
      className="touch-layer"
      aria-label="Touch movement and look controls"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className={`touch-pad touch-move${moveActive ? ' active' : ''}`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          moveIdRef.current = e.pointerId;
          moveOriginRef.current = { x: e.clientX, y: e.clientY };
          setMoveActive(true);
          setMoveKnob({ x: 0, y: 0 });
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.pointerId !== moveIdRef.current) return;
          e.preventDefault();
          const dx = e.clientX - moveOriginRef.current.x;
          const dy = e.clientY - moveOriginRef.current.y;
          const { x, y } = computeJoystickAxes(dx, dy, TOUCH_JOYSTICK_MAX_RADIUS_PX);
          setMoveKnob(clampKnobOffset(dx, dy));
          const cur = useIasosStore.getState().virtualMove;
          setVirtualMove({
            right: x,
            forward: y,
            vertical: cur.vertical ?? 0,
          });
        }}
        onPointerUp={(e) => {
          if (e.pointerId === moveIdRef.current) resetMove();
        }}
        onPointerCancel={(e) => {
          if (e.pointerId === moveIdRef.current) resetMove();
        }}
        onLostPointerCapture={(e) => {
          if (e.pointerId === moveIdRef.current) resetMove();
        }}
      >
        <span
          className="touch-knob"
          style={{ transform: `translate(${moveKnob.x}px, ${moveKnob.y}px)` }}
          aria-hidden="true"
        />
        <span className="touch-pad-label">MOVE</span>
      </div>

      <div className="touch-right-group">
        {cameraMode === 'drone' && (
          <div className="touch-drone-alt" role="group" aria-label="Drone altitude controls">
            <button
              type="button"
              className={`touch-alt-btn ${altDir === 1 ? 'active' : ''}`}
              aria-label="Elevate drone"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                altIdRef.current = e.pointerId;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setAlt(1);
              }}
              onPointerUp={(e) => {
                if (e.pointerId === altIdRef.current) resetAlt();
              }}
              onPointerCancel={(e) => {
                if (e.pointerId === altIdRef.current) resetAlt();
              }}
              onLostPointerCapture={(e) => {
                if (e.pointerId === altIdRef.current) resetAlt();
              }}
            >
              UP
            </button>
            <button
              type="button"
              className={`touch-alt-btn ${altDir === -1 ? 'active' : ''}`}
              aria-label="Descend drone"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                altIdRef.current = e.pointerId;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setAlt(-1);
              }}
              onPointerUp={(e) => {
                if (e.pointerId === altIdRef.current) resetAlt();
              }}
              onPointerCancel={(e) => {
                if (e.pointerId === altIdRef.current) resetAlt();
              }}
              onLostPointerCapture={(e) => {
                if (e.pointerId === altIdRef.current) resetAlt();
              }}
            >
              DN
            </button>
          </div>
        )}

        <div
          className={`touch-pad touch-look${lookActive ? ' active' : ''}`}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            lookIdRef.current = e.pointerId;
            lookOriginRef.current = { x: e.clientX, y: e.clientY };
            setLookActive(true);
            setLookKnob({ x: 0, y: 0 });
            setVirtualLook({ yaw: 0, pitch: 0 });
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.pointerId !== lookIdRef.current) return;
            e.preventDefault();
            const dx = e.clientX - lookOriginRef.current.x;
            const dy = e.clientY - lookOriginRef.current.y;
            const { x, y } = computeJoystickAxes(dx, dy, TOUCH_JOYSTICK_MAX_RADIUS_PX);
            setLookKnob(clampKnobOffset(dx, dy));
            setVirtualLook({ yaw: x, pitch: y });
          }}
          onPointerUp={(e) => {
            if (e.pointerId === lookIdRef.current) resetLook();
          }}
          onPointerCancel={(e) => {
            if (e.pointerId === lookIdRef.current) resetLook();
          }}
          onLostPointerCapture={(e) => {
            if (e.pointerId === lookIdRef.current) resetLook();
          }}
        >
          <span
            className="touch-knob"
            style={{ transform: `translate(${lookKnob.x}px, ${lookKnob.y}px)` }}
            aria-hidden="true"
          />
          <span className="touch-pad-label">LOOK</span>
        </div>
      </div>
    </div>
  );
}
