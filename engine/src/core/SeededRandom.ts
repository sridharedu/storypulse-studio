/**
 * Mulberry32 stateless deterministic PRNG.
 * Guarantees bit-identical rain, dust, and shiver offsets for any frame index N.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const d = e1 - e0;
  if (Math.abs(d) < 1e-6) return x < e0 ? 0 : 1;
  const u = clamp((x - e0) / d, 0, 1);
  return u * u * (3 - 2 * u);
}
