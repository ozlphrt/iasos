/**
 * Zero-allocation, fixed-capacity transient particle pool with slot reuse
 * and swap-with-last compaction so active particles stay densely packed
 * in [0, activeCount) for geometry.setDrawRange(0, activeCount).
 */

export interface ParticleEmitSpec {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  maxAge: number;
  startSize: number;
  endSize: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  gravity: number;
  drag: number;
}

export class TransientParticlePool {
  readonly capacity: number;
  readonly positions: Float32Array;
  readonly sizes: Float32Array;
  readonly colors: Float32Array;
  readonly alphas: Float32Array;

  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly age: Float32Array;
  private readonly maxAge: Float32Array;
  private readonly gravity: Float32Array;
  private readonly drag: Float32Array;
  private readonly startSize: Float32Array;
  private readonly endSize: Float32Array;
  private readonly baseAlpha: Float32Array;

  private _activeCount = 0;
  private _totalSpawned = 0;
  private _totalReused = 0;
  private _everAllocatedSlots = 0;

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity));
    const c = this.capacity;
    this.positions = new Float32Array(c * 3);
    this.sizes = new Float32Array(c);
    this.colors = new Float32Array(c * 3);
    this.alphas = new Float32Array(c);

    this.vx = new Float32Array(c);
    this.vy = new Float32Array(c);
    this.vz = new Float32Array(c);
    this.age = new Float32Array(c);
    this.maxAge = new Float32Array(c);
    this.gravity = new Float32Array(c);
    this.drag = new Float32Array(c);
    this.startSize = new Float32Array(c);
    this.endSize = new Float32Array(c);
    this.baseAlpha = new Float32Array(c);
  }

  get activeCount(): number {
    return this._activeCount;
  }

  get totalSpawned(): number {
    return this._totalSpawned;
  }

  get totalReused(): number {
    return this._totalReused;
  }

  get everAllocatedSlots(): number {
    return this._everAllocatedSlots;
  }

  private writeSlot(i: number, spec: ParticleEmitSpec): void {
    const i3 = i * 3;
    this.positions[i3] = spec.x;
    this.positions[i3 + 1] = spec.y;
    this.positions[i3 + 2] = spec.z;
    this.colors[i3] = spec.r;
    this.colors[i3 + 1] = spec.g;
    this.colors[i3 + 2] = spec.b;

    this.vx[i] = spec.vx;
    this.vy[i] = spec.vy;
    this.vz[i] = spec.vz;
    this.age[i] = 0;
    this.maxAge[i] = Math.max(0.05, spec.maxAge);
    this.gravity[i] = spec.gravity;
    this.drag[i] = Math.max(0, spec.drag);
    this.startSize[i] = spec.startSize;
    this.endSize[i] = spec.endSize;
    this.baseAlpha[i] = spec.alpha;

    this.sizes[i] = spec.startSize;
    this.alphas[i] = 0;
  }

  private swapSlots(a: number, b: number): void {
    if (a === b) return;
    const a3 = a * 3;
    const b3 = b * 3;

    this.positions[a3] = this.positions[b3];
    this.positions[a3 + 1] = this.positions[b3 + 1];
    this.positions[a3 + 2] = this.positions[b3 + 2];

    this.colors[a3] = this.colors[b3];
    this.colors[a3 + 1] = this.colors[b3 + 1];
    this.colors[a3 + 2] = this.colors[b3 + 2];

    this.sizes[a] = this.sizes[b];
    this.alphas[a] = this.alphas[b];

    this.vx[a] = this.vx[b];
    this.vy[a] = this.vy[b];
    this.vz[a] = this.vz[b];
    this.age[a] = this.age[b];
    this.maxAge[a] = this.maxAge[b];
    this.gravity[a] = this.gravity[b];
    this.drag[a] = this.drag[b];
    this.startSize[a] = this.startSize[b];
    this.endSize[a] = this.endSize[b];
    this.baseAlpha[a] = this.baseAlpha[b];
  }

  emit(spec: ParticleEmitSpec, allowRecycleOldest = false): boolean {
    if (this._activeCount < this.capacity) {
      const idx = this._activeCount++;
      if (idx < this._everAllocatedSlots) {
        this._totalReused++;
      } else {
        this._everAllocatedSlots = idx + 1;
      }
      this._totalSpawned++;
      this.writeSlot(idx, spec);
      return true;
    }

    if (!allowRecycleOldest) {
      return false;
    }

    // Recycle the particle closest to expiration so total count never exceeds capacity.
    let oldestIdx = 0;
    let oldestFrac = -1;
    for (let i = 0; i < this._activeCount; i++) {
      const frac = this.age[i] / this.maxAge[i];
      if (frac > oldestFrac) {
        oldestFrac = frac;
        oldestIdx = i;
      }
    }
    this._totalReused++;
    this._totalSpawned++;
    this.writeSlot(oldestIdx, spec);
    return true;
  }

  step(dt: number): void {
    const safeDt = Math.max(0, Math.min(dt, 0.25));
    if (safeDt === 0 || this._activeCount === 0) return;

    let i = 0;
    while (i < this._activeCount) {
      const nextAge = this.age[i] + safeDt;
      if (nextAge >= this.maxAge[i]) {
        const last = this._activeCount - 1;
        this.swapSlots(i, last);
        this._activeCount = last;
        continue;
      }

      this.age[i] = nextAge;
      const damp = Math.exp(-this.drag[i] * safeDt);
      this.vx[i] *= damp;
      this.vy[i] = (this.vy[i] + this.gravity[i] * safeDt) * damp;
      this.vz[i] *= damp;

      const i3 = i * 3;
      this.positions[i3] += this.vx[i] * safeDt;
      this.positions[i3 + 1] += this.vy[i] * safeDt;
      this.positions[i3 + 2] += this.vz[i] * safeDt;

      const t = nextAge / this.maxAge[i];
      this.sizes[i] = this.startSize[i] + (this.endSize[i] - this.startSize[i]) * t;

      // Fast ease-in (first 15%) and smooth fade-out (remaining 85%)
      const fadeIn = t < 0.15 ? t / 0.15 : 1.0;
      const fadeOut = 1.0 - Math.max(0, (t - 0.15) / 0.85);
      this.alphas[i] = this.baseAlpha[i] * fadeIn * fadeOut * fadeOut;

      i++;
    }
  }

  clear(): void {
    this._activeCount = 0;
  }
}

