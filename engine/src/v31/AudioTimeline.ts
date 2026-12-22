import { expandDotNodeGraph } from './DotNodeGraph';
import { SolverPipeline, type SolverAudioEvent } from './SolverPipeline';
import { type EntityBlueprint, type SceneIR, validateEntityBlueprint, validateSceneIR } from './schema';

export interface TimelineAudioEvent extends SolverAudioEvent {
  shot_id: string;
  entity_id: string;
  pan: number;
}

/** Collect the same solver events used by the runtime on the global scene clock. */
export function compileAudioTimeline(scene: SceneIR, blueprints: Record<string, EntityBlueprint>) {
  const sceneCheck = validateSceneIR(scene, blueprints);
  if (!sceneCheck.valid || scene.fps !== 24) throw new Error('A valid 24fps SceneIR is required.');
  const pipelines = new Map<string, SolverPipeline>();
  for (const [id, bp] of Object.entries(blueprints)) {
    if (!validateEntityBlueprint(bp).valid) throw new Error(`Invalid blueprint: ${id}`);
    pipelines.set(id, new SolverPipeline(bp, expandDotNodeGraph(bp)));
  }
  const events: TimelineAudioEvent[] = [];
  let cursor = 0;
  for (const shot of scene.shots) {
    for (const entity of shot.entities) {
      const pipeline = pipelines.get(entity.blueprint_ref);
      if (!pipeline) throw new Error(`Unknown blueprint: ${entity.blueprint_ref}`);
      const end = Math.min(shot.duration_sec, entity.despawn_t ?? shot.duration_sec);
      const allKeys = [...(entity.state_keys ?? [])].sort((a, b) => a.t - b.t);
      const initialState = allKeys.filter((key) => key.t <= entity.spawn_t).at(-1)?.state
        ?? entity.solver_state;
      const keys = allKeys.filter((key) => key.t > entity.spawn_t && key.t < end);
      const segments = [
        { t: entity.spawn_t, state: initialState },
        ...keys.map((key) => ({ t: key.t, state: key.state })),
      ];
      for (let i = 0; i < segments.length; i++) {
        const segment = segments[i];
        const until = segments[i + 1]?.t ?? end;
        for (const event of pipeline.collectAudioEvents(shot.duration_sec, segment.state, scene.fps)) {
          if (event.t < segment.t || event.t >= until) continue;
          const u = Math.max(0, Math.min(1, (event.t - entity.spawn_t) / Math.max(0.01, end - entity.spawn_t)));
          const x = entity.init_pos[0] + ((entity.to_pos?.[0] ?? entity.init_pos[0]) - entity.init_pos[0]) * u;
          events.push({ ...event, t: cursor + event.t, shot_id: shot.id, entity_id: entity.id,
            pan: Math.max(-1, Math.min(1, x / 6)) });
        }
      }
    }
    cursor += shot.duration_sec;
  }
  return { project_id: scene.project_id, fps: scene.fps, duration_sec: cursor,
    events: events.sort((a, b) => a.t - b.t || a.entity_id.localeCompare(b.entity_id)) };
}
