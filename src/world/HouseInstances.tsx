import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { HousePlacement } from './cityBlockouts.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import type { SculptedHouseKit } from './architecturalGeometries.ts';
import type { Confidence } from '../data/schemas.ts';
import { twoScaleNoise2D } from './seededNoise.ts';

function useInstanced(
  count: number,
  configure: (dummy: THREE.Object3D, index: number) => void,
  colorAt?: (color: THREE.Color, index: number) => void
) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      configure(dummy, i);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (colorAt) {
        colorAt(color, i);
        mesh.setColorAt(i, color);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (colorAt && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [count, configure, colorAt]);
  return ref;
}

interface HouseInstancesProps {
  houses: HousePlacement[];
  geo: SculptedHouseKit;
  kit: MaterialKit;
  mat: (m: THREE.Material, c: Confidence) => THREE.Material;
  noiseSeed?: number;
}

/** One draw call per part for a set of identical-storey generic courtyard houses (confidence D). */
export function HouseInstances({ houses, geo, kit, mat, noiseSeed = 1500 }: HouseInstancesProps) {
  const warm = useMemo(() => houses.filter((h) => h.paletteIndex === 0), [houses]);
  const ochre = useMemo(() => houses.filter((h) => h.paletteIndex === 1), [houses]);

  const place = (d: THREE.Object3D, h: HousePlacement) => {
    d.position.set(h.x, h.maxCornerY + 0.35, h.z);
    d.rotation.set(0, h.rotationY + (h.ridgeTurn ? Math.PI * 0.5 : 0), 0);
    d.scale.set(h.ridgeTurn ? h.sizeZ : h.sizeX, h.wallHeight, h.ridgeTurn ? h.sizeX : h.sizeZ);
  };

  const tintHouse = (list: HousePlacement[], spread: number, seedOff: number) => (c: THREE.Color, i: number) => {
    const h = list[i];
    const n = twoScaleNoise2D(h.x, h.z, noiseSeed + seedOff, 0.035, 0.19, 0.38);
    const s = 1 + (n - 0.5) * 2 * spread;
    c.setRGB(s, s * (0.99 + (n - 0.5) * 0.02), s * (0.98 + (0.5 - n) * 0.02));
  };

  const warmRef = useInstanced(warm.length, (d, i) => place(d, warm[i]), tintHouse(warm, 0.06, 7));
  const ochreRef = useInstanced(ochre.length, (d, i) => place(d, ochre[i]), tintHouse(ochre, 0.06, 13));
  const trimRef = useInstanced(houses.length, (d, i) => place(d, houses[i]));
  const timberRef = useInstanced(houses.length, (d, i) => place(d, houses[i]));
  const recessRef = useInstanced(houses.length, (d, i) => place(d, houses[i]));
  const roofRef = useInstanced(
    houses.length,
    (d, i) => {
      const h = houses[i];
      place(d, h);
      d.position.y += h.wallHeight;
      d.scale.y = h.roofHeight;
    },
    tintHouse(houses, 0.065, 29)
  );

  if (houses.length === 0) return null;
  return (
    <group>
      <instancedMesh ref={warmRef} args={[geo.plasterBodyGeo, undefined, warm.length]} castShadow receiveShadow material={mat(kit.plasterWarm, 'D')} />
      <instancedMesh ref={ochreRef} args={[geo.plasterBodyGeo, undefined, ochre.length]} castShadow receiveShadow material={mat(kit.plasterOchre, 'D')} />
      <instancedMesh ref={trimRef} args={[geo.stoneTrimGeo, undefined, houses.length]} castShadow receiveShadow material={mat(kit.limestoneTrim, 'D')} />
      <instancedMesh ref={timberRef} args={[geo.timberDetailGeo, undefined, houses.length]} castShadow material={mat(kit.timberDark, 'D')} />
      <instancedMesh ref={recessRef} args={[geo.recessGeo, undefined, houses.length]} material={kit.darkRecess} />
      <instancedMesh ref={roofRef} args={[geo.tiledRoofGeo, undefined, houses.length]} castShadow receiveShadow material={mat(kit.terracottaRoof, 'D')} />
    </group>
  );
}
