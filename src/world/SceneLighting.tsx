import { useEffect, useMemo } from 'react';
import { Environment, Lightformer, Sky, SoftShadows } from '@react-three/drei';
import * as THREE from 'three';
import type { LightingPreset, QualityPreset } from '../state/useIasosStore.ts';

interface SceneLightingProps {
  lightingPreset: LightingPreset;
  qualityPreset: QualityPreset;
}

/**
 * Physical atmospheric sky, soft procedural cloud dome, HDR Lightformer IBL environment,
 * tight hero shadow frustum, and optional PCSS soft shadows (High preset).
 * Transforms flat diffuse plastic into realistic Mediterranean sunlight & reflections!
 */
export function SceneLighting({ lightingPreset, qualityPreset }: SceneLightingProps) {
  const isAfternoon = lightingPreset === 'late_afternoon';
  const sunPos: [number, number, number] = isAfternoon ? [-190, 62, 120] : [140, 145, -90];
  const shadowMapSize = qualityPreset === 'low' ? 1024 : 2048;

  // Lightweight procedural wispy Mediterranean cloud texture on upper sky dome
  const cloudTex = useMemo(() => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    for (let i = 0; i < 42; i++) {
      const cx = (Math.sin(i * 12.9898) * 0.5 + 0.5) * size;
      const cy = (Math.sin(i * 78.233) * 0.5 + 0.5) * size;
      const rx = 42 + (i % 5) * 26;
      const ry = 18 + (i % 4) * 14;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      g.addColorStop(0.0, 'rgba(255, 252, 246, 0.24)');
      g.addColorStop(0.55, 'rgba(255, 250, 242, 0.08)');
      g.addColorStop(1.0, 'rgba(255, 250, 242, 0.0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => cloudTex.dispose(), [cloudTex]);

  return (
    <>
      {qualityPreset === 'high' && <SoftShadows size={18} samples={10} focus={0.45} />}

      {/* Physical Preetham atmospheric sky dome */}
      <Sky
        distance={45000}
        sunPosition={sunPos}
        turbidity={isAfternoon ? 7.5 : 3.2}
        rayleigh={isAfternoon ? 2.4 : 0.85}
        mieCoefficient={isAfternoon ? 0.009 : 0.004}
        mieDirectionalG={0.82}
      />

      {/* Cheap translucent cloud dome layer (zero volumetric GPU cost) */}
      <mesh position={[0, -250, 0]} scale={[1, 0.45, 1]}>
        <sphereGeometry args={[2800, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.48]} />
        <meshBasicMaterial
          map={cloudTex}
          transparent
          opacity={isAfternoon ? 0.55 : 0.48}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {/* Atmospheric distance fog synced to horizon */}
      <fog attach="fog" args={[isAfternoon ? '#e2c3a4' : '#c8dce9', 360, 2400]} />

      {/* Procedural HDR Environment Map (IBL) for marble, bronze, stone & water realism */}
      <Environment resolution={256} frames={1} environmentIntensity={isAfternoon ? 0.68 : 0.78}>
        <Lightformer
          form="ring"
          intensity={1.5}
          color={isAfternoon ? '#ffdfb8' : '#b7d8f5'}
          position={[0, 12, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={24}
        />
        <Lightformer
          form="circle"
          intensity={3.6}
          color={isAfternoon ? '#ffbf7a' : '#fff5e0'}
          position={sunPos.map((v) => v * 0.1) as [number, number, number]}
          scale={6}
        />
        {/* Blue Aegean sea horizon reflection band */}
        <Lightformer
          form="rect"
          intensity={0.8}
          color="#468ea8"
          position={[0, 0.5, -18]}
          scale={[40, 6, 1]}
        />
        {/* Warm Carian limestone ground bounce */}
        <Lightformer
          form="rect"
          intensity={0.65}
          color="#b89f7c"
          position={[0, -6, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[40, 40, 1]}
        />
      </Environment>

      {/* Direct sunlight with tight shadow frustum for crisp hero architectural shadows */}
      <hemisphereLight
        args={[isAfternoon ? '#ffe0c2' : '#d8ecff', isAfternoon ? '#7b5f46' : '#968262', isAfternoon ? 0.62 : 0.72]}
      />
      <directionalLight
        position={sunPos}
        intensity={isAfternoon ? 2.35 : 2.65}
        color={isAfternoon ? '#ffd29a' : '#fff4dd'}
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-82}
        shadow-camera-right={82}
        shadow-camera-top={82}
        shadow-camera-bottom={-82}
        shadow-camera-near={40}
        shadow-camera-far={420}
        shadow-bias={-0.0004}
        shadow-normalBias={0.045}
      />
      {/* Gentle cool sky fill into shaded north porticoes & Bouleuterion doorway */}
      <directionalLight position={[-110, 75, 130]} intensity={0.42} color="#b7d5f0" />
    </>
  );
}
