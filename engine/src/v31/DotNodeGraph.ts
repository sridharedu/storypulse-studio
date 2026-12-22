import {
  type EntityBlueprint,
  type FaceOrnamentSpec,
  type LodTier,
  type MaterialPresetId,
  type TopologyAnchorNodeSpec,
  type TopologyGroupSpec,
} from './schema';

export interface ExpandedDotNode {
  id: string;
  groupId: string | null;
  parentId: string | null;
  order: number;
  primitive: TopologyAnchorNodeSpec['primitive'] | TopologyGroupSpec['primitive'];
  role: TopologyAnchorNodeSpec['role'];
  localOffset: [number, number, number]; // scaled world meters relative to entity origin
  radius: number; // world meters
  scaleXY: [number, number];
  ringRadii: number[]; // normalized 0..1 relative to outer radius
  ringHollow: boolean[];
  thickness: number; // world meters
  zGap: number; // world meters
  bevel: number; // world meters
  lodTier: LodTier;
  material: MaterialPresetId;
  palette: string[];
  farSide: boolean;
  rollRad: number;
  symmetrySide: -1 | 0 | 1;
  segmentIndex: number;
  segmentCount: number;
  channelBindings: Array<'open_state' | 'aim_vec2' | 'drive_rms'>;
  faceSpec?: FaceOrnamentSpec;
}

export interface DotNodeGraphResult {
  blueprintId: string;
  nodes: ExpandedDotNode[];
  nodeById: Map<string, ExpandedDotNode>;
  groupNodes: Map<string, string[]>;
  structuralCount: number;
  decorativeCount: number;
  invariantMatches: boolean;
}

