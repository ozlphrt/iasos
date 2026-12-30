import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CELL, groundCell, type Scatter } from './groundDetail.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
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

// Two draw calls. Reuse overlapping cells when the camera enters a new patch.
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
  const cache = useMemo(() => ({
    cells:new Map<string,Scatter[]>(), last:'', dummy:new THREE.Object3D(), color:new THREE.Color(),
    build:(i:number,j:number)=>groundCell(i,j,seed,density,surface,rockDensity),
  }),[seed,density,rockDensity,surface,showVegetation,showTerrainRocks]);
  useFrame(({camera}) => {
    const rock=stones.current, bush=shrubs.current;
    if (!rock || !bush) return;
    const {x,y,z}=camera.position;
    const i=Math.floor(x/CELL), j=Math.floor(z/CELL);
    const st=useIasosStore.getState();
    const baseVis=st.cameraMode==='walk'&&st.perfLevel<2&&y-Math.max(0,surface(x,z))<30;
    rock.visible=showTerrainRocks&&baseVis;
    bush.visible=showVegetation&&baseVis;
    if ((!rock.visible && !bush.visible) || cache.last===i+','+j) return;
    cache.last=i+','+j;
    const next=new Map<string,Scatter[]>();
    const {dummy,color}=cache;
    rock.count=bush.count=0;
    for (let a=i-1;a<=i+1;a++) for (let b=j-1;b<=j+1;b++) {
      const key=a+','+b;
      const items=cache.cells.get(key) ?? cache.build(a,b);
      next.set(key,items);
      for (const p of items) {
        if (p.bush ? !showVegetation : !showTerrainRocks) continue;
        const mesh=p.bush?bush:rock;
        if (mesh.count>=mesh.instanceMatrix.count) continue;
        const s=p.size, t=p.tint;
        dummy.position.set(p.x,p.y-(p.bush?0.08:0.04)*s,p.z);
        dummy.rotation.set(0.22*(t-0.5),p.angle,p.bush?0:0.5*t);
        dummy.scale.set(s,s*(p.bush?0.75+t*0.6:0.33+t*0.42),s*(0.54+t*0.51));
        dummy.updateMatrix();
        mesh.setMatrixAt(mesh.count,dummy.matrix);
        if (p.bush) color.setRGB(0.68+t*0.26,0.74+t*0.28,0.48+t*0.24);
        // Pale weathered Carian limestone chips matching ledgeRock (not dark charcoal lumps)
        else color.setRGB(0.58 + t * 0.20, 0.56 + t * 0.20, 0.51 + t * 0.18);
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
    <instancedMesh ref={stones} args={[undefined,undefined,600]} receiveShadow frustumCulled={false} raycast={()=>{}}>
      <icosahedronGeometry args={[1,0]}/>
      <meshStandardMaterial roughness={0.96} envMapIntensity={0.35}/>
    </instancedMesh>
    <instancedMesh ref={shrubs} args={[scrub,kit.foliageScrub,1000]} receiveShadow frustumCulled={false} raycast={()=>{}}/>
  </group>;
}
