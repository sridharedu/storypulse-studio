import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface ActionClipSpec {
  file?: string;
  path?: string;
  duration?: number;
  durationSec?: number;
  fps?: number;
  layer?: 'base' | 'upper';
  strideMeters: number;
  naturalSpeedMps?: number;
  loop: boolean;
  upperBodyOnly?: boolean;
  boneMask?: string[];
  phases?: { takeoff: number; apex: number; land: number };
}

export interface ActionManifest {
  skeleton: string;
  fps: number;
  actions: Record<string, ActionClipSpec>;
}

export interface LoadedAction {
  id: string;
  spec: ActionClipSpec;
  clip: THREE.AnimationClip;
}

/**
 * Loads normalized humanoid silhouette base GLB + In-Place animation clips once,
 * filtering upper-body clip tracks by `boneMask` at load time for clean mixing.
 */
export class ActionRegistry {
  private readonly loader = new GLTFLoader();
  private baseGltf: GLTF | null = null;
  private manifest: ActionManifest | null = null;
  private readonly actions = new Map<string, LoadedAction>();

  async loadHumanoidLibrary(baseRoot = '/assets/rigs/humanoid'): Promise<void> {
    const [baseGltf, manifestRes] = await Promise.all([
      this.loader.loadAsync(`${baseRoot}/base_silhouette.glb`),
      fetch(`${baseRoot}/actions/action_manifest.json`),
    ]);
    if (!manifestRes.ok) {
      throw new Error(`Failed to load action_manifest.json (${manifestRes.status})`);
    }
    this.baseGltf = baseGltf;
    this.manifest = (await manifestRes.json()) as ActionManifest;

    const entries = Object.entries(this.manifest.actions);
    await Promise.all(
      entries.map(async ([id, spec]) => {
        const relPath = spec.file ?? spec.path;
        if (!relPath) return;
        const gltf = await this.loader.loadAsync(`${baseRoot}/${relPath}`);
        const rawClip = gltf.animations[0];
        if (!rawClip) return;

        let clip = rawClip.clone();
        clip.name = id;

        // Strip child-bone .position and all .scale tracks so every clip matches base_silhouette.glb bone lengths cleanly
        const isUpper = spec.layer === 'upper' || spec.upperBodyOnly;
        const allowed = isUpper && spec.boneMask?.length ? new Set(spec.boneMask) : null;
        const filteredTracks = clip.tracks.filter((tr) => {
          const [bonePart, prop] = tr.name.split('.');
          if (prop === 'scale') return false;
          if (prop === 'position' && bonePart !== 'mixamorigHips') return false;
          if (allowed && !allowed.has(bonePart)) return false;
          return true;
        });
        clip = new THREE.AnimationClip(id, clip.duration, filteredTracks);
        this.actions.set(id, { id, spec, clip });
      })
    );
  }

  instantiateHumanoidRoot(): THREE.Object3D {
    if (!this.baseGltf) {
      throw new Error('ActionRegistry.loadHumanoidLibrary() must be called first');
    }
    return cloneSkinned(this.baseGltf.scene);
  }

  getAction(id: string): LoadedAction | null {
    return this.actions.get(id) ?? null;
  }

  async loadGlb(url: string): Promise<GLTF> {
    return this.loader.loadAsync(url);
  }
}
