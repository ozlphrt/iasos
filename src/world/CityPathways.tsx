import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ROUTES } from '../data/siteData.ts';
import { sampleTerrainHeight } from './terrain.ts';
import type { MaterialKit } from './proceduralMaterials.ts';
import { worldToCivicLocal } from './civicTransform.ts';

interface CityPathwaysProps {
  kit: MaterialKit;
}

function insidePavedPlaza(x: number, z: number): boolean {
  const cl = worldToCivicLocal(x, z);
  // Exclude rotated 62×82 m Agora + North Propylon causeway, Tripartite Building, Bouleuterion & elongated South Agora
  if (cl.x > -22 && cl.x < 58 && cl.z > -112 && cl.z < 28) return true;
  if (cl.x > 61 && cl.x < 77 && cl.z > 2 && cl.z < 28) return true;
  if (cl.x > -14 && cl.x < 14 && cl.z >= 27 && cl.z < 48) return true;
  if (cl.x > 15 && cl.x < 39 && cl.z > 38 && cl.z < 90) return true;
  return false;
}

/**
 * Renders terrain-hugging ribbon geometries for exterior routes in data/site/routes.json.
 * Skips triangles inside dedicated paved marble interiors to eliminate z-fighting!
 */
export function CityPathways({ kit }: CityPathwaysProps) {
  const ribbons = useMemo(() => {
    return ROUTES.filter((r) => r.id !== 'route-agora-bouleuterion').map((route) => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let vOffset = 0;

      for (let i = 0; i < route.points.length - 1; i++) {
        const p0 = route.points[i];
        const p1 = route.points[i + 1];
        const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        const steps = Math.max(4, Math.ceil(segLen / 4.0));
        const dx = (p1.x - p0.x) / segLen;
        const dz = (p1.z - p0.z) / segLen;
        const rx = -dz * (route.widthMeters / 2);
        const rz = dx * (route.widthMeters / 2);

        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const cx = p0.x + (p1.x - p0.x) * t;
          const cz = p0.z + (p1.z - p0.z) * t;
          const lx = cx - rx;
          const lz = cz - rz;
          const rxp = cx + rx;
          const rzp = cz + rz;
          const ly = sampleTerrainHeight(lx, lz) + 0.14;
          const ry = sampleTerrainHeight(rxp, rzp) + 0.14;

          positions.push(lx, ly, lz, rxp, ry, rzp);
          uvs.push(0, t * segLen * 0.25, 1, t * segLen * 0.25);

          if (s > 0) {
            const prevCx = p0.x + (p1.x - p0.x) * ((s - 0.5) / steps);
            const prevCz = p0.z + (p1.z - p0.z) * ((s - 0.5) / steps);
            if (!insidePavedPlaza(prevCx, prevCz)) {
              const b = vOffset + (s - 1) * 2;
              indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
            }
          }
        }
        vOffset += (steps + 1) * 2;
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return { id: route.id, routeType: route.routeType, geo };
    });
  }, []);

  useEffect(() => {
    return () => {
      ribbons.forEach((r) => r.geo.dispose());
    };
  }, [ribbons]);

  return (
    <group name="city-pathways">
      {ribbons.map((r) => (
        <mesh
          key={r.id}
          geometry={r.geo}
          receiveShadow
          material={r.routeType === 'evidenced' ? kit.stoneRoad : kit.interpretivePath}
        />
      ))}
    </group>
  );
}
