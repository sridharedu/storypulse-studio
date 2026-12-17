import { clamp, lerp } from '../core/SeededRandom';

export type ActorFacing = 1 | -1;

export type CommandKind =
  | 'idle'
  | 'walk'
  | 'run'
  | 'lowJump'
  | 'jump'
  | 'highJump'
  | 'crouch'
  | 'freeze'
  | 'turn'
  | 'sweep';

export interface TimelineCommand {
  kind: CommandKind;
  duration?: number;
  targetX?: number;
  dx?: number;
  z?: number;
  facing?: ActorFacing;
  upperSweep?: boolean;
  speedMps?: number;
  peakHeight?: number;
}

export interface CompiledSegment {
  readonly startTime: number;
  readonly endTime: number;
  readonly kind: CommandKind;
  readonly baseClip: string;
  readonly upperClip: string | null;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly facing0: ActorFacing;
  readonly facing1: ActorFacing;
  readonly strideMeters: number;
  readonly peakHeight: number;
  readonly isJump: boolean;
  readonly isFrozen: boolean;
  readonly distAtStart: number;
}

export interface SampledTransform {
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  facing: ActorFacing;
}

export interface SampledActions {
  baseClip: string;
  baseTime: number;
  baseWeight: number;
  crossfadeClip: string | null;
  crossfadeTime: number;
  crossfadeWeight: number;
  upperClip: string | null;
  upperTime: number;
  upperWeight: number;
}

// Segment format used directly by declarative scenes/ep01_forbidden_jungle/scene.json
export interface ActionSegment {
  t0: number;
  t1: number;
  action: 'hidden' | 'idle_shiver' | 'walk' | 'slow_run' | 'run' | 'injured_run' | 'backward_walk' | 'lowJump' | 'jump' | 'highJump' | 'hiding';
  x0: number;
  x1: number;
  facing?: ActorFacing;
  upperAction?: 'upper_torch_sweep' | 'upper_look_back' | null;
  peakHeight?: number;
  torchPower?: number;
  torchTargetOffset?: [number, number];
  jitter?: boolean;
}

export interface EvaluatedActorPose {
  hidden: boolean;
  x: number;
  yOffset: number;
  facing: ActorFacing;
  baseAction: string;
  baseTime: number;
  upperAction: string | null;
  upperTime: number;
  upperWeight: number;
  torchPower: number;
  torchAimOffset: [number, number];
}

const JUMP_SPECS: Record<string, { peak: number; dur: number }> = {
  lowJump: { peak: 0.45, dur: 0.55 },
  jump: { peak: 0.85, dur: 0.75 },
  highJump: { peak: 0.85, dur: 0.90 },
};

const COMMAND_TO_CLIP: Record<CommandKind, string> = {
  idle: 'idle_shiver',
  walk: 'walk',
  run: 'run',
  lowJump: 'jump_base',
  jump: 'jump_base',
  highJump: 'jump_base',
  crouch: 'hiding',
  freeze: 'idle_shiver',
  turn: 'idle_shiver',
  sweep: 'idle_shiver',
};

/**
 * Stateless, immutable timeline compiler and sampler.
 * Every query (sampleTransformAt / sampleActionsAt) depends strictly on time `t`
 * for 100% deterministic forward and backward frame scrubbing.
 */
export class TimelineEvaluator {
  readonly segments: readonly CompiledSegment[];
  readonly totalDuration: number;

  private constructor(segments: readonly CompiledSegment[]) {
    this.segments = Object.freeze(segments.slice());
    this.totalDuration = segments.length > 0 ? segments[segments.length - 1].endTime : 0;
  }

