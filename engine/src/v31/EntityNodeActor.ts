import * as THREE from 'three';
import { type DotNodeGraphResult, type ExpandedDotNode } from './DotNodeGraph';
import { FaceOrnamentCanvas } from './FaceOrnamentCanvas';
import { MATERIAL_PRESET_META, type MaterialStackLibrary } from './MaterialStackLibrary';
import { type EntityBlueprint, type MaterialPresetId } from './schema';

export interface NodePoseState {
  id: string;
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  rollRad: number;
  dimFactor: number; // 0.70..1.00
  explodeAmount: number; // 0..1
}

export interface EvaluatedEntityPose {
  nodes: NodePoseState[];
  channels: {
    open_state: number;
    aim_vec2: [number, number];
    drive_rms: number;
    mood: 'neutral' | 'curious' | 'joy' | 'focus' | 'alert';
  };
  shadowScale: number;
  shadowOpacity: number;
  phaseLabel: string | null;
}

interface RingBatchItem {
  nodeIndex: number;
  node: ExpandedDotNode;
  layerIndex: number;
  outerR: number;
  innerR: number;
  thickness: number;
  color: THREE.Color;
  isHollow: boolean;
  isInnerDecorative: boolean;
}

const _camPos = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _lookMat = new THREE.Matrix4();
const _upVec = new THREE.Vector3(0, 1, 0);
const _rollQuat = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _instMat = new THREE.Matrix4();
const _instColor = new THREE.Color();

// Shared normalized geometries for instanced batching (1 disc + 1 hollow ring)
let _unitSolidDiscGeo: THREE.BufferGeometry | null = null;
let _unitHollowRingGeo: THREE.BufferGeometry | null = null;

function getUnitSolidDiscGeo(): THREE.BufferGeometry {
  if (_unitSolidDiscGeo) return _unitSolidDiscGeo;
  const s = new THREE.Shape();
  s.absarc(0, 0, 1.0, 0, Math.PI * 2, false);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 1.0,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.032,
    bevelSegments: 2,
    curveSegments: 28,
  });
  g.translate(0, 0, -0.5);
  g.computeVertexNormals();
  _unitSolidDiscGeo = g;
  return g;
}

function getUnitHollowRingGeo(): THREE.BufferGeometry {
  if (_unitHollowRingGeo) return _unitHollowRingGeo;
  const s = new THREE.Shape();
  s.absarc(0, 0, 1.0, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.72, 0, Math.PI * 2, true);
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 1.0,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.028,
    bevelSegments: 2,
    curveSegments: 28,
  });
  g.translate(0, 0, -0.5);
  g.computeVertexNormals();
  _unitHollowRingGeo = g;
  return g;
}

/**
 * Universal v3.1 `EntityNodeActor`:
 * Batches any `DotNodeGraph` into ONE `InstancedMesh` pair (solid + ring) per active
 * `MaterialPresetId`, with zero hardcoded species/rig names inside the renderer.
 * Preserves structural `dot_count_invariant` under LOD pruning, supports live material
 * preset swapping, optional folded paper prow ornament, and altitude-coupled shadows.
 */
export class EntityNodeActor {
  readonly root = new THREE.Group();
  readonly blueprint: EntityBlueprint;
  readonly graph: DotNodeGraphResult;

  private readonly lib: MaterialStackLibrary;
  private readonly batches: Array<{
    preset: MaterialPresetId;
    solidMesh: THREE.InstancedMesh | null;
    ringMesh: THREE.InstancedMesh | null;
    solidItems: RingBatchItem[];
    ringItems: RingBatchItem[];
  }> = [];

  private readonly shadowMesh: THREE.Mesh;
  private readonly aoDropMesh: THREE.InstancedMesh;
  private readonly aoDropItems: Array<{ nodeIndex: number; radius: number }> = [];
  private readonly faceCanvas: FaceOrnamentCanvas | null = null;
  private readonly faceMesh: THREE.Mesh | null = null;
  private readonly faceNodeIndex: number = -1;
  private readonly foldedProwGroup: THREE.Group | null = null;
  private activeMaterialOverride: MaterialPresetId | null = null;
  private lastScreenPx = 120;

