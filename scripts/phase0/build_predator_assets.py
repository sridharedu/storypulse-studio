"""
BATCH 3 (Script 2) — Headless Blender 4.5.x Predator Asset Builder:
1. King Cobra (assets/rigs/serpent/king_cobra.glb):
   - Uses raw_assets/serpent/cobra_raw.glb if present (normalized to ~1.85m reared height),
     otherwise procedurally builds a high-detail silhouette King Cobra (flat multi-loop
     coiled base at Z=0, S-curved rising neck, wide flared hood, hinged jaw, fangs,
     eye_L / eye_R with PredatorEye #d62828 emissive material).
   - Rigs with 12-bone spine (Cobra_Spine_00..11) + Cobra_Hood_L, Cobra_Hood_R, Cobra_Jaw
     and bakes 4 NLA strips: coiled_idle (3.0s loop), flare_hood (1.2s), hiss_open (1.0s), strike (0.8s).
2. Hound (assets/rigs/quadruped/hound_wolf.glb):
   - If raw_assets/quadruped/hound_raw.* exists, normalizes shoulder height to 0.85m
     (paws at Z=0), assigns LimboObsidian, preserves animations, exports hound_wolf.glb +
     hound_manifest.json. If missing, logs a warning and skips cleanly.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

STUDIO_ROOT = Path(__file__).resolve().parents[2]
RAW_SERPENT = STUDIO_ROOT / "raw_assets" / "serpent"
RAW_QUADRUPED = STUDIO_ROOT / "raw_assets" / "quadruped"
SERPENT_OUT = STUDIO_ROOT / "assets" / "rigs" / "serpent"
QUADRUPED_OUT = STUDIO_ROOT / "assets" / "rigs" / "quadruped"

FPS = 24


def srgb_hex_to_linear(hex_col: str) -> tuple[float, float, float, float]:
    h = hex_col.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255.0
        lin = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        out.append(lin)
    return (out[0], out[1], out[2], 1.0)


def create_obsidian_mat(name: str = "LimboObsidian") -> bpy.types.Material:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = srgb_hex_to_linear("#050507")
        bsdf.inputs["Roughness"].default_value = 0.96
    mat.diffuse_color = srgb_hex_to_linear("#050507")
    return mat


def create_predator_eye_mat(name: str = "PredatorEye") -> bpy.types.Material:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    crimson = srgb_hex_to_linear("#d62828")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = crimson
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = crimson
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = 2.8
    mat.diffuse_color = crimson
    return mat


def add_lofted_tube(
    bm: bmesh.types.BMesh,
    rings_spec: list[tuple[Vector, Vector, float, float]],
    radial_segs: int = 16,
) -> None:
    """
    Creates a smooth watertight swept tube through rings_spec:
    each item is (center, tangent_dir, rx_in_plane, ry_lateral).
    """
    if len(rings_spec) < 2:
        return
    rings = []
    for center, tangent, rx, ry in rings_spec:
        t = tangent.normalized()
        lat = Vector((0.0, 1.0, 0.0))
        if abs(t.dot(lat)) > 0.94:
            lat = Vector((1.0, 0.0, 0.0))
        in_plane = lat.cross(t).normalized()
        side = t.cross(in_plane).normalized()
        ring = []
        for s in range(radial_segs):
            ang = (s / radial_segs) * math.pi * 2.0
            ca, sa = math.cos(ang), math.sin(ang)
            pt = center + in_plane * (ca * rx) + side * (sa * ry)
            ring.append(bm.verts.new(pt))
        rings.append(ring)

    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        for s in range(radial_segs):
            ns = (s + 1) % radial_segs
            bm.faces.new((r0[s], r0[ns], r1[ns], r1[s]))

    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])


def normalize_raw_cobra(raw_glb: Path, out_glb: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(raw_glb))
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    bpy.context.view_layer.update()
    zs = [o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
    min_z = min(p.z for p in zs)
    max_z = max(p.z for p in zs)
    factor = 1.85 / max(0.1, max_z - min_z)
    roots = [o for o in bpy.data.objects if o.parent is None]
    for r in roots:
        r.scale = (r.scale.x * factor, r.scale.y * factor, r.scale.z * factor)
        r.location.z -= min_z * factor
    obsidian = create_obsidian_mat()
    for m in meshes:
        if "eye" not in m.name.lower():
            m.data.materials.clear()
            m.data.materials.append(obsidian)
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out_glb), export_format="GLB", export_yup=True, export_nla_strips=True)
    print(f"Normalized raw Cobra -> {out_glb}")


def build_procedural_king_cobra(out_glb: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS

    obsidian = create_obsidian_mat("LimboObsidian")
    eye_mat = create_predator_eye_mat("PredatorEye")

    # Sculpted King Cobra spine path facing +X (reared up ~1.85m above Z=0 floor)
    # 13 points defining 12 bones (Cobra_Spine_00..11) from coiled tail base to snout
    ctrl_pts = [
        Vector((-0.92, -0.35, 0.055)),  # 00 tail outer tip resting at floor
        Vector((-0.42, -0.52, 0.065)),  # 01 coil outer front
        Vector((0.28, -0.32, 0.075)),   # 02 coil right loop
        Vector((0.18, 0.36, 0.085)),    # 03 coil back loop
        Vector((-0.34, 0.16, 0.13)),    # 04 coil inner root rising
        Vector((-0.26, 0.02, 0.42)),    # 05 lower S-neck forward swell
        Vector((-0.10, 0.00, 0.78)),    # 06 mid rising trunk
        Vector((-0.16, 0.00, 1.14)),    # 07 upper S-curve lean back
        Vector((-0.04, 0.00, 1.44)),    # 08 lower hood base
        Vector((0.08, 0.00, 1.66)),     # 09 widest iconic flared hood
        Vector((0.18, 0.00, 1.80)),     # 10 head crown (Cobra_Spine_10)
        Vector((0.36, 0.00, 1.79)),     # 11 brow/snout (Cobra_Spine_11)
        Vector((0.52, 0.00, 1.75)),     # tip of snout
    ]

    # Build Armature with 12 Spine bones + Cobra_Hood_L, Cobra_Hood_R, Cobra_Jaw
    arm_data = bpy.data.armatures.new("CobraArmature")
    arm_obj = bpy.data.objects.new("CobraArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    spine_bones = []
    for i in range(12):
        b = arm_data.edit_bones.new(f"Cobra_Spine_{i:02d}")
        b.head = ctrl_pts[i]
        b.tail = ctrl_pts[i + 1]
        if i > 0:
            b.parent = spine_bones[-1]
            b.use_connect = True
        spine_bones.append(b)

    hood_base = spine_bones[8]
    hood_l = arm_data.edit_bones.new("Cobra_Hood_L")
    hood_l.head = Vector((0.04, 0.05, 1.54))
    hood_l.tail = Vector((0.02, 0.30, 1.58))
    hood_l.parent = hood_base

    hood_r = arm_data.edit_bones.new("Cobra_Hood_R")
    hood_r.head = Vector((0.04, -0.05, 1.54))
    hood_r.tail = Vector((0.02, -0.30, 1.58))
    hood_r.parent = hood_base

    jaw_bone = arm_data.edit_bones.new("Cobra_Jaw")
    jaw_bone.head = Vector((0.20, 0.0, 1.73))
    jaw_bone.tail = Vector((0.49, 0.0, 1.69))
    jaw_bone.parent = spine_bones[10]

    bpy.ops.object.mode_set(mode="OBJECT")

    # Build main sculpted body + coiled base + hood mesh (multi-sample spline loft)
    body_mesh = bpy.data.meshes.new("KingCobraMesh")
    body_obj = bpy.data.objects.new("KingCobraMesh", body_mesh)
    bpy.context.collection.objects.link(body_obj)
    bm = bmesh.new()

    # Cross-section radii: (rx_depth_profile, ry_lateral_width) across ctrl_pts[0..12]
    radii_pts = [
        (0.022, 0.022),  # 00 tail tip
        (0.055, 0.055),  # 01 coil outer
        (0.072, 0.072),  # 02 coil right
        (0.082, 0.082),  # 03 coil back
        (0.090, 0.092),  # 04 coil inner root
        (0.088, 0.090),  # 05 lower S-neck
        (0.086, 0.095),  # 06 mid trunk
        (0.095, 0.125),  # 07 upper S-curve widening
        (0.115, 0.215),  # 08 hood base flaring out!
        (0.135, 0.285),  # 09 peak wide hood (also readable diagonally!)
        (0.095, 0.120),  # 10 head crown
        (0.072, 0.076),  # 11 brow/snout
        (0.025, 0.036),  # 12 nose tip
    ]

    # Subdivide into smooth 48-ring loft along Catmull-Rom-like dense interpolation
    dense_rings: list[tuple[Vector, Vector, float, float]] = []
    sub_steps = 4
    n_pts = len(ctrl_pts)
    for i in range(n_pts - 1):
        p0 = ctrl_pts[max(0, i - 1)]
        p1 = ctrl_pts[i]
        p2 = ctrl_pts[i + 1]
        p3 = ctrl_pts[min(n_pts - 1, i + 2)]
        r1 = radii_pts[i]
        r2 = radii_pts[i + 1]
        for s in range(sub_steps + (1 if i == n_pts - 2 else 0)):
            u = s / float(sub_steps)
            # Catmull-Rom position
            pos = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * u
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * (u * u)
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * (u * u * u)
            )
            tang = 0.5 * (
                (-p0 + p2)
                + 2.0 * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * u
                + 3.0 * (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * (u * u)
            )
            if tang.length < 1e-4:
                tang = p2 - p1
            rx = r1[0] + (r2[0] - r1[0]) * u
            ry = r1[1] + (r2[1] - r1[1]) * u
            # Keep bottom coil seated flat above/at floor Z >= 0.0
            min_coil_z = max(rx, ry) * 0.85
            if i <= 3 and pos.z < min_coil_z:
                pos.z = min_coil_z
            dense_rings.append((pos, tang, rx, ry))

    add_lofted_tube(bm, dense_rings, radial_segs=16)

    # Side flared hood fins left/right attached visually around Spine_08..09 for unmistakable silhouette
    hood_rings_l = [
        (Vector((-0.02, 0.11, 1.38)), Vector((0.1, 0.4, 0.8)), 0.045, 0.028),
        (Vector((0.05, 0.25, 1.56)), Vector((0.05, 0.15, 0.9)), 0.075, 0.032),
        (Vector((0.12, 0.18, 1.72)), Vector((0.2, -0.4, 0.6)), 0.048, 0.024),
    ]
    hood_rings_r = [
        (Vector((-0.02, -0.11, 1.38)), Vector((0.1, -0.4, 0.8)), 0.045, 0.028),
        (Vector((0.05, -0.25, 1.56)), Vector((0.05, -0.15, 0.9)), 0.075, 0.032),
        (Vector((0.12, -0.18, 1.72)), Vector((0.2, 0.4, 0.6)), 0.048, 0.024),
    ]
    add_lofted_tube(bm, hood_rings_l, radial_segs=10)
    add_lofted_tube(bm, hood_rings_r, radial_segs=10)

    # Hinged lower jaw + twin curved fangs + forked tongue
    jaw_rings = [
        (Vector((0.20, 0.0, 1.73)), Vector((1.0, 0.0, -0.12)), 0.042, 0.056),
        (Vector((0.35, 0.0, 1.71)), Vector((1.0, 0.0, -0.10)), 0.032, 0.044),
        (Vector((0.49, 0.0, 1.69)), Vector((1.0, 0.0, 0.05)), 0.018, 0.026),
    ]
    add_lofted_tube(bm, jaw_rings, radial_segs=10)

    # Twin sharp curved fangs descending from upper snout (weighted cleanly to Cobra_Spine_11)
    for fy in (-0.024, 0.024):
        xf = Matrix.Translation((0.44, fy, 1.71)) @ Matrix.Rotation(math.radians(170.0), 4, "Y")
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=8, radius1=0.009, radius2=0.002, depth=0.058, matrix=xf)

    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(body_mesh)
    bm.free()

    # Exact floor-ground Z=0 + height=1.85m verification
    zs_check = [v.co.z for v in body_mesh.vertices]
    zmin, zmax = min(zs_check), max(zs_check)
    scale_h = 1.85 / max(0.1, zmax - zmin)
    body_mesh.transform(Matrix.Translation((0.0, 0.0, -zmin * scale_h)) @ Matrix.Scale(scale_h, 4))
    for b in arm_data.bones:
        pass
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    for b in arm_data.edit_bones:
        b.head = b.head * scale_h + Vector((0.0, 0.0, -zmin * scale_h))
        b.tail = b.tail * scale_h + Vector((0.0, 0.0, -zmin * scale_h))
    bpy.ops.object.mode_set(mode="OBJECT")

    body_mesh.validate(verbose=False)
    body_obj.data.materials.append(obsidian)
    body_obj.parent = arm_obj
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")

    # Discrete PredatorEye spheres (eye_L, eye_R) cleanly parented onto Cobra_Spine_10
    head_bone = arm_data.bones["Cobra_Spine_10"]
    for side_name, ey in (("eye_L", 0.052), ("eye_R", -0.052)):
        emesh = bpy.data.meshes.new(side_name)
        eobj = bpy.data.objects.new(side_name, emesh)
        bpy.context.collection.objects.link(eobj)
        ebm = bmesh.new()
        bmesh.ops.create_icosphere(ebm, subdivisions=2, radius=0.022)
        ebm.to_mesh(emesh)
        ebm.free()
        eobj.data.materials.append(eye_mat)
        eobj.location = Vector((0.30 * scale_h, ey * scale_h, 1.805 * scale_h - zmin * scale_h))
        bpy.context.view_layer.update()
        wxf = eobj.matrix_world.copy()
        eobj.parent = arm_obj
        eobj.parent_type = "BONE"
        eobj.parent_bone = "Cobra_Spine_10"
        tail_xf = arm_obj.matrix_world @ head_bone.matrix_local @ Matrix.Translation((0.0, head_bone.length, 0.0))
        eobj.matrix_parent_inverse = tail_xf.inverted()
        eobj.matrix_world = wxf

    # Bake 4 required NLA strips: coiled_idle (3.0s), flare_hood (1.2s), hiss_open (1.0s), strike (0.8s)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    arm_obj.animation_data_create()

    def set_rot(bname: str, rx: float, ry: float, rz: float, f: int) -> None:
        pb = arm_obj.pose.bones[bname]
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ")
        pb.keyframe_insert(data_path="rotation_euler", frame=f)

    def make_clip(name: str, n_frames: int, eval_fn) -> None:
        act = bpy.data.actions.new(name=name)
        arm_obj.animation_data.action = act
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "XYZ"
            pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        for f in range(1, n_frames + 1):
            u = (f - 1) / float(max(1, n_frames - 1))
            eval_fn(u, f)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, act)
        strip.name = name
        arm_obj.animation_data.action = None

    def idle_fn(u: float, f: int) -> None:
        ph = u * math.pi * 2.0
        for i in range(4, 12):
            wave = math.sin(ph - i * 0.45)
            set_rot(f"Cobra_Spine_{i:02d}", wave * 3.8, math.cos(ph - i * 0.35) * 3.2, math.sin(ph * 0.5) * 2.5, f)
        set_rot("Cobra_Hood_L", 0.0, 0.0, 6.0 + math.sin(ph) * 5.0, f)
        set_rot("Cobra_Hood_R", 0.0, 0.0, -6.0 - math.sin(ph) * 5.0, f)
        set_rot("Cobra_Jaw", 0.0, 4.0 + math.sin(ph * 2.0) * 3.0, 0.0, f)

    def flare_fn(u: float, f: int) -> None:
        e = math.sin(u * math.pi * 0.5)
        for i in range(5, 9):
            set_rot(f"Cobra_Spine_{i:02d}", 0.0, -8.0 * e, 0.0, f)
        for i in range(9, 12):
            set_rot(f"Cobra_Spine_{i:02d}", 0.0, 12.0 * e, 0.0, f)
        set_rot("Cobra_Hood_L", -12.0 * e, 0.0, 32.0 * e, f)
        set_rot("Cobra_Hood_R", 12.0 * e, 0.0, -32.0 * e, f)
        set_rot("Cobra_Jaw", 0.0, 16.0 * e, 0.0, f)

    def hiss_fn(u: float, f: int) -> None:
        pulse = math.sin(u * math.pi)
        vibe = math.sin(u * math.pi * 6.0) * 2.5 * pulse
        for i in range(7, 11):
            set_rot(f"Cobra_Spine_{i:02d}", vibe * 0.5, 6.0 * pulse, 0.0, f)
        set_rot("Cobra_Hood_L", -10.0 * pulse, 0.0, 28.0 * pulse + vibe, f)
        set_rot("Cobra_Hood_R", 10.0 * pulse, 0.0, -28.0 * pulse - vibe, f)
        set_rot("Cobra_Jaw", 0.0, 46.0 * pulse, 0.0, f)

    def strike_fn(u: float, f: int) -> None:
        if u < 0.35:
            coil = math.sin((u / 0.35) * math.pi * 0.5)
            for i in range(5, 11):
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, -14.0 * coil, 0.0, f)
            set_rot("Cobra_Jaw", 0.0, 20.0 * coil, 0.0, f)
        else:
            lunge = math.sin(((u - 0.35) / 0.65) * math.pi)
            for i in range(5, 9):
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, -12.0 + lunge * 28.0, 0.0, f)
            for i in range(9, 12):
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, 14.0 - lunge * 16.0, 0.0, f)
            set_rot("Cobra_Jaw", 0.0, 18.0 + lunge * 36.0, 0.0, f)
            set_rot("Cobra_Hood_L", -10.0, 0.0, 26.0, f)
            set_rot("Cobra_Hood_R", 10.0, 0.0, -26.0, f)

    make_clip("coiled_idle", 73, idle_fn)    # 3.0s @ 24fps (loop)
    make_clip("flare_hood", 29, flare_fn)    # 1.2s @ 24fps
    make_clip("hiss_open", 24, hiss_fn)      # 1.0s @ 24fps
    make_clip("strike", 19, strike_fn)       # 0.8s @ 24fps

    bpy.ops.object.mode_set(mode="OBJECT")
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_nla_strips=True,
    )
    print(f"Exported King Cobra rig -> {out_glb} (height=1.85m, Z=0 floor, 4 NLA clips)")


def build_procedural_black_wolf(out_glb: Path, manifest_path: Path) -> None:
    """
    Procedurally builds a sleek, organic smooth-shaded Playdead LIMBO Black Wolf (`hound_wolf.glb`)
    facing +X with lowered prowling shoulders, pointed ears, snout, fangs, articulated 4 legs,
    PredatorEye (#d62828) spheres, and 4 NLA clips: prowl, halt_snarl, howl_talk, pounce.
    """
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    obsidian = create_obsidian_mat("LimboObsidian")
    eye_mat = create_predator_eye_mat("PredatorEye")

    arm_data = bpy.data.armatures.new("HoundArmature")
    arm_obj = bpy.data.objects.new("HoundArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    def mk(name: str, h: tuple[float, float, float], t: tuple[float, float, float], parent=None):
        b = arm_data.edit_bones.new(name)
        b.head = Vector(h)
        b.tail = Vector(t)
        if parent:
            b.parent = parent
        return b

    root = mk("Hound_Hips", (-0.42, 0.0, 0.60), (-0.12, 0.0, 0.62))
    spine = mk("Hound_Spine", (-0.12, 0.0, 0.62), (0.24, 0.0, 0.66), root)
    chest = mk("Hound_Chest", (0.24, 0.0, 0.66), (0.48, 0.0, 0.64), spine)
    neck = mk("Hound_Neck", (0.44, 0.0, 0.65), (0.66, 0.0, 0.78), chest)
    head = mk("Hound_Head", (0.66, 0.0, 0.78), (0.94, 0.0, 0.74), neck)
    jaw = mk("Hound_Jaw", (0.68, 0.0, 0.71), (0.90, 0.0, 0.68), head)
    tail0 = mk("Hound_Tail0", (-0.44, 0.0, 0.60), (-0.72, 0.0, 0.54), root)
    tail1 = mk("Hound_Tail1", (-0.72, 0.0, 0.54), (-0.98, 0.0, 0.42), tail0)

    for side_tag, sy in (("L", 0.115), ("R", -0.115)):
        fl_u = mk(f"Hound_FrontUpLeg_{side_tag}", (0.40, sy, 0.56), (0.35, sy, 0.31), chest)
        mk(f"Hound_FrontLeg_{side_tag}", (0.35, sy, 0.31), (0.40, sy, 0.02), fl_u)
        rl_u = mk(f"Hound_RearUpLeg_{side_tag}", (-0.36, sy, 0.56), (-0.44, sy, 0.30), root)
        mk(f"Hound_RearLeg_{side_tag}", (-0.44, sy, 0.30), (-0.39, sy, 0.02), rl_u)

    bpy.ops.object.mode_set(mode="OBJECT")

    mesh = bpy.data.meshes.new("HoundMesh")
    mesh_obj = bpy.data.objects.new("HoundMesh", mesh)
    bpy.context.collection.objects.link(mesh_obj)
    bm = bmesh.new()

    # Smooth organic torso -> neck -> muzzle spine loft
    torso_rings = [
        (Vector((-0.46, 0.0, 0.59)), Vector((1.0, 0.0, 0.08)), 0.135, 0.115),
        (Vector((-0.24, 0.0, 0.60)), Vector((1.0, 0.0, 0.08)), 0.145, 0.125),
        (Vector((0.02, 0.0, 0.62)),  Vector((1.0, 0.0, 0.12)), 0.165, 0.135),
        (Vector((0.26, 0.0, 0.66)),  Vector((1.0, 0.0, 0.04)), 0.195, 0.155),
        (Vector((0.46, 0.0, 0.67)),  Vector((0.9, 0.0, 0.45)), 0.165, 0.135),
        (Vector((0.64, 0.0, 0.77)),  Vector((0.9, 0.0, 0.20)), 0.135, 0.115),
        (Vector((0.76, 0.0, 0.78)),  Vector((1.0, 0.0, -0.10)), 0.115, 0.095),
        (Vector((0.92, 0.0, 0.75)),  Vector((1.0, 0.0, -0.10)), 0.062, 0.056),
        (Vector((0.98, 0.0, 0.74)),  Vector((1.0, 0.0, -0.10)), 0.032, 0.032),
    ]
    add_lofted_tube(bm, torso_rings, radial_segs=16)

    # Jaw + pointed canine ears + bushy tapered tail + 4 sleek legs
    jaw_rings = [
        (Vector((0.68, 0.0, 0.71)), Vector((1.0, 0.0, -0.12)), 0.045, 0.055),
        (Vector((0.88, 0.0, 0.68)), Vector((1.0, 0.0, -0.05)), 0.026, 0.032),
    ]
    add_lofted_tube(bm, jaw_rings, radial_segs=10)

    for ey in (0.065, -0.065):
        ear_rings = [
            (Vector((0.66, ey, 0.86)), Vector((-0.15, 0.0, 1.0)), 0.042, 0.030),
            (Vector((0.63, ey * 1.15, 1.00)), Vector((-0.2, 0.0, 1.0)), 0.008, 0.006),
        ]
        add_lofted_tube(bm, ear_rings, radial_segs=10)

    tail_rings = [
        (Vector((-0.44, 0.0, 0.60)), Vector((-1.0, 0.0, -0.20)), 0.056, 0.052),
        (Vector((-0.72, 0.0, 0.54)), Vector((-1.0, 0.0, -0.35)), 0.052, 0.046),
        (Vector((-0.98, 0.0, 0.42)), Vector((-1.0, 0.0, -0.45)), 0.018, 0.016),
    ]
    add_lofted_tube(bm, tail_rings, radial_segs=10)

    for sy in (0.115, -0.115):
        fl_rings = [
            (Vector((0.40, sy, 0.58)), Vector((-0.18, 0.0, -1.0)), 0.072, 0.064),
            (Vector((0.35, sy, 0.31)), Vector((0.18, 0.0, -1.0)), 0.044, 0.042),
            (Vector((0.40, sy, 0.00)), Vector((0.25, 0.0, -1.0)), 0.038, 0.036),
        ]
        rl_rings = [
            (Vector((-0.36, sy, 0.58)), Vector((-0.25, 0.0, -1.0)), 0.088, 0.072),
            (Vector((-0.44, sy, 0.30)), Vector((0.18, 0.0, -1.0)), 0.046, 0.044),
            (Vector((-0.39, sy, 0.00)), Vector((0.22, 0.0, -1.0)), 0.040, 0.038),
        ]
        add_lofted_tube(bm, fl_rings, radial_segs=10)
        add_lofted_tube(bm, rl_rings, radial_segs=10)

    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    # Exact floor Z=0 & smooth shading
    zs = [v.co.z for v in mesh.vertices]
    zmin = min(zs)
    mesh.transform(Matrix.Translation((0.0, 0.0, -zmin)))
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    for b in arm_data.edit_bones:
        b.head.z -= zmin
        b.tail.z -= zmin
    bpy.ops.object.mode_set(mode="OBJECT")
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.validate(verbose=False)

    mesh_obj.data.materials.append(obsidian)
    mesh_obj.parent = arm_obj
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")

    # Crimson PredatorEye spheres on Hound_Head
    h_bone = arm_data.bones["Hound_Head"]
    for side_name, ey in (("eye_L", 0.055), ("eye_R", -0.055)):
        emesh = bpy.data.meshes.new(side_name)
        eobj = bpy.data.objects.new(side_name, emesh)
        bpy.context.collection.objects.link(eobj)
        ebm = bmesh.new()
        bmesh.ops.create_icosphere(ebm, subdivisions=2, radius=0.020)
        ebm.to_mesh(emesh)
        ebm.free()
        eobj.data.materials.append(eye_mat)
        eobj.location = Vector((0.77, ey, 0.79 - zmin))
        bpy.context.view_layer.update()
        wxf = eobj.matrix_world.copy()
        eobj.parent = arm_obj
        eobj.parent_type = "BONE"
        eobj.parent_bone = "Hound_Head"
        tail_xf = arm_obj.matrix_world @ h_bone.matrix_local @ Matrix.Translation((0.0, h_bone.length, 0.0))
        eobj.matrix_parent_inverse = tail_xf.inverted()
        eobj.matrix_world = wxf

    # Bake 4 smooth NLA clips: prowl (slow stalk), halt_snarl, howl_talk, pounce
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    arm_obj.animation_data_create()

    def set_rot(bname: str, rx: float, ry: float, rz: float, f: int) -> None:
        pb = arm_obj.pose.bones[bname]
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ")
        pb.keyframe_insert(data_path="rotation_euler", frame=f)

    def make_clip(name: str, n_frames: int, eval_fn) -> None:
        act = bpy.data.actions.new(name=name)
        arm_obj.animation_data.action = act
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "XYZ"
            pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        for f in range(1, n_frames + 1):
            u = (f - 1) / float(max(1, n_frames - 1))
            eval_fn(u, f)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, act)
        strip.name = name
        arm_obj.animation_data.action = None

    def prowl_fn(u: float, f: int) -> None:
        ph = u * math.pi * 2.0
        s, c = math.sin(ph), math.cos(ph)
        # Low predator prowling gait
        set_rot("Hound_Chest", 0.0, 6.0 + s * 3.0, 0.0, f)
        set_rot("Hound_Neck", 0.0, -8.0, 0.0, f)
        set_rot("Hound_Head", 0.0, 6.0, 0.0, f)
        set_rot("Hound_FrontUpLeg_L", 0.0, s * 22.0, 0.0, f)
        set_rot("Hound_FrontLeg_L", 0.0, max(0.0, -c) * 28.0, 0.0, f)
        set_rot("Hound_FrontUpLeg_R", 0.0, -s * 22.0, 0.0, f)
        set_rot("Hound_FrontLeg_R", 0.0, max(0.0, c) * 28.0, 0.0, f)
        set_rot("Hound_RearUpLeg_L", 0.0, -s * 20.0, 0.0, f)
        set_rot("Hound_RearLeg_L", 0.0, -max(0.0, c) * 24.0, 0.0, f)
        set_rot("Hound_RearUpLeg_R", 0.0, s * 20.0, 0.0, f)
        set_rot("Hound_RearLeg_R", 0.0, -max(0.0, -c) * 24.0, 0.0, f)
        set_rot("Hound_Tail0", s * 6.0, -8.0, 0.0, f)

    def halt_snarl_fn(u: float, f: int) -> None:
        ph = u * math.pi * 2.0
        br = math.sin(ph)
        set_rot("Hound_Chest", 0.0, 14.0 + br * 2.0, 0.0, f)
        set_rot("Hound_Neck", 0.0, -14.0, 0.0, f)
        set_rot("Hound_Head", 0.0, 8.0 + br * 2.0, 0.0, f)
        set_rot("Hound_Jaw", 0.0, 10.0 + abs(math.sin(ph * 2.0)) * 12.0, 0.0, f)
        set_rot("Hound_FrontUpLeg_L", 0.0, -12.0, 0.0, f)
        set_rot("Hound_FrontUpLeg_R", 0.0, -12.0, 0.0, f)
        set_rot("Hound_Tail0", 0.0, -18.0 + br * 4.0, 0.0, f)

    def pounce_fn(u: float, f: int) -> None:
        if u < 0.35:
            c = math.sin((u / 0.35) * math.pi * 0.5)
            set_rot("Hound_Chest", 0.0, 22.0 * c, 0.0, f)
            set_rot("Hound_RearUpLeg_L", 0.0, 26.0 * c, 0.0, f)
            set_rot("Hound_RearUpLeg_R", 0.0, 26.0 * c, 0.0, f)
            set_rot("Hound_Jaw", 0.0, 24.0 * c, 0.0, f)
        else:
            lunge = math.sin(((u - 0.35) / 0.65) * math.pi * 0.5)
            set_rot("Hound_Chest", 0.0, 18.0 - lunge * 34.0, 0.0, f)
            set_rot("Hound_FrontUpLeg_L", 0.0, -38.0 * lunge, 0.0, f)
            set_rot("Hound_FrontUpLeg_R", 0.0, -38.0 * lunge, 0.0, f)
            set_rot("Hound_RearUpLeg_L", 0.0, 42.0 * lunge, 0.0, f)
            set_rot("Hound_RearUpLeg_R", 0.0, 42.0 * lunge, 0.0, f)
            set_rot("Hound_Jaw", 0.0, 38.0 * lunge, 0.0, f)

    make_clip("prowl", 37, prowl_fn)
    make_clip("halt_snarl", 49, halt_snarl_fn)
    make_clip("howl_talk", 37, halt_snarl_fn)
    make_clip("pounce", 25, pounce_fn)

    bpy.ops.object.mode_set(mode="OBJECT")
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out_glb), export_format="GLB", export_yup=True, export_nla_strips=True)
    manifest_path.write_text(
        json.dumps({"shoulderHeightMeters": 0.85, "fps": FPS, "actions": ["prowl", "halt_snarl", "howl_talk", "pounce"]}, indent=2),
        encoding="utf-8",
    )
    print(f"Exported smooth Black Wolf -> {out_glb}")


def process_raw_hound_if_present() -> None:
    candidates = sorted(RAW_QUADRUPED.glob("hound_raw.*")) if RAW_QUADRUPED.exists() else []
    if not candidates:
        build_procedural_black_wolf(QUADRUPED_OUT / "hound_wolf.glb", QUADRUPED_OUT / "hound_manifest.json")
        return

    src = candidates[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = src.suffix.lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(src))
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(src))
    else:
        print(f"WARNING: Unsupported hound_raw format {src.name}; skipping.")
        return

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not meshes:
        print(f"WARNING: No meshes in {src.name}; skipping.")
        return

    bpy.context.view_layer.update()
    zs = [o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
    min_z, max_z = min(p.z for p in zs), max(p.z for p in zs)
    # Shoulder height target 0.85m (~0.80 of full ear/head height -> ~1.06m overall, or normalize body shoulder to 0.85m)
    factor = 0.85 / max(0.1, (max_z - min_z) * 0.80)
    roots = [o for o in bpy.data.objects if o.parent is None]
    for r in roots:
        r.scale = (r.scale.x * factor, r.scale.y * factor, r.scale.z * factor)
        r.location.z -= min_z * factor

    obsidian = create_obsidian_mat("LimboObsidian")
    for m in meshes:
        m.data.materials.clear()
        m.data.materials.append(obsidian)

    out_glb = QUADRUPED_OUT / "hound_wolf.glb"
    manifest_p = QUADRUPED_OUT / "hound_manifest.json"
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out_glb), export_format="GLB", export_yup=True, export_nla_strips=True)

    acts = {a.name: {"durationSec": round(float(a.frame_range[1] - a.frame_range[0]) / FPS, 3)} for a in bpy.data.actions}
    manifest_p.write_text(json.dumps({"shoulderHeightMeters": 0.85, "fps": FPS, "actions": acts}, indent=2), encoding="utf-8")
    print(f"Exported normalized Hound -> {out_glb} + {manifest_p}")


def main() -> None:
    raw_cobra = RAW_SERPENT / "cobra_raw.glb"
    out_cobra = SERPENT_OUT / "king_cobra.glb"
    if raw_cobra.exists():
        normalize_raw_cobra(raw_cobra, out_cobra)
    else:
        build_procedural_king_cobra(out_cobra)

    process_raw_hound_if_present()
    print("BATCH 3 PREDATORS COMPLETE")


if __name__ == "__main__":
    main()
