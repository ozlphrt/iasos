import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CELL, groundCell, type Scatter } from './groundDetail.ts';
import { createScreeStoneGeometry } from './proceduralRock.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { sampleTerrainHeight } from './terrain.ts';
import { useIasosStore } from '../state/useIasosStore.ts';

interface Props {
  surface: (x:number,z:number)=>number;
  seed: number;
  density: number;
  rockDensity?: number;
  kit: MaterialKit;
  scrub: THREE.BufferGeometry;
  showVegetation?: boolean;
  showTerrainRocks?: boolean;
}

// Sparse near-camera 20–60 cm angular limestone stones & silhouette shrubs (2 draw calls total).
// Transitions cleanly into baked terrain 5–20 cm scree & phrygana past ~20–30 m.
export function GroundScatter({
  surface,
  seed,
  density,
  rockDensity = density,
  kit,
  scrub,
  showVegetation = true,
  showTerrainRocks = true,
}: Props) {
  const stones = useRef<THREE.InstancedMesh>(null);
  const shrubs = useRef<THREE.InstancedMesh>(null);
  const stoneGeo = useMemo(() => createScreeStoneGeometry(seed + 701), [seed]);
  useEffect(() => () => stoneGeo.dispose(), [stoneGeo]);

  const evalSurface = useMemo(
    () => (x: number, z: number) => {
      const h = surface(x, z);
      return Number.isFinite(h) ? h : sampleTerrainHeight(x, z);
    },
    [surface]
  );

  const cache = useMemo(() => ({
    cells:new Map<string,Scatter[]>(),
    lastPos:new THREE.Vector3(Infinity, Infinity, Infinity),
    dummy:new THREE.Object3D(),
    color:new THREE.Color(),
    build:(i:number,j:number)=>groundCell(i,j,seed,density,evalSurface,rockDensity),
  }),[seed,density,rockDensity,evalSurface,showVegetation,showTerrainRocks]);

  useFrame(({camera}) => {
    const rock=stones.current, bush=shrubs.current;
    if (!rock || !bush) return;
    const {x,y,z}=camera.position;
    const i=Math.floor(x/CELL), j=Math.floor(z/CELL);
    const st=useIasosStore.getState();
    const agl = y - Math.max(0, evalSurface(x, z));
    const altFade = st.perfLevel >= 2 ? 0 : Math.max(0, Math.min(1, 1 - (agl - 24) / 18));
    const baseVis = altFade > 0.02;
    rock.visible=showTerrainRocks&&baseVis;
    bush.visible=showVegetation&&baseVis;
    if ((!rock.visible && !bush.visible)) return;
    const dxCam = x - cache.lastPos.x;
    const dyCam = y - cache.lastPos.y;
    const dzCam = z - cache.lastPos.z;
    if (dxCam * dxCam + dyCam * dyCam + dzCam * dzCam < 2.25) return;
    cache.lastPos.set(x, y, z);
    const next=new Map<string,Scatter[]>();
    const {dummy,color}=cache;
    rock.count=bush.count=0;
    for (let a=i-2;a<=i+2;a++) for (let b=j-2;b<=j+2;b++) {
      const key=a+','+b;
      const items=cache.cells.get(key) ?? cache.build(a,b);
      next.set(key,items);
      for (const p of items) {
        if (p.bush ? !showVegetation : !showTerrainRocks) continue;
        const mesh=p.bush?bush:rock;
        if (mesh.count>=mesh.instanceMatrix.count) continue;
        // Smooth radial size fade from live camera (x,z) over 15..26 m + smooth AGL altitude fade
        const hd = Math.hypot(p.x - x, p.z - z);
        const radT = hd <= 15 ? 1 : Math.max(0, 1 - (hd - 15) / 11);
        const radFade = radT * radT * (3 - 2 * radT);
        const fade = radFade * altFade;
        if (fade < 0.08) continue;
        const s=p.size * fade, t=p.tint;
        // Embed stones ~30% into the slope so cleaved limestone chunks never look perched or floating
        dummy.position.set(p.x, p.y - (p.bush ? 0.08 : 0.11) * s, p.z);
        dummy.rotation.set((p.bush ? 0.06 : 0.28) * (t - 0.5), p.angle, (p.bush ? 0 : 0.42 * (t - 0.5)));
        dummy.scale.set(
          s * (0.88 + t * 0.34),
          s * (p.bush ? 0.72 + t * 0.52 : 0.36 + t * 0.28),
          s * (0.64 + (1 - t) * 0.42)
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(mesh.count,dummy.matrix);
        if (p.bush) color.setRGB(0.68+t*0.20,0.74+t*0.18,0.56+t*0.18);
        // Pale weathered silver-grey Carian limestone chips matching ledgeRock & scree atlas
        else color.setRGB(0.76 + t * 0.20, 0.75 + t * 0.19, 0.70 + t * 0.18);
        mesh.setColorAt(mesh.count++,color);
      }
    }
    cache.cells=next;
    for (const mesh of [rock,bush]) {
      mesh.instanceMatrix.needsUpdate=true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    }
  });
  return <group name="near-ground-detail">
    <instancedMesh ref={stones} args={[stoneGeo,undefined,380]} receiveShadow frustumCulled={false} raycast={()=>{}}>
      <meshStandardMaterial vertexColors roughness={0.94} metalness={0.0} envMapIntensity={0.35}/>
    </instancedMesh>
    <instancedMesh ref={shrubs} args={[scrub,kit.foliageScrub,280]} receiveShadow frustumCulled={false} raycast={()=>{}}/>
  </group>;
}