  constructor(
    blueprint: EntityBlueprint,
    graph: DotNodeGraphResult,
    lib: MaterialStackLibrary,
    maxAnisotropy = 4
  ) {
    this.blueprint = blueprint;
    this.graph = graph;
    this.lib = lib;

    // Group ring layers by material preset
    const byPreset = new Map<MaterialPresetId, RingBatchItem[]>();
    for (let ni = 0; ni < graph.nodes.length; ni++) {
      const node = graph.nodes[ni];
      const list = byPreset.get(node.material) ?? [];
      for (let li = 0; li < node.ringRadii.length; li++) {
        const rNorm = node.ringRadii[li];
        const isHollow = Boolean(node.ringHollow[li]);
        const hex = node.palette[li % node.palette.length] ?? node.palette[0] ?? '#E85D4A';
        list.push({
          nodeIndex: ni,
          node,
          layerIndex: li,
          outerR: node.radius * rNorm,
          innerR: isHollow ? node.radius * rNorm * 0.72 : 0,
          thickness: Math.max(0.018, node.thickness * (1 - li * 0.04)),
          color: new THREE.Color(hex),
          isHollow,
          isInnerDecorative: li > 1 && node.role !== 'head',
        });
      }
      byPreset.set(node.material, list);

      if (node.faceSpec && !this.faceMesh) {
        this.faceNodeIndex = ni;
      }
      this.aoDropItems.push({ nodeIndex: ni, radius: node.radius * 1.15 });
    }

    // Build ONE InstancedMesh per material preset (solid disc + hollow ring variants)
    const solidGeo = getUnitSolidDiscGeo();
    const ringGeo = getUnitHollowRingGeo();

    for (const [preset, items] of byPreset.entries()) {
      const solidItems = items.filter((it) => !it.isHollow);
      const ringItems = items.filter((it) => it.isHollow);
      const mat = lib.getInstancedMaterial(preset);
      const meta = MATERIAL_PRESET_META[preset];

      let solidMesh: THREE.InstancedMesh | null = null;
      if (solidItems.length > 0) {
        solidMesh = new THREE.InstancedMesh(solidGeo, mat, solidItems.length);
        solidMesh.castShadow = !meta.transparent;
        solidMesh.receiveShadow = true;
        solidMesh.frustumCulled = false;
        solidMesh.renderOrder = meta.sortBackToFront ? 14 : 6;
        this.root.add(solidMesh);
      }

      let ringMesh: THREE.InstancedMesh | null = null;
      if (ringItems.length > 0) {
        ringMesh = new THREE.InstancedMesh(ringGeo, mat, ringItems.length);
        ringMesh.castShadow = !meta.transparent;
        ringMesh.receiveShadow = true;
        ringMesh.frustumCulled = false;
        ringMesh.renderOrder = meta.sortBackToFront ? 15 : 7;
        this.root.add(ringMesh);
      }

      this.batches.push({ preset, solidMesh, ringMesh, solidItems, ringItems });
    }

    // Inter-dot soft directional AO drop shadow plane batch (top-left 45° key light)
    const aoGeo = new THREE.PlaneGeometry(2.2, 2.2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: lib.interRingAoTex,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.aoDropMesh = new THREE.InstancedMesh(aoGeo, aoMat, this.aoDropItems.length);
    this.aoDropMesh.frustumCulled = false;
    this.aoDropMesh.renderOrder = 3;
    this.root.add(this.aoDropMesh);

    // Optional neutral-channel face ornament disc
    if (this.faceNodeIndex >= 0) {
      const fNode = graph.nodes[this.faceNodeIndex];
      const fSpec = fNode.faceSpec!;
      this.faceCanvas = new FaceOrnamentCanvas(fSpec, 512, maxAnisotropy);
      const faceRad = fNode.radius * (fNode.ringRadii[fNode.ringRadii.length - 1] ?? 0.58) * 0.985;
      const faceGeo = new THREE.CircleGeometry(faceRad, 40);
      const faceMat = lib.createFaceMaterial(this.faceCanvas.texture, fNode.material);
      this.faceMesh = new THREE.Mesh(faceGeo, faceMat);
      this.faceMesh.renderOrder = 18;
      this.root.add(this.faceMesh);

      // Optional 3D folded-paper prow ornament (declared purely via blueprint JSON)
      if (fSpec.has_folded_prow) {
        this.foldedProwGroup = this._buildFoldedProw(fSpec.prow_scale ?? 0.18, fSpec.accent_hex ?? '#F0B63A');
        this.faceMesh.add(this.foldedProwGroup);
      }
    }

    // Grounded contact shadow disc
    this.shadowMesh = lib.createContactShadowMesh(0.56 * blueprint.scale_meters, 0.58);
    this.shadowMesh.position.set(0, 0.012, 0);
    this.root.add(this.shadowMesh);
  }

  private _buildFoldedProw(size: number, accentHex: string): THREE.Group {
    const g = new THREE.Group();
    const mkTri = (len: number, halfH: number, depth: number, hex: string, zPos: number) => {
      const s = new THREE.Shape();
      s.moveTo(0, halfH);
      s.lineTo(len, 0);
      s.lineTo(0, -halfH);
      s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.003,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -depth * 0.5);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, this.lib.createPaperMeshMaterial(hex, 'matte_cardstock'));
      mesh.position.z = zPos;
      mesh.castShadow = true;
      return mesh;
    };
    g.add(mkTri(size * 1.12, size * 0.56, 0.036, '#E85D4A', -0.018));
    g.add(mkTri(size * 1.24, size * 0.44, 0.034, accentHex, 0.018));
    const ridge = mkTri(size * 0.80, size * 0.20, 0.022, '#F4E8C9', 0.042);
    ridge.position.y = size * 0.05;
    g.add(ridge);
    return g;
  }

  setMaterialPresetOverride(preset: MaterialPresetId | null): void {
    if (this.activeMaterialOverride === preset) return;
    this.activeMaterialOverride = preset;
    for (const batch of this.batches) {
      const nextPreset = preset ?? batch.preset;
      const mat = this.lib.getInstancedMaterial(nextPreset);
      const meta = MATERIAL_PRESET_META[nextPreset];
      if (batch.solidMesh) {
        batch.solidMesh.material = mat;
        batch.solidMesh.castShadow = !meta.transparent;
        batch.solidMesh.renderOrder = meta.sortBackToFront ? 14 : 6;
      }
      if (batch.ringMesh) {
        batch.ringMesh.material = mat;
        batch.ringMesh.castShadow = !meta.transparent;
        batch.ringMesh.renderOrder = meta.sortBackToFront ? 15 : 7;
      }
    }
    if (this.faceMesh) {
      const mat = this.faceMesh.material as THREE.MeshStandardMaterial;
      const nextP = preset ?? 'matte_cardstock';
      mat.transparent = nextP === 'translucent_vellum';
      mat.opacity = nextP === 'translucent_vellum' ? 0.90 : 1.0;
    }
  }

  getDotCount(): number {
    return this.graph.nodes.length;
  }

  applyPose(
    pose: EvaluatedEntityPose,
    camera: THREE.Camera,
    facingDir: -1 | 1 = 1
  ): void {
    camera.getWorldPosition(_camPos);
    const rootScale = this.root.scale.x || 1;
    const collapseInner = this.lastScreenPx < this.blueprint.lod.collapse_inner_rings_below_px;
    const fadeDeco = this.lastScreenPx < this.blueprint.lod.fade_decorative_clusters_below_px;

    // Estimate projected screen pixel size for structural-safe LOD
    _worldPos.set(0, 1.0 * this.blueprint.scale_meters, 0).multiplyScalar(rootScale).add(this.root.position);
    const dist = Math.max(1.2, _camPos.distanceTo(_worldPos));
    this.lastScreenPx = Math.round((this.blueprint.scale_meters * 560) / dist);

    // Precompute billboard quaternion per node
    const nodeQuats: THREE.Quaternion[] = new Array(pose.nodes.length);
    for (let i = 0; i < pose.nodes.length; i++) {
      const np = pose.nodes[i];
      _worldPos.set(np.x, np.y, np.z).multiplyScalar(rootScale).add(this.root.position);
      _lookMat.lookAt(_camPos, _worldPos, _upVec);
      const q = new THREE.Quaternion().setFromRotationMatrix(_lookMat);

      // Gentle Y-axis fan when Z-exploded for crisp tactile thickness inspection
      if (np.explodeAmount > 0.02) {
        const fanYaw = Math.min(0.46, np.explodeAmount * 0.42);
        const yQ = new THREE.Quaternion().setFromAxisAngle(_upVec, -fanYaw);
        q.multiply(yQ);
      }

      if (Math.abs(np.rollRad) > 1e-4) {
        _rollQuat.setFromAxisAngle(_zAxis, np.rollRad);
        q.multiply(_rollQuat);
      }
      nodeQuats[i] = q;

      // Soft directional drop shadow behind dot
      const ao = this.aoDropItems[i];
      _dummyPos.set(np.x + 0.022, np.y - 0.028, np.z - 0.036);
      const sR = ao.radius * (np.scaleX + np.scaleY) * 0.5;
      _dummyScale.set(sR, sR, 1);
      _instMat.compose(_dummyPos, q, _dummyScale);
      this.aoDropMesh.setMatrixAt(i, _instMat);
    }
    this.aoDropMesh.instanceMatrix.needsUpdate = true;

    // Update all instanced material batches
    for (const batch of this.batches) {
      const fillMesh = (mesh: THREE.InstancedMesh | null, items: RingBatchItem[]) => {
        if (!mesh) return;
        for (let k = 0; k < items.length; k++) {
          const it = items[k];
          const np = pose.nodes[it.nodeIndex];
          const q = nodeQuats[it.nodeIndex];
          const isCulledDeco =
            (collapseInner && it.isInnerDecorative) ||
            (fadeDeco && it.node.lodTier === 'decorative');

          if (isCulledDeco) {
            _dummyScale.set(0.0001, 0.0001, 0.0001);
            _dummyPos.set(np.x, np.y, np.z);
          } else {
            const zStep = it.thickness * 1.04 + np.explodeAmount * 0.125;
            const localZ = it.layerIndex * zStep;
            // Offset along dot's billboarded forward normal (+Z in local node space)
            _dummyPos.set(0, 0, localZ).applyQuaternion(q);
            _dummyPos.x += np.x;
            _dummyPos.y += np.y;
            _dummyPos.z += np.z;
            _dummyScale.set(it.outerR * np.scaleX, it.outerR * np.scaleY, it.thickness);
          }

          _instMat.compose(_dummyPos, q, _dummyScale);
          mesh.setMatrixAt(k, _instMat);

          // Apply far-side dimming (12-30%) + subtle AO darkening on inner depth rings
          _instColor.copy(it.color).multiplyScalar(np.dimFactor);
          mesh.setColorAt(k, _instColor);
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };
      fillMesh(batch.solidMesh, batch.solidItems);
      fillMesh(batch.ringMesh, batch.ringItems);
    }

    // Update neutral-channel face ornament disc
    if (this.faceMesh && this.faceCanvas && this.faceNodeIndex >= 0) {
      const fNode = this.graph.nodes[this.faceNodeIndex];
      const np = pose.nodes[this.faceNodeIndex];
      const q = nodeQuats[this.faceNodeIndex];
      const topIdx = fNode.ringRadii.length - 1;
      const topTh = Math.max(0.018, fNode.thickness * (1 - topIdx * 0.04));
      const zStep = topTh * 1.04 + np.explodeAmount * 0.125;
      const frontZ = topIdx * zStep + topTh * 0.64 + 0.006;

      _dummyPos.set(0, 0, frontZ).applyQuaternion(q);
      this.faceMesh.position.set(np.x + _dummyPos.x, np.y + _dummyPos.y, np.z + _dummyPos.z);
      this.faceMesh.quaternion.copy(q);
      this.faceMesh.scale.set(np.scaleX, np.scaleY, 1);

      if (this.foldedProwGroup) {
        const prowOffset = fNode.radius * 0.88;
        this.foldedProwGroup.position.set(facingDir * prowOffset, -0.015, 0.032);
        this.foldedProwGroup.rotation.z = facingDir < 0 ? Math.PI : 0;
        this.foldedProwGroup.scale.set(1, 1, 1);
      }

      this.faceCanvas.render(pose.channels);
    }

    // Altitude-coupled contact shadow
    this.shadowMesh.visible = this.root.position.y <= 0.45 && pose.shadowOpacity > 0.02;
    this.shadowMesh.scale.set(pose.shadowScale, 1, pose.shadowScale * 0.78);
    (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity = pose.shadowOpacity;
  }

  dispose(): void {
    this.faceCanvas?.dispose();
    if (this.faceMesh) {
      this.faceMesh.geometry.dispose();
      (this.faceMesh.material as THREE.Material).dispose();
    }
    this.aoDropMesh.geometry.dispose();
    (this.aoDropMesh.material as THREE.Material).dispose();
    this.shadowMesh.geometry.dispose();
    (this.shadowMesh.material as THREE.Material).dispose();
  }
}