function seededRand(seed: number): () => number {
  let s = (Math.floor(seed) >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function sampleCatmullRom3(
  pts: Array<[number, number, number]>,
  u: number
): [number, number, number] {
  if (pts.length === 0) return [0, 0, 0];
  if (pts.length === 1) return pts[0];
  const maxSeg = pts.length - 1;
  const scaled = Math.max(0, Math.min(maxSeg, u * maxSeg));
  const i = Math.min(maxSeg - 1, Math.floor(scaled));
  const t = scaled - i;

  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[Math.min(maxSeg, i + 1)];
  const p3 = pts[Math.min(maxSeg, i + 2)];

  const t2 = t * t;
  const t3 = t2 * t;
  const evalAxis = (a: number, b: number, c: number, d: number) =>
    0.5 *
    (2 * b +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t2 +
      (-a + 3 * b - 3 * c + d) * t3);

  return [
    evalAxis(p0[0], p1[0], p2[0], p3[0]),
    evalAxis(p0[1], p1[1], p2[1], p3[1]),
    evalAxis(p0[2], p1[2], p2[2], p3[2]),
  ];
}

/**
 * Pure recursive expander compiling any v3.1 `EntityBlueprint` into a flat,
 * deterministic `DotNodeGraph` supporting all 6 universal topology primitives:
 *  - AnchorNode
 *  - SymmetryBranch (bilateral / radial / vertical)
 *  - SplineChain (Catmull-Rom tapering chains)
 *  - ClusterField (deterministic Poisson-like disk distribution)
 *  - LatticeArray (rows x cols grid)
 *  - ParallaxSlice (depth-stepped Z-stacked sheets)
 */
export function expandDotNodeGraph(blueprint: EntityBlueprint): DotNodeGraphResult {
  const s = blueprint.scale_meters;
  const nodes: ExpandedDotNode[] = [];
  const nodeById = new Map<string, ExpandedDotNode>();
  const groupNodes = new Map<string, string[]>();

  const pushNode = (node: ExpandedDotNode) => {
    nodes.push(node);
    nodeById.set(node.id, node);
    if (node.groupId) {
      const list = groupNodes.get(node.groupId) ?? [];
      list.push(node.id);
      groupNodes.set(node.groupId, list);
    }
  };

  // 1. Direct AnchorNodes
  for (const raw of blueprint.topology.nodes) {
    const parentNode = raw.parent ? nodeById.get(raw.parent) : undefined;
    const baseOffset: [number, number, number] = parentNode ? parentNode.localOffset : [0, 0, 0];
    pushNode({
      id: raw.id,
      groupId: null,
      parentId: raw.parent,
      order: nodes.length,
      primitive: 'AnchorNode',
      role: raw.role ?? 'body',
      localOffset: [
        baseOffset[0] + raw.local_offset_ratio[0] * s,
        baseOffset[1] + raw.local_offset_ratio[1] * s,
        baseOffset[2] + raw.local_offset_ratio[2] * s,
      ],
      radius: raw.radius_ratio * s,
      scaleXY: raw.scale_xy ?? [1, 1],
      ringRadii: [...raw.ring_radii],
      ringHollow: [...raw.ring_hollow],
      thickness: raw.thickness_ratio * s,
      zGap: raw.z_gap_ratio * s,
      bevel: raw.bevel_ratio * s,
      lodTier: raw.lod_tier,
      material: raw.material,
      palette: [...raw.palette],
      farSide: Boolean(raw.far_side),
      rollRad: ((raw.roll_deg ?? 0) * Math.PI) / 180,
      symmetrySide: 0,
      segmentIndex: 0,
      segmentCount: 1,
      channelBindings: raw.channel_bindings ? [...raw.channel_bindings] : [],
      faceSpec: raw.face_spec ? { ...raw.face_spec } : undefined,
    });
  }

  // 2. Recursive Group Primitives
  for (const grp of blueprint.topology.groups) {
    const parentNode = nodeById.get(grp.parent);
    const anchor: [number, number, number] = parentNode ? parentNode.localOffset : [0, 0, 0];
    const origin: [number, number, number] = [
      anchor[0] + grp.socket_offset_ratio[0] * s,
      anchor[1] + grp.socket_offset_ratio[1] * s,
      anchor[2] + grp.socket_offset_ratio[2] * s,
    ];
    const material = grp.material ?? blueprint.style.default_material;
    const basePalette = grp.palette && grp.palette.length > 0 ? grp.palette : ['#E85D4A', '#F0B63A'];
    const thickness = (grp.thickness_ratio ?? 0.042) * s;
    const zGap = (grp.z_gap_ratio ?? 0.014) * s;
    const bevel = (grp.bevel_ratio ?? 0.008) * s;

    if (grp.primitive === 'SymmetryBranch') {
      const branches = Math.max(1, grp.params.count ?? 2);
      const segs = Math.max(1, grp.params.segments ?? 1);
      const symmetry = grp.params.symmetry ?? 'bilateral';
      const segOffsets = grp.params.segment_offsets_ratio ?? [];
      const segRadii = grp.params.segment_radii_ratio ?? [0.095];
      const segScales = grp.params.segment_scale_xy ?? [];
      const segRoles = grp.params.segment_roles ?? [];
      const ringRadii = grp.params.segment_ring_radii ?? [1.0, 0.62];
      const ringHollow = grp.params.segment_ring_hollow ?? [false, false];
      const segPalettes = grp.params.segment_palettes ?? [];

      for (let b = 0; b < branches; b++) {
        const side: -1 | 0 | 1 =
          symmetry === 'bilateral' ? (b === 0 ? -1 : 1) : 0;
        const radialAng = (b / branches) * Math.PI * 2;
        const isFar = Boolean(grp.params.far_side_branch && b === 0);

        for (let k = 0; k < segs; k++) {
          const off = segOffsets[k] ?? [0.15 * (k + 1), -0.25 * (k + 1), 0];
          let lx = origin[0];
          let ly = origin[1];
          let lz = origin[2];

          if (symmetry === 'bilateral') {
            lx += off[0] * side * s;
            ly += off[1] * s;
            lz += (off[2] + (side > 0 ? 0.01 : -0.01)) * s;
          } else if (symmetry === 'radial') {
            const rad = off[0] * s;
            lx += Math.cos(radialAng) * rad;
            ly += off[1] * s + Math.sin(radialAng) * off[2] * s;
            lz += Math.sin(radialAng) * rad * 0.25;
          } else {
            lx += off[0] * s;
            ly += off[1] * (k + 1) * s;
            lz += off[2] * s;
          }

          const pal = segPalettes[k] ?? basePalette;
          const isTerminal = k === segs - 1;
          const mult = isTerminal ? blueprint.style.effector_scale_mult : 1.0;
          const rad = (segRadii[k] ?? segRadii[segRadii.length - 1] ?? 0.09) * s * mult;
          const scaleXY = segScales[k] ?? [1, 1];
          const suffix = symmetry === 'bilateral' ? (side < 0 ? 'l' : 'r') : `b${b}`;

          pushNode({
            id: `${grp.emits_node_prefix}_${suffix}_${k}`,
            groupId: grp.id,
            parentId: grp.parent,
            order: nodes.length,
            primitive: 'SymmetryBranch',
            role: segRoles[k] ?? (isTerminal ? 'effector' : 'limb'),
            localOffset: [lx, ly, lz],
            radius: rad,
            scaleXY,
            ringRadii: [...ringRadii],
            ringHollow: [...ringHollow],
            thickness,
            zGap,
            bevel,
            lodTier: grp.lod_tier,
            material,
            palette: [...pal],
            farSide: isFar,
            rollRad: ((grp.params.roll_deg ?? 0) * side * Math.PI) / 180,
            symmetrySide: side,
            segmentIndex: k,
            segmentCount: segs,
            channelBindings: [],
          });
        }
      }
    } else if (grp.primitive === 'SplineChain') {
      const count = Math.max(2, grp.params.count ?? 6);
      const pts = grp.params.control_points_ratio ?? [
        [0, 0, 0],
        [0.3, -0.4, 0],
        [-0.2, -0.8, 0],
      ];
      const r0 = (grp.params.radius_start_ratio ?? 0.13) * s;
      const r1 = (grp.params.radius_end_ratio ?? 0.06) * s;
      const ringRadii = grp.params.segment_ring_radii ?? [1.0, 0.62];
      const ringHollow = grp.params.segment_ring_hollow ?? [false, false];

      for (let i = 0; i < count; i++) {
        const u = i / Math.max(1, count - 1);
        const p = sampleCatmullRom3(pts, u);
        const r = r0 + (r1 - r0) * u;
        const c1 = basePalette[i % basePalette.length];
        const c2 = basePalette[(i + 2) % basePalette.length];
        pushNode({
          id: `${grp.emits_node_prefix}_${i}`,
          groupId: grp.id,
          parentId: grp.parent,
          order: nodes.length,
          primitive: 'SplineChain',
          role: 'spine',
          localOffset: [origin[0] + p[0] * s, origin[1] + p[1] * s, origin[2] + p[2] * s],
          radius: r,
          scaleXY: [1, 1],
          ringRadii: [...ringRadii],
          ringHollow: [...ringHollow],
          thickness,
          zGap,
          bevel,
          lodTier: grp.lod_tier,
          material,
          palette: [c1, c2],
          farSide: p[2] < -0.05,
          rollRad: 0,
          symmetrySide: 0,
          segmentIndex: i,
          segmentCount: count,
          channelBindings: [],
        });
      }
    } else if (grp.primitive === 'ClusterField') {
      const targetCount = Math.max(1, grp.params.count ?? 8);
      const spread = (grp.params.spread_radius_ratio ?? 0.55) * s;
      const minSpacing = (grp.params.min_spacing_ratio ?? 0.14) * s;
      const [rMin, rMax] = grp.params.item_radius_range ?? [0.06, 0.11];
      const rand = seededRand(grp.params.seed ?? blueprint.rng_seed + 101);
      const placed: Array<[number, number]> = [];
      let guard = 0;

      while (placed.length < targetCount && guard < targetCount * 28) {
        guard++;
        const ang = rand() * Math.PI * 2;
        const rad = Math.sqrt(rand()) * spread;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        let tooClose = false;
        for (const [ex, ey] of placed) {
          if (Math.hypot(px - ex, py - ey) < minSpacing) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        placed.push([px, py]);
      }
      // Guarantee exact node count even if packing is tight
      while (placed.length < targetCount) {
        const a = (placed.length / targetCount) * Math.PI * 2;
        placed.push([Math.cos(a) * spread * 0.65, Math.sin(a) * spread * 0.65]);
      }

      placed.forEach(([px, py], i) => {
        const r = (rMin + rand() * (rMax - rMin)) * s;
        pushNode({
          id: `${grp.emits_node_prefix}_${i}`,
          groupId: grp.id,
          parentId: grp.parent,
          order: nodes.length,
          primitive: 'ClusterField',
          role: 'ornament',
          localOffset: [origin[0] + px, origin[1] + py, origin[2] + (rand() - 0.5) * 0.08 * s],
          radius: r,
          scaleXY: [1, 1],
          ringRadii: grp.params.segment_ring_radii ?? [1.0, 0.58],
          ringHollow: grp.params.segment_ring_hollow ?? [false, false],
          thickness,
          zGap,
          bevel,
          lodTier: grp.lod_tier,
          material,
          palette: [basePalette[i % basePalette.length], basePalette[(i + 1) % basePalette.length]],
          farSide: i % 3 === 0,
          rollRad: 0,
          symmetrySide: 0,
          segmentIndex: i,
          segmentCount: targetCount,
          channelBindings: [],
        });
      });
    } else if (grp.primitive === 'LatticeArray') {
      const rows = Math.max(1, grp.params.rows ?? 2);
      const cols = Math.max(1, grp.params.cols ?? 3);
      const [sx, sy] = grp.params.spacing_xy_ratio ?? [0.22, 0.22];
      const rad = (grp.params.segment_radii_ratio?.[0] ?? 0.085) * s;
      let idx = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const lx = origin[0] + (c - (cols - 1) * 0.5) * sx * s;
          const ly = origin[1] + (r - (rows - 1) * 0.5) * sy * s;
          pushNode({
            id: `${grp.emits_node_prefix}_${r}_${c}`,
            groupId: grp.id,
            parentId: grp.parent,
            order: nodes.length,
            primitive: 'LatticeArray',
            role: 'ornament',
            localOffset: [lx, ly, origin[2]],
            radius: rad,
            scaleXY: [1, 1],
            ringRadii: grp.params.segment_ring_radii ?? [1.0, 0.58],
            ringHollow: grp.params.segment_ring_hollow ?? [false, false],
            thickness,
            zGap,
            bevel,
            lodTier: grp.lod_tier,
            material,
            palette: [basePalette[idx % basePalette.length], basePalette[(idx + 1) % basePalette.length]],
            farSide: false,
            rollRad: 0,
            symmetrySide: 0,
            segmentIndex: idx,
            segmentCount: rows * cols,
            channelBindings: [],
          });
          idx++;
        }
      }
    } else if (grp.primitive === 'ParallaxSlice') {
      const layers = Math.max(1, grp.params.layers ?? 3);
      const zStep = (grp.params.z_step_ratio ?? 0.14) * s;
      const radii = grp.params.layer_radii_ratio ?? [0.28, 0.21, 0.14];
      for (let i = 0; i < layers; i++) {
        const rad = (radii[i] ?? radii[radii.length - 1] ?? 0.15) * s;
        pushNode({
          id: `${grp.emits_node_prefix}_${i}`,
          groupId: grp.id,
          parentId: grp.parent,
          order: nodes.length,
          primitive: 'ParallaxSlice',
          role: 'ornament',
          localOffset: [origin[0], origin[1], origin[2] - i * zStep],
          radius: rad,
          scaleXY: [1, 1],
          ringRadii: grp.params.segment_ring_radii ?? [1.0],
          ringHollow: grp.params.segment_ring_hollow ?? [false],
          thickness,
          zGap,
          bevel,
          lodTier: grp.lod_tier,
          material,
          palette: [basePalette[i % basePalette.length]],
          farSide: i > 0,
          rollRad: 0,
          symmetrySide: 0,
          segmentIndex: i,
          segmentCount: layers,
          channelBindings: [],
        });
      }
    }
  }

  const structuralCount = nodes.filter((n) => n.lodTier === 'structural').length;
  const decorativeCount = nodes.length - structuralCount;

  return {
    blueprintId: blueprint.blueprint_id,
    nodes,
    nodeById,
    groupNodes,
    structuralCount,
    decorativeCount,
    invariantMatches: structuralCount === blueprint.dot_count_invariant || nodes.length === blueprint.dot_count_invariant,
  };
}