export function emitFootstepDust(
  pool: TransientParticlePool,
  x: number,
  y: number,
  z: number,
  dirX: number,
  dirZ: number,
  sprinting: boolean,
  rand: () => number
): number {
  const count = sprinting ? 5 : 3;
  let emitted = 0;
  for (let i = 0; i < count; i++) {
    const spread = 0.24;
    const speed = sprinting ? 0.85 + rand() * 0.55 : 0.35 + rand() * 0.35;
    const ok = pool.emit(
      {
        x: x + (rand() - 0.5) * spread,
        y: y + 0.06 + rand() * 0.08,
        z: z + (rand() - 0.5) * spread,
        vx: -dirX * speed + (rand() - 0.5) * 0.45,
        vy: 0.38 + rand() * 0.42,
        vz: -dirZ * speed + (rand() - 0.5) * 0.45,
        maxAge: 0.65 + rand() * 0.5,
        startSize: 0.22 + rand() * 0.12,
        endSize: 0.68 + rand() * 0.26,
        r: 0.84 + rand() * 0.08,
        g: 0.76 + rand() * 0.08,
        b: 0.62 + rand() * 0.08,
        alpha: sprinting ? 0.36 : 0.26,
        gravity: -0.22,
        drag: 1.8,
      },
      true
    );
    if (ok) emitted++;
  }
  return emitted;
}

export function emitWaveSprayBurst(
  pool: TransientParticlePool,
  x: number,
  y: number,
  z: number,
  inwardX: number,
  inwardZ: number,
  rand: () => number
): number {
  const count = 4 + Math.floor(rand() * 4);
  let emitted = 0;
  for (let i = 0; i < count; i++) {
    const push = 0.9 + rand() * 1.3;
    const ok = pool.emit(
      {
        x: x + (rand() - 0.5) * 2.2,
        y: y + 0.18 + rand() * 0.25,
        z: z + (rand() - 0.5) * 2.2,
        vx: inwardX * push + (rand() - 0.5) * 0.8,
        vy: 1.9 + rand() * 1.4,
        vz: inwardZ * push + (rand() - 0.5) * 0.8,
        maxAge: 0.85 + rand() * 0.6,
        startSize: 0.28 + rand() * 0.16,
        endSize: 0.62 + rand() * 0.28,
        r: 0.88,
        g: 0.94,
        b: 0.98,
        alpha: 0.34,
        gravity: -4.2,
        drag: 0.55,
      },
      false
    );
    if (ok) emitted++;
  }
  return emitted;
}

