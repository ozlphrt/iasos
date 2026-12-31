import { useEffect, useMemo, useRef } from 'react';
import { TransformControls } from '@react-three/drei';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import type { StaticCollider } from '../navigation/collisionEngine.ts';
import {
  buildDirectedCinematicFlight,
  buildSmoothDroneFlight,
  HISTORIAN_TOUR_FLIGHT,
  type DroneFlightWaypoint,
} from '../navigation/droneFlightPath.ts';
import { sampleTerrainHeight } from './terrain.ts';

interface DroneSplineEditor3DProps {
  colliders: StaticCollider[];
  surface: (x: number, z: number) => number;
}

const COLOR_START = '#4ade80';
const COLOR_FINISH = '#f87171';
const COLOR_ACTIVE = '#ffe082';
const COLOR_MID = '#f59e0b';
const COLOR_SPLINE = '#f6b94c';
const COLOR_AIM = '#38bdf8';

const UP_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * Builds a smooth parallel-transport (Bishop) tube geometry sampled in curve-knot space
 * so every Catmull-Rom control point `k` lands on the exact centroid of ring `k * subStepsPerSeg`
 * (zero chord-cutting beside tight waypoint spheres).
 */
export function buildKnotExactTubeGeometry(
  curve: THREE.CatmullRomCurve3,
  radius = 0.14,
  radialSegments = 8,
  subStepsPerSeg = 16
): THREE.BufferGeometry {
  const segCount = Math.max(1, curve.points.length - 1);
  const centers: THREE.Vector3[] = [];
  for (let seg = 0; seg < segCount; seg++) {
    for (let s = 0; s < subStepsPerSeg; s++) {
      centers.push(curve.getPoint((seg + s / subStepsPerSeg) / segCount));
    }
  }
  centers.push(curve.getPoint(1));

  const ringCount = centers.length;
  const tangents: THREE.Vector3[] = new Array(ringCount);
  for (let i = 0; i < ringCount; i++) {
    const t = new THREE.Vector3();
    if (i === 0) t.subVectors(centers[1], centers[0]);
    else if (i === ringCount - 1) t.subVectors(centers[ringCount - 1], centers[ringCount - 2]);
    else t.subVectors(centers[i + 1], centers[i - 1]);
    if (t.lengthSq() < 1e-10) t.set(0, 0, -1);
    else t.normalize();
    tangents[i] = t;
  }

  // Initial orthonormal frame
  const normal = new THREE.Vector3();
  const ref = Math.abs(tangents[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  normal.crossVectors(tangents[0], ref).normalize();
  const binormal = new THREE.Vector3().crossVectors(tangents[0], normal).normalize();

  const positions = new Float32Array(ringCount * radialSegments * 3);
  const indices: number[] = [];
  const rotAxis = new THREE.Vector3();
  const rotQuat = new THREE.Quaternion();
  const v = new THREE.Vector3();

  for (let i = 0; i < ringCount; i++) {
    if (i > 0) {
      rotAxis.crossVectors(tangents[i - 1], tangents[i]);
      const axisLen = rotAxis.length();
      if (axisLen > 1e-6) {
        const dot = Math.max(-1, Math.min(1, tangents[i - 1].dot(tangents[i])));
        rotQuat.setFromAxisAngle(rotAxis.divideScalar(axisLen), Math.acos(dot));
        normal.applyQuaternion(rotQuat).normalize();
        binormal.crossVectors(tangents[i], normal).normalize();
      }
    }

    const c = centers[i];
    const base = i * radialSegments * 3;
    for (let j = 0; j < radialSegments; j++) {
      const theta = (j / radialSegments) * Math.PI * 2;
      const cosT = Math.cos(theta) * radius;
      const sinT = Math.sin(theta) * radius;
      v.copy(c).addScaledVector(normal, cosT).addScaledVector(binormal, sinT);
      positions[base + j * 3] = v.x;
      positions[base + j * 3 + 1] = v.y;
      positions[base + j * 3 + 2] = v.z;
    }

    if (i < ringCount - 1) {
      const r0 = i * radialSegments;
      const r1 = (i + 1) * radialSegments;
      for (let j = 0; j < radialSegments; j++) {
        const jNext = (j + 1) % radialSegments;
        const a = r0 + j;
        const b = r0 + jNext;
        const cIdx = r1 + jNext;
        const d = r1 + j;
        indices.push(a, b, d, b, cIdx, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeBadgeTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const r = 14;
    ctx.fillStyle = bg;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(r + 4, 6);
    ctx.lineTo(canvas.width - r - 4, 6);
    ctx.quadraticCurveTo(canvas.width - 4, 6, canvas.width - 4, r + 6);
    ctx.lineTo(canvas.width - 4, canvas.height - r - 6);
    ctx.quadraticCurveTo(canvas.width - 4, canvas.height - 6, canvas.width - r - 4, canvas.height - 6);
    ctx.lineTo(r + 4, canvas.height - 6);
    ctx.quadraticCurveTo(4, canvas.height - 6, 4, canvas.height - r - 6);
    ctx.lineTo(4, r + 6);
    ctx.quadraticCurveTo(4, 6, r + 4, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.font = 'bold 28px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width * 0.5, canvas.height * 0.5 + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function WpNodeBadge({
  label,
  color,
  isActive,
}: {
  label: string;
  color: string;
  isActive: boolean;
}) {
  const tex = useMemo(
    () =>
      makeBadgeTexture(
        label,
        isActive ? '#1b160c' : 'rgba(17, 22, 29, 0.90)',
        isActive ? COLOR_ACTIVE : color
      ),
    [label, color, isActive]
  );
  useEffect(() => () => tex.dispose(), [tex]);

  return (
    <sprite position={[0, isActive ? 2.55 : 2.15, 0]} scale={[isActive ? 3.2 : 2.5, isActive ? 1.85 : 1.45, 1]} raycast={() => {}}>
      <spriteMaterial map={tex} transparent depthTest={false} toneMapped={false} />
    </sprite>
  );
}

function WpCameraCone({ wp, color, isActive }: { wp: DroneFlightWaypoint; color: string; isActive: boolean }) {
  const quat = useMemo(() => {
    const dir = new THREE.Vector3(
      wp.target.x - wp.position.x,
      wp.target.y - wp.position.y,
      wp.target.z - wp.position.z
    );
    if (dir.lengthSq() < 1e-4) return new THREE.Quaternion();
    dir.normalize();
    return new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir);
  }, [wp.position.x, wp.position.y, wp.position.z, wp.target.x, wp.target.y, wp.target.z]);

  return (
    <mesh quaternion={quat} position={[0, 0, 0]} raycast={() => {}}>
      <coneGeometry args={[isActive ? 0.58 : 0.42, isActive ? 1.75 : 1.3, 6]} />
      <meshBasicMaterial color={color} transparent opacity={isActive ? 0.92 : 0.68} toneMapped={false} />
    </mesh>
  );
}

function ActiveDroneSplineEditor({ colliders, surface }: DroneSplineEditor3DProps) {
  const droneWaypoints = useIasosStore((s) => s.droneWaypoints);
  const activeIdx = useIasosStore((s) => s.activeDroneWaypointIndex);
  const editHandle = useIasosStore((s) => s.droneSplineEditHandle);
  const setActiveDroneWaypointIndex = useIasosStore((s) => s.setActiveDroneWaypointIndex);
  const setDroneSplineEditHandle = useIasosStore((s) => s.setDroneSplineEditHandle);
  const setDroneSplineDragging = useIasosStore((s) => s.setDroneSplineDragging);
  const pushDroneWaypointUndo = useIasosStore((s) => s.pushDroneWaypointUndo);
  const moveDroneWaypointPosition = useIasosStore((s) => s.moveDroneWaypointPosition);
  const moveDroneWaypointTarget = useIasosStore((s) => s.moveDroneWaypointTarget);

  const gizmoTargetRef = useRef<THREE.Group>(null);
  const isDraggingRef = useRef(false);
  const clampedActiveIdx =
    droneWaypoints.length === 0 ? 0 : Math.max(0, Math.min(activeIdx, droneWaypoints.length - 1));
  const activeWp = droneWaypoints[clampedActiveIdx];

  // Keep proxy gizmo object synchronized with the active handle when not actively dragging
  useEffect(() => {
    const obj = gizmoTargetRef.current;
    if (!obj || !activeWp || isDraggingRef.current) return;
    if (editHandle === 'target') {
      obj.position.set(activeWp.target.x, activeWp.target.y, activeWp.target.z);
    } else {
      obj.position.set(activeWp.position.x, activeWp.position.y, activeWp.position.z);
    }
    obj.updateMatrixWorld();
  }, [
    activeWp?.position.x,
    activeWp?.position.y,
    activeWp?.position.z,
    activeWp?.target.x,
    activeWp?.target.y,
    activeWp?.target.z,
    editHandle,
    clampedActiveIdx,
  ]);

  // Ensure dragging lock clears if component unmounts mid-drag
  useEffect(() => {
    return () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        setDroneSplineDragging(false);
      }
    };
  }, [setDroneSplineDragging]);

  // Build exact live spline curve matching PlayerController autopilot
  const { tubeGeo, dropLinesGeo, aimLineGeo } = useMemo(() => {
    let tube: THREE.BufferGeometry | null = null;
    if (droneWaypoints.length >= 2) {
      const isPresetOrFlyover =
        droneWaypoints === HISTORIAN_TOUR_FLIGHT || droneWaypoints[0]?.label === 'Flyover Start';
      const flight = isPresetOrFlyover
        ? buildSmoothDroneFlight(droneWaypoints)
        : buildDirectedCinematicFlight(droneWaypoints, colliders, surface);
      const curve =
        flight?.positionCurve ??
        new THREE.CatmullRomCurve3(
          droneWaypoints.map((w) => new THREE.Vector3(w.position.x, w.position.y, w.position.z)),
          false,
          'centripetal'
        );
      tube = buildKnotExactTubeGeometry(curve, 0.14, 8, 16);
    }

    const dropPos: number[] = [];
    for (let i = 0; i < droneWaypoints.length; i++) {
      const wp = droneWaypoints[i];
      const groundY = Math.max(0, sampleTerrainHeight(wp.position.x, wp.position.z));
      dropPos.push(wp.position.x, wp.position.y, wp.position.z);
      dropPos.push(wp.position.x, groundY, wp.position.z);
    }
    const drops = new THREE.BufferGeometry();
    drops.setAttribute('position', new THREE.Float32BufferAttribute(dropPos, 3));

    const aim = new THREE.BufferGeometry();
    if (activeWp) {
      aim.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [
            activeWp.position.x,
            activeWp.position.y,
            activeWp.position.z,
            activeWp.target.x,
            activeWp.target.y,
            activeWp.target.z,
          ],
          3
        )
      );
    } else {
      aim.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    }

    return { tubeGeo: tube, dropLinesGeo: drops, aimLineGeo: aim };
  }, [droneWaypoints, colliders, surface, activeWp]);

  useEffect(() => {
    return () => {
      tubeGeo?.dispose();
      dropLinesGeo.dispose();
      aimLineGeo.dispose();
    };
  }, [tubeGeo, dropLinesGeo, aimLineGeo]);

  if (!activeWp) return null;

  return (
    <group name="drone-spline-editor-3d">
      {/* Live 3D camera motion spline tube */}
      {tubeGeo && (
        <mesh geometry={tubeGeo} renderOrder={900} raycast={() => {}}>
          <meshBasicMaterial color={COLOR_SPLINE} transparent opacity={0.9} toneMapped={false} />
        </mesh>
      )}

      {/* Vertical AGL drop-lines from every waypoint to terrain */}
      <lineSegments geometry={dropLinesGeo} renderOrder={895} raycast={() => {}}>
        <lineBasicMaterial color={COLOR_SPLINE} transparent opacity={0.38} toneMapped={false} />
      </lineSegments>

      {/* Active waypoint sightline to look-at target */}
      <lineSegments geometry={aimLineGeo} renderOrder={902} raycast={() => {}}>
        <lineBasicMaterial color={COLOR_AIM} transparent opacity={0.85} toneMapped={false} />
      </lineSegments>

      {/* Editable 3D camera target handle (cyan diamond) */}
      <mesh
        position={[activeWp.target.x, activeWp.target.y, activeWp.target.z]}
        renderOrder={905}
        onClick={(e) => {
          e.stopPropagation();
          setDroneSplineEditHandle('target');
        }}
      >
        <octahedronGeometry args={[editHandle === 'target' ? 0.95 : 0.68, 0]} />
        <meshBasicMaterial
          color={COLOR_AIM}
          transparent
          opacity={editHandle === 'target' ? 1.0 : 0.78}
          depthTest={false}
          toneMapped={false}
        />
      </mesh>

      {/* Editable 3D camera waypoint nodes */}
      {droneWaypoints.map((wp, idx) => {
        const isStart = idx === 0;
        const isFinish = droneWaypoints.length >= 2 && idx === droneWaypoints.length - 1;
        const isActive = idx === clampedActiveIdx;
        const baseColor = isActive
          ? COLOR_ACTIVE
          : isStart
            ? COLOR_START
            : isFinish
              ? COLOR_FINISH
              : COLOR_MID;
        const numLabel = String(idx + 1).padStart(2, '0');
        return (
          <group
            key={`spline-wp-${wp.id}-${idx}`}
            position={[wp.position.x, wp.position.y, wp.position.z]}
          >
            <mesh
              renderOrder={904}
              onClick={(e) => {
                e.stopPropagation();
                setActiveDroneWaypointIndex(idx);
                setDroneSplineEditHandle('position');
              }}
            >
              <sphereGeometry args={[isActive ? 0.92 : 0.66, 16, 12]} />
              <meshBasicMaterial color={baseColor} toneMapped={false} />
            </mesh>
            {isActive && (
              <mesh rotation={[Math.PI * 0.5, 0, 0]} renderOrder={903} raycast={() => {}}>
                <ringGeometry args={[1.18, 1.48, 28]} />
                <meshBasicMaterial
                  color={COLOR_ACTIVE}
                  side={THREE.DoubleSide}
                  transparent
                  opacity={0.9}
                  toneMapped={false}
                />
              </mesh>
            )}
            <WpCameraCone wp={wp} color={baseColor} isActive={isActive} />
            <WpNodeBadge label={numLabel} color={baseColor} isActive={isActive} />
          </group>
        );
      })}

      {/* Proxy group & 3D TransformControls gizmo for smooth live dragging */}
      <group
        ref={gizmoTargetRef}
        position={
          editHandle === 'target'
            ? [activeWp.target.x, activeWp.target.y, activeWp.target.z]
            : [activeWp.position.x, activeWp.position.y, activeWp.position.z]
        }
      />
      <TransformControls
        object={gizmoTargetRef as React.MutableRefObject<THREE.Object3D>}
        mode="translate"
        size={0.85}
        onMouseDown={() => {
          isDraggingRef.current = true;
          setDroneSplineDragging(true);
          pushDroneWaypointUndo();
        }}
        onMouseUp={() => {
          isDraggingRef.current = false;
          setDroneSplineDragging(false);
        }}
        onObjectChange={() => {
          if (!isDraggingRef.current || !gizmoTargetRef.current) return;
          const p = gizmoTargetRef.current.position;
          if (editHandle === 'target') {
            moveDroneWaypointTarget(clampedActiveIdx, { x: p.x, y: p.y, z: p.z }, false);
          } else {
            const ground = Math.max(0, sampleTerrainHeight(p.x, p.z));
            const clampedY = Math.max(0.2, ground + 0.35, p.y);
            if (Math.abs(clampedY - p.y) > 1e-4) {
              p.y = clampedY;
            }
            moveDroneWaypointPosition(clampedActiveIdx, { x: p.x, y: clampedY, z: p.z }, false);
          }
        }}
      />
    </group>
  );
}

/**
 * Interactive 3D camera motion spline editor (zero runtime cost when closed).
 */
export function DroneSplineEditor3D({ colliders, surface }: DroneSplineEditor3DProps) {
  const droneSplineEditOpen = useIasosStore((s) => s.droneSplineEditOpen);
  const droneRecorderOpen = useIasosStore((s) => s.droneRecorderOpen);
  const cameraMode = useIasosStore((s) => s.cameraMode);
  const hasWaypoints = useIasosStore((s) => s.droneWaypoints.length > 0);

  if (
    !droneSplineEditOpen ||
    !droneRecorderOpen ||
    (cameraMode !== 'drone' && cameraMode !== 'orbit') ||
    !hasWaypoints
  ) {
    return null;
  }

  return <ActiveDroneSplineEditor colliders={colliders} surface={surface} />;
}