  static compile(
    commands: readonly TimelineCommand[],
    opts?: {
      startX?: number;
      startZ?: number;
      startFacing?: ActorFacing;
      getStrideMeters?: (clipName: string) => number;
    }
  ): TimelineEvaluator {
    const getStride = opts?.getStrideMeters ?? ((id) => (id === 'run' ? 2.6 : 1.32));
    let curT = 0;
    let curX = opts?.startX ?? 0;
    let curZ = opts?.startZ ?? 0;
    let curFacing: ActorFacing = opts?.startFacing ?? 1;
    let cumulativeDist = 0;

    const compiled: CompiledSegment[] = [];

    for (const cmd of commands) {
      const jumpSpec = JUMP_SPECS[cmd.kind];
      const isJump = Boolean(jumpSpec);
      const baseClip = COMMAND_TO_CLIP[cmd.kind] ?? 'idle_shiver';
      const upperClip = cmd.kind === 'sweep' || cmd.upperSweep ? 'upper_torch_sweep' : null;
      const defaultDur = jumpSpec?.dur ?? (cmd.kind === 'turn' ? 0.35 : 1.0);
      const dur = Math.max(1e-3, cmd.duration ?? defaultDur);

      const nextX =
        cmd.targetX !== undefined
          ? cmd.targetX
          : cmd.dx !== undefined
          ? curX + cmd.dx
          : cmd.speedMps !== undefined
          ? curX + curFacing * cmd.speedMps * dur
          : curX;

      const nextZ = cmd.z !== undefined ? cmd.z : curZ;
      const nextFacing: ActorFacing =
        cmd.facing ?? (Math.abs(nextX - curX) > 1e-4 ? (nextX >= curX ? 1 : -1) : curFacing);

      const strideMeters = cmd.kind === 'walk' || cmd.kind === 'run' ? getStride(baseClip) : 0;
      const seg: CompiledSegment = Object.freeze({
        startTime: curT,
        endTime: curT + dur,
        kind: cmd.kind,
        baseClip,
        upperClip,
        x0: curX,
        x1: nextX,
        z0: curZ,
        z1: nextZ,
        facing0: curFacing,
        facing1: nextFacing,
        strideMeters,
        peakHeight: cmd.peakHeight ?? jumpSpec?.peak ?? 0,
        isJump,
        isFrozen: cmd.kind === 'freeze',
        distAtStart: cumulativeDist,
      });

      compiled.push(seg);
      cumulativeDist += Math.abs(nextX - curX);
      curT += dur;
      curX = nextX;
      curZ = nextZ;
      curFacing = nextFacing;
    }

    return new TimelineEvaluator(compiled);
  }