export function emitBrazierFlare(
  emberPool: TransientParticlePool,
  smokePool: TransientParticlePool,
  x: number,
  y: number,
  z: number,
  rand: () => number
): { embers: number; smoke: number } {
  const emberCount = 4 + Math.floor(rand() * 3);
  let embers = 0;
  for (let i = 0; i < emberCount; i++) {
    const ok = emberPool.emit(
      {
        x: x + (rand() - 0.5) * 0.34,
        y: y + 0.08,
        z: z + (rand() - 0.5) * 0.34,
        vx: (rand() - 0.5) * 0.65,
        vy: 1.15 + rand() * 1.1,
        vz: (rand() - 0.5) * 0.65,
        maxAge: 0.85 + rand() * 0.95,
        startSize: 0.16 + rand() * 0.08,
        endSize: 0.05,
        r: 1.0,
        g: 0.48 + rand() * 0.36,
        b: 0.12 + rand() * 0.08,
        alpha: 0.95,
        gravity: 0.35,
        drag: 0.85,
      },
      true
    );
    if (ok) embers++;
  }

  const smokeCount = 1 + (rand() > 0.45 ? 1 : 0);
  let smoke = 0;
  for (let i = 0; i < smokeCount; i++) {
    const ok = smokePool.emit(
      {
        x: x + (rand() - 0.5) * 0.2,
        y: y + 0.16,
        z: z + (rand() - 0.5) * 0.2,
        vx: 0.18 + (rand() - 0.5) * 0.25,
        vy: 0.72 + rand() * 0.32,
        vz: -0.12 + (rand() - 0.5) * 0.25,
        maxAge: 1.6 + rand() * 0.8,
        startSize: 0.26,
        endSize: 0.95,
        r: 0.72,
        g: 0.68,
        b: 0.64,
        alpha: 0.22,
        gravity: 0.1,
        drag: 0.6,
      },
      false
    );
    if (ok) smoke++;
  }

  return { embers, smoke };
}

export function emitWindGust(
  pool: TransientParticlePool,
  centerX: number,
  centerY: number,
  centerZ: number,
  inAgora: boolean,
  rand: () => number
): number {
  const count = 5 + Math.floor(rand() * 4);
  let emitted = 0;
  for (let i = 0; i < count; i++) {
    const isLeaf = !inAgora && i % 2 === 0;
    const ok = pool.emit(
      {
        x: centerX - 7.5 + (rand() - 0.5) * 8.0,
        y: centerY + (inAgora ? 1.4 + rand() * 2.6 : 1.0 + rand() * 3.2),
        z: centerZ + (rand() - 0.5) * 10.0,
        vx: 2.2 + rand() * 1.4,
        vy: isLeaf ? -0.35 + (rand() - 0.5) * 0.35 : (rand() - 0.5) * 0.28,
        vz: -0.8 + (rand() - 0.5) * 0.9,
        maxAge: 2.4 + rand() * 1.4,
        startSize: isLeaf ? 0.18 + rand() * 0.08 : 0.2 + rand() * 0.14,
        endSize: isLeaf ? 0.14 : 0.42 + rand() * 0.18,
        r: isLeaf ? 0.52 + rand() * 0.12 : 0.96,
        g: isLeaf ? 0.58 + rand() * 0.12 : 0.88,
        b: isLeaf ? 0.44 + rand() * 0.1 : 0.72,
        alpha: isLeaf ? 0.62 : 0.22,
        gravity: isLeaf ? -0.18 : 0.02,
        drag: 0.22,
      },
      false
    );
    if (ok) emitted++;
  }
  return emitted;
}

export function emitLandingSettle(
  pool: TransientParticlePool,
  x: number,
  y: number,
  z: number,
  rand: () => number
): number {
  const count = 6;
  let emitted = 0;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand() * 0.5;
    const speed = 0.6 + rand() * 0.45;
    const ok = pool.emit(
      {
        x: x + Math.cos(a) * 0.35,
        y: y + 0.12,
        z: z + Math.sin(a) * 0.35,
        vx: Math.cos(a) * speed,
        vy: 0.28 + rand() * 0.25,
        vz: Math.sin(a) * speed,
        maxAge: 0.9 + rand() * 0.4,
        startSize: 0.24,
        endSize: 0.75,
        r: 0.86,
        g: 0.79,
        b: 0.66,
        alpha: 0.24,
        gravity: -0.12,
        drag: 1.9,
      },
      true
    );
    if (ok) emitted++;
  }
  return emitted;
}
