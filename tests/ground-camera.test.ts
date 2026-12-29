import { expect, it } from 'vitest';
import * as THREE from 'three';
import { CameraClearance, architecturalSolids, landscapeColliders } from '../src/navigation/cameraClearance.ts';
import { groundCell, openGround, roughenGround, terrainSurface } from '../src/world/groundDetail.ts';
import { buildPeninsulaTerrainGeometry } from '../src/world/terrain.ts';
import { DAYLIGHT_SUN } from '../src/world/sunDirection.ts';

it('lands deterministic ground details on the visible mesh and leaves civic space clear', () => {
  const mesh=buildPeninsulaTerrainGeometry(224,264);
  roughenGround(mesh);
  const height=terrainSurface(mesh,224,264);
  const items=groundCell(11,25,1500,1,height);
  expect(items).toEqual(groundCell(11,25,1500,1,height));
  expect(items.some(i=>i.bush)).toBe(true);
  expect(items.some(i=>!i.bush)).toBe(true);
  expect(openGround(40,-10)).toBe(false);
  const ray=new THREE.Raycaster(new THREE.Vector3(0,100,0),new THREE.Vector3(0,-1,0));
  const surface=new THREE.Mesh(mesh);
  for (const item of items.slice(0,4)) {
    ray.ray.origin.set(item.x,100,item.z);
    expect(ray.intersectObject(surface)[0].point.y).toBeCloseTo(item.y,4);
  }
  mesh.dispose();
});

it('sweeps over a thin rotated wall, a canopy and rising ground', () => {
  const root=new THREE.Group(), building=new THREE.Group();
  building.name='feature-test';
  root.add(building);
  const wall=new THREE.Mesh(new THREE.BoxGeometry(6,8,0.14));
  wall.rotation.y=0.75;
  wall.position.set(100,4,10);
  building.add(wall);
  const trees=landscapeColliders([{kind:'olive',x:112,z:12,y:0,scale:1.5,rotY:0}],[],true);
  const guard=new CameraClearance(x=>x>120?16:0,[...architecturalSolids(root),...trees]);
  const eye=new THREE.Vector3(100,3,17);
  guard.constrain(eye,new THREE.Vector3(100,3,3));
  expect(eye.y).toBeGreaterThan(8);
  expect(guard.clearHeight(112,12,4)).toBeGreaterThan(8.5);
  expect(guard.clearHeight(125,15,1)).toBeGreaterThan(18);
});

it('keeps clear afternoon sun above the warm preset and below 30 degrees', () => {
  const [x,y,z]=DAYLIGHT_SUN;
  const elevation=Math.atan2(y,Math.hypot(x,z))*180/Math.PI;
  expect(x).toBeLessThan(0);
  expect(elevation).toBeGreaterThan(22);
  expect(elevation).toBeLessThan(30);
});