  private _segmentAt(t: number): { seg: CompiledSegment; idx: number; u: number } | null {
    if (this.segments.length === 0) return null;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (t <= seg.endTime || i === this.segments.length - 1) {
        const dur = Math.max(1e-4, seg.endTime - seg.startTime);
        return { seg, idx: i, u: clamp((t - seg.startTime) / dur, 0, 1) };
      }
    }
    return null;
  }

  sampleTransformAt(t: number, groundYFn: (x: number) => number = () => 0): SampledTransform {
    const found = this._segmentAt(t);
    if (!found) {
      return { x: 0, y: groundYFn(0), z: 0, facingYaw: Math.PI * 0.5, facing: 1 };
    }
    const { seg, u } = found;
    const x = lerp(seg.x0, seg.x1, u);
    const z = lerp(seg.z0, seg.z1, u);
    const gy = groundYFn(x);
    const jumpY = seg.isJump ? 4.0 * seg.peakHeight * u * (1.0 - u) : 0.0;

    const yaw0 = seg.facing0 >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    const yaw1 = seg.facing1 >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    const facingYaw = seg.kind === 'turn' ? lerp(yaw0, yaw1, u) : yaw1;
    const facing: ActorFacing = seg.kind === 'turn' && u < 0.5 ? seg.facing0 : seg.facing1;

    return { x, y: gy + jumpY, z, facingYaw, facing };
  }

  sampleActionsAt(
    t: number,
    getClipDuration: (clipName: string) => number = (id) => (id === 'jump_base' ? 1.883 : 1.0)
  ): SampledActions {
    const found = this._segmentAt(t);
    if (!found) {
      return {
        baseClip: 'idle_shiver',
        baseTime: t,
        baseWeight: 1,
        crossfadeClip: null,
        crossfadeTime: 0,
        crossfadeWeight: 0,
        upperClip: null,
        upperTime: 0,
        upperWeight: 0,
      };
    }

    const { seg, idx, u } = found;
    const clipDur = Math.max(0.1, getClipDuration(seg.baseClip));

    let baseTime = 0;
    if (seg.isJump) {
      baseTime = clamp(u, 0, 0.999) * clipDur;
    } else if (seg.isFrozen) {
      baseTime = 0;
    } else if (seg.strideMeters > 0.05 && Math.abs(seg.x1 - seg.x0) > 0.01) {
      // Strictly lock clip phase to cumulative distance traveled / strideMeters -> zero foot sliding
      const distTraveled = seg.distAtStart + Math.abs(seg.x1 - seg.x0) * u;
      baseTime = ((distTraveled / seg.strideMeters) % 1.0) * clipDur;
    } else {
      const localT = Math.max(0, t - seg.startTime);
      baseTime = localT % clipDur;
    }

    // Smooth crossfade out of previous segment within first 0.14s if clip changes
    let crossfadeClip: string | null = null;
    let crossfadeTime = 0;
    let crossfadeWeight = 0;
    let baseWeight = 1.0;

    if (idx > 0 && !seg.isJump && !seg.isFrozen) {
      const prev = this.segments[idx - 1];
      const elapsedInSeg = t - seg.startTime;
      const blendWin = 0.14;
      if (prev.baseClip !== seg.baseClip && elapsedInSeg >= 0 && elapsedInSeg < blendWin) {
        const wPrev = 1.0 - elapsedInSeg / blendWin;
        crossfadeClip = prev.baseClip;
        crossfadeTime = Math.max(0.05, getClipDuration(prev.baseClip) * 0.98);
        crossfadeWeight = wPrev;
        baseWeight = 1.0 - wPrev;
      }
    }

    let upperTime = 0;
    let upperWeight = 0;
    if (seg.upperClip) {
      const uDur = Math.max(0.1, getClipDuration(seg.upperClip));
      upperTime = Math.max(0, t - seg.startTime) % uDur;
      upperWeight = 1.0;
    }

    return {
      baseClip: seg.baseClip,
      baseTime,
      baseWeight,
      crossfadeClip,
      crossfadeTime,
      crossfadeWeight,
      upperClip: seg.upperClip,
      upperTime,
      upperWeight,
    };
  }

  /**
   * Direct evaluator for declarative scene.json `rajuSegments` / `meenaSegments`.
   */
  static evaluateHumanoidSegments(
    t: number,
    segments: ActionSegment[],
    getStrideMeters: (actionId: string) => number,
    getClipDuration: (actionId: string) => number
  ): EvaluatedActorPose {
    if (!segments.length) {
      return {
        hidden: false,
        x: 0,
        yOffset: 0,
        facing: 1,
        baseAction: 'idle_shiver',
        baseTime: t % Math.max(0.1, getClipDuration('idle_shiver')),
        upperAction: null,
        upperTime: 0,
        upperWeight: 0,
        torchPower: 0.85,
        torchAimOffset: [4.2, 0.3],
      };
    }

    let chosen = segments[segments.length - 1];
    let u = 1.0;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (t <= seg.t1 || i === segments.length - 1) {
        chosen = seg;
        const dur = Math.max(1e-4, seg.t1 - seg.t0);
        u = clamp((t - seg.t0) / dur, 0, 1);
        break;
      }
    }

    if (chosen.action === 'hidden') {
      return {
        hidden: true,
        x: chosen.x0,
        yOffset: 0,
        facing: chosen.facing ?? 1,
        baseAction: 'idle_shiver',
        baseTime: 0,
        upperAction: null,
        upperTime: 0,
        upperWeight: 0,
        torchPower: 0,
        torchAimOffset: [4.0, 0.0],
      };
    }

    const facing: ActorFacing = chosen.facing ?? (chosen.x1 >= chosen.x0 ? 1 : -1);
    const isJump = chosen.action === 'lowJump' || chosen.action === 'jump' || chosen.action === 'highJump';
    const x = lerp(chosen.x0, chosen.x1, u);

    let yOffset = 0;
    let baseAction: string = chosen.action;
    let baseTime = 0;

    if (isJump) {
      baseAction = 'jump_base';
      const maxCap = chosen.action === 'lowJump' ? 0.45 : 0.85;
      const peak = Math.min(maxCap, chosen.peakHeight ?? JUMP_SPECS[chosen.action]?.peak ?? 0.85);
      yOffset = 4.0 * peak * u * (1.0 - u);
      const clipDur = Math.max(0.1, getClipDuration('jump_base'));
      baseTime = clamp(u, 0, 0.999) * clipDur;
    } else if (chosen.action === 'hiding') {
      // Non-looping crouch: transition into crouched posture (~42% of Hiding.fbx) and hold steady!
      const clipDur = Math.max(0.1, getClipDuration('hiding'));
      const elapsed = Math.max(0, t - chosen.t0);
      baseTime = Math.min(elapsed * 0.85, clipDur * 0.42);
    } else {
      const stride = getStrideMeters(baseAction);
      const clipDur = Math.max(0.1, getClipDuration(baseAction));
      const dist = Math.abs(x - chosen.x0);
      if (stride > 0.05 && Math.abs(chosen.x1 - chosen.x0) > 0.01) {
        const cycles = dist / stride;
        baseTime = (cycles % 1.0) * clipDur;
      } else {
        baseTime = (((t - chosen.t0) % clipDur) + clipDur) % clipDur;
      }
    }

    const upperAction = chosen.upperAction ?? null;
    let upperTime = 0;
    let upperWeight = 0;
    if (upperAction) {
      const uDur = Math.max(0.1, getClipDuration(upperAction));
      upperTime = (((t - chosen.t0) % uDur) + uDur) % uDur;
      upperWeight = 1.0;
    }

    let aim: [number, number] = chosen.torchTargetOffset ?? [4.2 * facing, -0.35];
    if (chosen.jitter) {
      aim = [
        aim[0] + Math.sin(t * 27.0) * 0.35,
        aim[1] + Math.cos(t * 31.0) * 0.28,
      ];
    }

    return {
      hidden: false,
      x,
      yOffset,
      facing,
      baseAction,
      baseTime,
      upperAction,
      upperTime,
      upperWeight,
      torchPower: chosen.torchPower ?? 0.88,
      torchAimOffset: aim,
    };
  }
}
