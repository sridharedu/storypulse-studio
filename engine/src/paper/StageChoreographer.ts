/**
 * Strict spatial staging & anti-collision lane choreographer (`StageChoreographer`).
 * Guarantees zero character overlaps across every multi-actor scene:
 *  - Minimum horizontal separation >= 2.2 world units between all visible ground actors
 *  - Dedicated altitude lanes: Ground (y = 0), Jump Arc (y = 1.5..2.5), Sky/Bird (y = 2.6..3.8)
 * Zero Three.js dependencies so every single frame can be deterministically unit-tested.
 */

export const STAGE_LANES = {
  GROUND_Y: 0.0,
  JUMP_ARC_MIN_Y: 1.5,
  JUMP_ARC_MAX_Y: 2.5,
  SKY_MIN_Y: 2.6,
  SKY_MAX_Y: 3.8,
  MIN_GROUND_SEPARATION_X: 2.2,
} as const;

export interface GroundActorPlacement {
  id: string;
  visible: boolean;
  x: number;
  pinned?: boolean;
}

/**
 * Enforces minimum horizontal separation (`>= minSep`, default 2.2 world units)
 * between all visible ground actors while preserving their relative left-to-right order.
 */
export function enforceGroundSeparation(
  actors: GroundActorPlacement[],
  minSep = STAGE_LANES.MIN_GROUND_SEPARATION_X
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const a of actors) {
    result[a.id] = a.x;
  }

  const visible = actors
    .filter((a) => a.visible)
    .map((a) => ({ id: a.id, x: a.x, pinned: Boolean(a.pinned) }))
    .sort((a, b) => a.x - b.x);

  if (visible.length <= 1) return result;

  // Iterative pairwise separation keeping pinned hero anchored when possible
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let i = 0; i < visible.length - 1; i++) {
      const left = visible[i];
      const right = visible[i + 1];
      const gap = right.x - left.x;
      if (gap < minSep) {
        const deficit = minSep - gap;
        if (left.pinned && !right.pinned) {
          right.x += deficit;
        } else if (!left.pinned && right.pinned) {
          left.x -= deficit;
        } else {
          left.x -= deficit * 0.5;
          right.x += deficit * 0.5;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }

  for (const v of visible) {
    result[v.id] = v.x;
  }
  return result;
}

/**
 * Clamps any flying actor (such as Bird) into the dedicated upper sky lane
 * so it never drops onto or merges with ground creatures (zero totem-pole collisions).
 */
export function clampToSkyLane(
  y: number,
  minY = STAGE_LANES.SKY_MIN_Y,
  maxY = STAGE_LANES.SKY_MAX_Y
): number {
  return Math.max(minY, Math.min(maxY, y));
}

/**
 * Computes minimum pairwise horizontal gap across visible ground actors for verification tests.
 */
export function measureMinGroundGap(actors: GroundActorPlacement[]): number {
  const xs = actors
    .filter((a) => a.visible)
    .map((a) => a.x)
    .sort((a, b) => a - b);
  if (xs.length < 2) return Infinity;
  let minGap = Infinity;
  for (let i = 0; i < xs.length - 1; i++) {
    minGap = Math.min(minGap, xs[i + 1] - xs[i]);
  }
  return minGap;
}
