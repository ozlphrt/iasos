import * as THREE from 'three';
import { PENINSULA_WALL_SEGMENTS, type HousePlacement, type TreePlacement } from '../world/cityBlockouts.ts';
import { sampleTerrainHeight, sampleSeatingHeight } from '../world/terrain.ts';
import type { StaticCollider } from './collisionEngine.ts';

export type GroundHeight = (x:number,z:number)=>number;

// Use individual architectural pieces, never a bounding box around an entire hollow venue.
export function architecturalSolids(root: THREE.Group) {
  const solids: StaticCollider[] = [];
  root.updateWorldMatrix(true,true);
  for (const child of root.children) {
    if (!/^(civic-core|fortifications|feature-)/.test(child.name)) continue;
    child.traverse(node => {
      if (!(node instanceof THREE.Mesh) || node instanceof THREE.InstancedMesh) return;
      const geo: THREE.BufferGeometry = node.geometry;
      if (!(geo instanceof THREE.BoxGeometry || geo instanceof THREE.ExtrudeGeometry)) return;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const box = geo.boundingBox!;
      const size = box.getSize(new THREE.Vector3()).multiply(node.getWorldScale(new THREE.Vector3()));
      // Ignore low roads/slabs/steps and wide low walkable platforms/decks (not vertical walls).
      if (size.y < 0.55 || Math.max(size.x, size.z) < 0.35) return;
      if (size.y < 1.1 && Math.min(size.x, size.z) > 6.0) return;
      const center = box.getCenter(new THREE.Vector3()).applyMatrix4(node.matrixWorld);
      const m = node.matrixWorld.elements;
      if (Math.abs(m[1])+Math.abs(m[9])>0.001) return;
      solids.push({ kind:'obb', id:node.uuid, featureId:child.name, blocksMovement:true,
        cx:center.x,cz:center.z,rotY:Math.atan2(-m[2],m[0]),halfX:size.x/2,halfZ:size.z/2,
        minY:center.y-size.y/2,maxY:center.y+size.y/2 });
    });
  }
  return solids;
}

export function landscapeColliders(trees: TreePlacement[], houses: HousePlacement[], roman:boolean) {
  const result: StaticCollider[] = [];
  for (const tree of trees) {
    const {x,y,z,scale} = tree;
    const olive = tree.kind === 'olive';
    const trunk = { kind:'cylinder' as const, cx:x, cz:z, blocksMovement:true, featureId:'tree',
      id:'tree-'+result.length, minY:y-1, maxY:y+scale*(olive?5.8:8.9), radius:scale*(olive?0.42:0.55) };
    result.push(trunk, {...trunk, id:trunk.id+'-crown', minY:y+scale*(olive?1.35:0.65), radius:scale*(olive?2.65:1.18)});
  }
  for (const h of houses) {
    result.push({kind:'obb',id:h.id,featureId:'housing-se',blocksMovement:true,cx:h.x,cz:h.z,
      minY:h.minCornerY-2.2,maxY:h.maxCornerY+h.wallHeight+h.roofHeight+0.65,
      halfX:h.sizeX/2+0.48,halfZ:h.sizeZ/2+0.48,rotY:h.rotationY});
  }
  for (const wall of PENINSULA_WALL_SEGMENTS) {
    const dx=wall.x2-wall.x1, dz=wall.z2-wall.z1;
    const length=Math.hypot(dx,dz), n=Math.ceil(length/6);
    for (let i=0;i<n;i++) {
      const cx=wall.x1+dx*(i+0.5)/n, cz=wall.z1+dz*(i+0.5)/n;
      const y=sampleTerrainHeight(cx,cz);
      result.push({kind:'obb',id:wall.id+'-'+i,featureId:'walls-peninsula',blocksMovement:true,
        cx,cz,rotY:Math.atan2(-dz,dx),halfX:length/(2*n),halfZ:1.1,
        minY:y-3,maxY:y+(roman?wall.height:2.8)+0.55});
    }
  }
  return result;
}

// Keep camera checks local, including the entire swept path of a fast wheel or pan event.
export class CameraClearance {
  private cells = new Map<number, StaticCollider[]>();
  constructor(private surface: GroundHeight, solids: StaticCollider[]) {
    for (const c of solids) this.add(c);
  }
  add(c:StaticCollider) {
    const x=c.kind==='box'?(c.minX+c.maxX)/2:c.cx;
    const z=c.kind==='box'?(c.minZ+c.maxZ)/2:c.cz;
    const r=1+(c.kind==='box'?Math.hypot(c.maxX-x,c.maxZ-z):c.kind==='obb'?Math.hypot(c.halfX,c.halfZ):c.radius);
    for(let i=Math.floor((x-r)/12);i<=Math.floor((x+r)/12);i++) {
      for(let j=Math.floor((z-r)/12);j<=Math.floor((z+r)/12);j++) {
        const key=i*65536+j;
        if (!this.cells.has(key)) this.cells.set(key,[]);
        this.cells.get(key)!.push(c);
      }
    }
  }
  floor(x:number,z:number) {
    const h=this.surface(x,z);
    return Math.max(0,Number.isFinite(h)?h:sampleTerrainHeight(x,z),sampleSeatingHeight(x,z)??0);
  }
  clearHeight(x:number,z:number,y:number) {
    let min=this.floor(x,z)+2.6;
    const nearby=this.cells.get(Math.floor(x/12)*65536+Math.floor(z/12));
    if (!nearby) return min;
    const pad=0.65;
    for (const c of nearby) {
      if (c.maxY+pad<=min || c.minY>Math.max(y,min)+pad) continue;
      if (c.kind==='box') {
        if (x<c.minX-pad || x>c.maxX+pad || z<c.minZ-pad || z>c.maxZ+pad) continue;
      } else {
        const dx=x-c.cx, dz=z-c.cz;
        if (c.kind==='cylinder') {
          if (dx*dx+dz*dz>(c.radius+pad)**2) continue;
        } else {
          const cos=Math.cos(c.rotY),sin=Math.sin(c.rotY);
          if (Math.abs(dx*cos-dz*sin)>c.halfX+pad || Math.abs(dx*sin+dz*cos)>c.halfZ+pad) continue;
        }
      }
      min=c.maxY+pad;
    }
    return min;
  }
  constrain(eye:THREE.Vector3,previous:THREE.Vector3|null) {
    const start=previous??eye;
    const dx=eye.x-start.x,dz=eye.z-start.z;
    const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/0.4));
    let low=-Infinity;
    for(let i=1;i<=n;i++) {
      const t=i/n;
      const h=this.clearHeight(start.x+dx*t,start.z+dz*t,start.y+(eye.y-start.y)*t);
      low=Math.max(low,h);
    }
    eye.y=Math.max(eye.y,low);
  }
}
