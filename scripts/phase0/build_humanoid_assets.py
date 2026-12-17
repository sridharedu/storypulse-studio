"""
BATCH 3 (Script 1) — Headless Blender 4.5.x Humanoid Asset Builder:
1. Imports raw_assets/mixamo/T-Pose.fbx (or neutral-pose Slow Run.fbx fallback if T-Pose.fbx absent),
   normalizes height to 1.72m, feet at floor Z=0, centered X=0, Y=0.
2. Assigns one solid dark material `LimboObsidian` (#050507).
3. Attaches 4 toggleable silhouette meshes parented to Mixamo bones:
   - acc_raju_hair_tuft (mixamorigHead)
   - acc_meena_ponytail (mixamorigHead)
   - acc_meena_skirt (mixamorigHips)
   - acc_flashlight_prop (mixamorigRightHand, with child Empty `FlashlightTip`)
4. Exports assets/rigs/humanoid/base_silhouette.glb (GLB, Y-up, skinning ON, animation OFF).
5. Batch-converts every *.fbx in raw_assets/mixamo/ -> assets/rigs/humanoid/actions/<stem>.glb
   (normalized metric skeleton, In-Place XZ locked, action renamed to filename stem), plus
   canonical gameplay aliases (walk, idle_shiver, upper_torch_sweep, jump_base, upper_look_back, etc.).
6. Writes assets/rigs/humanoid/actions/action_manifest.json with file, path, duration, durationSec,
   fps, layer, loop, strideMeters, naturalSpeedMps, phases, and upper_* boneMask.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path
import bpy
import bmesh
from mathutils import Euler, Matrix, Quaternion, Vector

STUDIO_ROOT = Path(__file__).resolve().parents[2]
RAW_MIXAMO = STUDIO_ROOT / "raw_assets" / "mixamo"
HUMANOID_OUT = STUDIO_ROOT / "assets" / "rigs" / "humanoid"
ACTIONS_OUT = HUMANOID_OUT / "actions"

MIXAMO_PREFIX_RE = re.compile(r"^mixamorig\d*:?")

UPPER_BONE_MASK = [
    "mixamorigSpine1",
    "mixamorigSpine2",
    "mixamorigNeck",
    "mixamorigHead",
    "mixamorigRightShoulder",
    "mixamorigRightArm",
    "mixamorigRightForeArm",
    "mixamorigRightHand",
    "mixamorigLeftShoulder",
    "mixamorigLeftArm",
    "mixamorigLeftForeArm",
    "mixamorigLeftHand",
]


def canonical_bone_name(name: str) -> str:
    bare = MIXAMO_PREFIX_RE.sub("", name)
    return f"mixamorig{bare}"


def srgb_hex_to_linear(hex_col: str) -> tuple[float, float, float, float]:
    h = hex_col.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255.0
        lin = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        out.append(lin)
    return (out[0], out[1], out[2], 1.0)


def get_or_create_obsidian_mat(name: str = "LimboObsidian") -> bpy.types.Material:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf:
        col = srgb_hex_to_linear("#050507")
        bsdf.inputs["Base Color"].default_value = col
        bsdf.inputs["Roughness"].default_value = 0.96
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.08
    mat.diffuse_color = srgb_hex_to_linear("#050507")
    return mat


def normalize_armature_and_action_bones(arm_obj: bpy.types.Object, action: bpy.types.Action | None) -> None:
    for bone in arm_obj.data.bones:
        bone.name = canonical_bone_name(bone.name)
    if action:
        for fc in action.fcurves:
            m = re.match(r'^pose\.bones\["([^"]+)"\](\..*)$', fc.data_path)
            if m:
                fc.data_path = f'pose.bones["{canonical_bone_name(m.group(1))}"]{m.group(2)}'


def measure_hips_horizontal_span_m(arm_obj: bpy.types.Object, action: bpy.types.Action | None) -> float:
    if not action:
        return 0.0
    scale_x = float(arm_obj.scale[0])
    min_x, max_x = 1e9, -1e9
    min_z, max_z = 1e9, -1e9
    has_loc = False
    for fc in action.fcurves:
        if 'pose.bones["mixamorigHips"].location' in fc.data_path:
            has_loc = True
            vals = [kp.co[1] for kp in fc.keyframe_points]
            if not vals:
                continue
            if fc.array_index == 0:
                min_x, max_x = min(vals), max(vals)
            elif fc.array_index == 2:
                min_z, max_z = min(vals), max(vals)
    if not has_loc:
        return 0.0
    dx = (max_x - min_x) * scale_x if max_x > min_x else 0.0
    dz = (max_z - min_z) * scale_x if max_z > min_z else 0.0
    return round(float(math.hypot(dx, dz)), 3)


def strip_hips_horizontal_and_scale(action: bpy.types.Action | None, meter_scale: float) -> None:
    if not action:
        return
    for fc in action.fcurves:
        if 'pose.bones["mixamorigHips"].location' in fc.data_path:
            if fc.array_index in (0, 2) and fc.keyframe_points:
                base_val = float(fc.keyframe_points[0].co[1]) * meter_scale
                for kp in fc.keyframe_points:
                    kp.co[1] = base_val
                    kp.handle_left[1] = base_val
                    kp.handle_right[1] = base_val
            elif fc.array_index == 1 and fc.keyframe_points:
                for kp in fc.keyframe_points:
                    kp.co[1] *= meter_scale
                    kp.handle_left[1] *= meter_scale
                    kp.handle_right[1] *= meter_scale


def attach_to_bone(obj: bpy.types.Object, arm: bpy.types.Object, bone_name: str) -> None:
    bone = arm.data.bones.get(bone_name)
    if not bone:
        raise RuntimeError(f"Bone '{bone_name}' not found in armature")
    world_xf = obj.matrix_world.copy()
    arm.data.bones.active = bone
    obj.parent = arm
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    # Blender evaluates BONE parent at the bone tail in armature space
    tail_xf = arm.matrix_world @ bone.matrix_local @ Matrix.Translation((0.0, bone.length, 0.0))
    obj.matrix_parent_inverse = tail_xf.inverted()
    obj.matrix_world = world_xf


def build_accessory_meshes(arm: bpy.types.Object, obsidian_mat: bpy.types.Material) -> None:
    head_bone = arm.data.bones["mixamorigHead"]
    hips_bone = arm.data.bones["mixamorigHips"]
    rhand_bone = arm.data.bones["mixamorigRightHand"]

    head_pos = arm.matrix_world @ head_bone.head_local
    head_top = arm.matrix_world @ head_bone.tail_local
    hips_pos = arm.matrix_world @ hips_bone.head_local
    rhand_pos = arm.matrix_world @ rhand_bone.head_local

    # 1. acc_raju_hair_tuft (Head) — expressive boy hair spikes crowning the silhouette
    hair_mesh = bpy.data.meshes.new("acc_raju_hair_tuft")
    hair_obj = bpy.data.objects.new("acc_raju_hair_tuft", hair_mesh)
    bpy.context.collection.objects.link(hair_obj)
    bm = bmesh.new()
    spikes = [
        ((0.0, -0.055, 0.00), (0.0, -0.135, 0.06), 0.042, 0.005),
        ((0.0, -0.015, 0.01), (0.0, -0.055, 0.095), 0.046, 0.005),
        ((0.0, 0.030, 0.005), (0.0, 0.045, 0.085), 0.042, 0.005),
        ((0.0, 0.065, -0.01), (0.0, 0.110, 0.045), 0.036, 0.005),
    ]
    for p0, p1, r0, r1 in spikes:
        diff = Vector(p1) - Vector(p0)
        mat = Matrix.Translation((Vector(p0) + Vector(p1)) * 0.5) @ diff.to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=8, radius1=r0, radius2=r1, depth=diff.length, matrix=mat)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(hair_mesh)
    bm.free()
    hair_obj.data.materials.append(obsidian_mat)
    hair_obj.location = Vector((head_top.x, head_pos.y + 0.01, head_top.z - 0.035))
    bpy.context.view_layer.update()
    attach_to_bone(hair_obj, arm, "mixamorigHead")

    # 2. acc_meena_ponytail (Head) — teardrop curved back braid (+Y in Blender Z-up = character back)
    pony_mesh = bpy.data.meshes.new("acc_meena_ponytail")
    pony_obj = bpy.data.objects.new("acc_meena_ponytail", pony_mesh)
    bpy.context.collection.objects.link(pony_obj)
    bm = bmesh.new()
    segs = [
        ((0.0, 0.0, 0.0), (0.0, 0.09, -0.03), 0.032, 0.052),
        ((0.0, 0.09, -0.03), (0.0, 0.14, -0.14), 0.052, 0.036),
        ((0.0, 0.14, -0.14), (0.0, 0.17, -0.26), 0.036, 0.008),
    ]
    for p0, p1, r0, r1 in segs:
        diff = Vector(p1) - Vector(p0)
        mat = Matrix.Translation((Vector(p0) + Vector(p1)) * 0.5) @ diff.to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=10, radius1=r0, radius2=r1, depth=diff.length, matrix=mat)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(pony_mesh)
    bm.free()
    pony_obj.data.materials.append(obsidian_mat)
    pony_obj.location = Vector((head_pos.x, head_pos.y + 0.095, head_pos.z + 0.095))
    bpy.context.view_layer.update()
    attach_to_bone(pony_obj, arm, "mixamorigHead")

    # 3. acc_meena_skirt (Hips) — flared pleated skirt silhouette preserving leg stride clearances
    skirt_mesh = bpy.data.meshes.new("acc_meena_skirt")
    skirt_obj = bpy.data.objects.new("acc_meena_skirt", skirt_mesh)
    bpy.context.collection.objects.link(skirt_obj)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=16, radius1=0.29, radius2=0.145, depth=0.42, matrix=Matrix.Identity(4))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(skirt_mesh)
    bm.free()
    skirt_obj.data.materials.append(obsidian_mat)
    skirt_obj.location = Vector((hips_pos.x, hips_pos.y, hips_pos.z - 0.17))
    bpy.context.view_layer.update()
    attach_to_bone(skirt_obj, arm, "mixamorigHips")

    # 4. acc_flashlight_prop (RightHand) + child Empty `FlashlightTip` pointing along hand-forward (-Y)
    torch_mesh = bpy.data.meshes.new("acc_flashlight_prop")
    torch_obj = bpy.data.objects.new("acc_flashlight_prop", torch_mesh)
    bpy.context.collection.objects.link(torch_obj)
    bm = bmesh.new()
    # Grip body along Y (-0.09 .. +0.05) + flared bezel (+0.05 .. +0.11 toward -Y forward)
    grip_xf = Matrix.Rotation(math.radians(90.0), 4, "X") @ Matrix.Translation((0.0, 0.0, 0.01))
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=10, radius1=0.022, radius2=0.025, depth=0.15, matrix=grip_xf)
    bezel_xf = Matrix.Translation((0.0, -0.09, 0.0)) @ Matrix.Rotation(math.radians(90.0), 4, "X")
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=10, radius1=0.025, radius2=0.036, depth=0.06, matrix=bezel_xf)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(torch_mesh)
    bm.free()
    torch_obj.data.materials.append(obsidian_mat)
    torch_obj.location = Vector((rhand_pos.x - 0.02, rhand_pos.y - 0.03, rhand_pos.z - 0.01))
    bpy.context.view_layer.update()

    tip = bpy.data.objects.new("FlashlightTip", None)
    tip.empty_display_type = "PLAIN_AXES"
    tip.empty_display_size = 0.05
    bpy.context.collection.objects.link(tip)
    tip.parent = torch_obj
    tip.location = Vector((0.0, -0.125, 0.0))

    attach_to_bone(torch_obj, arm, "mixamorigRightHand")


def build_base_silhouette(template_fbx: Path, out_glb: Path) -> float:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(template_fbx))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    normalize_armature_and_action_bones(arm, None)

    arm.animation_data_clear()
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)

    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
        pb.rotation_euler = Euler((0.0, 0.0, 0.0))
        pb.scale = (1.0, 1.0, 1.0)
    bpy.ops.object.mode_set(mode="OBJECT")

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    bpy.context.view_layer.update()
    xs, ys, zs = [], [], []
    for m in meshes:
        for v in m.data.vertices:
            cw = m.matrix_world @ v.co
            xs.append(cw.x)
            ys.append(cw.y)
            zs.append(cw.z)

    min_z, max_z = min(zs), max(zs)
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    cur_h = max(0.1, max_z - min_z)
    factor = 1.72 / cur_h

    arm.scale = (factor, factor, factor)
    arm.location = (-cx * factor, -cy * factor, -min_z * factor)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)

    obsidian = get_or_create_obsidian_mat("LimboObsidian")
    for m in meshes:
        m.data.materials.clear()
        m.data.materials.append(obsidian)

    build_accessory_meshes(arm, obsidian)

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_animations=False,
        export_apply=True,
    )
    print(f"Exported base silhouette -> {out_glb} (height=1.72m, factor={factor:.6f})")
    return float(factor * 0.01)


def export_fbx_action_glb(
    fbx_path: Path,
    out_glb: Path,
    action_name: str,
    meter_scale: float,
) -> tuple[float, float]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(fbx_path))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    act = bpy.data.actions[0] if bpy.data.actions else None
    normalize_armature_and_action_bones(arm, act)

    stride_m = 0.0
    duration_sec = 1.0
    if act:
        stride_m = measure_hips_horizontal_span_m(arm, act)
        strip_hips_horizontal_and_scale(act, meter_scale)
        act.name = action_name
        # Keep only this action in bpy.data.actions
        for other in list(bpy.data.actions):
            if other != act:
                bpy.data.actions.remove(other)
        f0, f1 = act.frame_range
        sc_fps = max(1, bpy.context.scene.render.fps)
        duration_sec = round(float(max(1.0, f1 - f0)) / float(sc_fps), 3)

    bpy.ops.object.select_all(action="DESELECT")
    for o in list(bpy.data.objects):
        if o.type != "ARMATURE":
            bpy.data.objects.remove(o, do_unlink=True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    arm.scale = (meter_scale, meter_scale, meter_scale)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        use_selection=True,
        export_animations=True,
        export_nla_strips=False,
        export_force_sampling=True,
    )
    return duration_sec, stride_m


def _set_bone_euler(arm: bpy.types.Object, bone_name: str, rx: float, ry: float, rz: float, frame: int) -> None:
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ")
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def export_procedural_clip(
    template_fbx: Path,
    out_glb: Path,
    action_name: str,
    kind: str,
    meter_scale: float,
) -> tuple[float, float]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(template_fbx))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    normalize_armature_and_action_bones(arm, None)
    arm.animation_data_clear()
    for old_act in list(bpy.data.actions):
        bpy.data.actions.remove(old_act)
    for o in list(bpy.data.objects):
        if o.type != "ARMATURE":
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.context.scene.render.fps = 24
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    arm.scale = (meter_scale, meter_scale, meter_scale)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")

    act = bpy.data.actions.new(name=action_name)
    arm.animation_data_create()
    arm.animation_data.action = act

    if kind == "idle_shiver":
        frames, stride_m = 49, 0.0
        for f in range(1, frames + 1):
            u = (f - 1) / float(frames - 1)
            ph = u * math.pi * 2.0
            breath = math.sin(ph)
            shiver = math.sin(ph * 6.0) * 1.4
            _set_bone_euler(arm, "mixamorigSpine", 8.0 + breath * 1.8, shiver, 0.0, f)
            _set_bone_euler(arm, "mixamorigSpine2", 6.0 + breath * 2.2, -shiver, 0.0, f)
            _set_bone_euler(arm, "mixamorigHead", 4.0, math.sin(ph * 2.0) * 6.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigLeftArm", 64.0, 0.0, -10.0, f)
            _set_bone_euler(arm, "mixamorigLeftForeArm", 24.0, 0.0, -28.0, f)
            _set_bone_euler(arm, "mixamorigRightArm", 64.0, 0.0, 10.0, f)
            _set_bone_euler(arm, "mixamorigRightForeArm", 24.0, 0.0, 28.0, f)
    else:  # upper_torch_sweep
        frames, stride_m = 49, 0.0
        for f in range(1, frames + 1):
            u = (f - 1) / float(frames - 1)
            sweep = math.sin(u * math.pi * 2.0)
            _set_bone_euler(arm, "mixamorigSpine2", 4.0, sweep * 11.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigNeck", 0.0, sweep * 9.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigHead", -6.0 + sweep * 5.0, sweep * 14.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigRightShoulder", 0.0, 0.0, -8.0, f)
            _set_bone_euler(arm, "mixamorigRightArm", 22.0 + sweep * 12.0, sweep * 10.0, -70.0, f)
            _set_bone_euler(arm, "mixamorigRightForeArm", -18.0, 0.0, -34.0 + sweep * 12.0, f)
            _set_bone_euler(arm, "mixamorigLeftArm", 62.0, 0.0, -18.0, f)
            _set_bone_euler(arm, "mixamorigLeftForeArm", 20.0, 0.0, -18.0, f)

    bpy.ops.object.mode_set(mode="OBJECT")
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        use_selection=True,
        export_animations=True,
        export_nla_strips=False,
        export_force_sampling=True,
    )
    return round(float(frames - 1) / 24.0, 3), stride_m


def make_manifest_entry(
    action_id: str,
    rel_file: str,
    duration: float,
    measured_stride: float,
    loop: bool,
) -> dict:
    is_upper = action_id.startswith("upper_")
    is_loco = any(k in action_id.lower() for k in ("walk", "run", "dive", "straf", "stairs"))
    stride = measured_stride if measured_stride > 0.25 else (1.32 if is_loco else 0.0)
    speed = round(stride / max(0.1, duration), 3) if stride > 0.0 else 0.0
    entry = {
        "file": rel_file,
        "path": rel_file,
        "duration": duration,
        "durationSec": duration,
        "fps": 24,
        "layer": "upper" if is_upper else "base",
        "loop": loop,
        "strideMeters": stride,
        "naturalSpeedMps": speed,
    }
    if "jump" in action_id.lower():
        entry["phases"] = {"takeoff": 0.18, "apex": 0.50, "land": 0.82}
    if is_upper:
        entry["upperBodyOnly"] = True
        entry["boneMask"] = UPPER_BONE_MASK
    return entry


def main() -> None:
    HUMANOID_OUT.mkdir(parents=True, exist_ok=True)
    ACTIONS_OUT.mkdir(parents=True, exist_ok=True)

    tpose = RAW_MIXAMO / "T-Pose.fbx"
    if tpose.exists():
        base_fbx = tpose
    else:
        base_fbx = RAW_MIXAMO / "Slow Run.fbx"
        print("INFO: raw_assets/mixamo/T-Pose.fbx not present; using reset rest pose from Slow Run.fbx")

    meter_scale = build_base_silhouette(base_fbx, HUMANOID_OUT / "base_silhouette.glb")
    manifest_actions: dict[str, dict] = {}

    # 1. Batch-convert every *.fbx (other than T-Pose.fbx) to actions/<stem>.glb
    for fbx_path in sorted(RAW_MIXAMO.glob("*.fbx")):
        if fbx_path.name == "T-Pose.fbx":
            continue
        stem = fbx_path.stem
        out_glb = ACTIONS_OUT / f"{stem}.glb"
        dur, measured = export_fbx_action_glb(fbx_path, out_glb, stem, meter_scale)
        is_jump = "jump" in stem.lower() or "dive" in stem.lower()
        manifest_actions[stem] = make_manifest_entry(stem, f"actions/{stem}.glb", dur, measured, not is_jump)

    # 2. Canonical engine gameplay aliases matching scene.json + ActionRegistry
    fbx_aliases = [
        ("Standard Walk.fbx", "walk", True),
        ("Slow Run.fbx", "slow_run", True),
        ("Fast Run.fbx", "run", True),
        ("Injured Run.fbx", "injured_run", True),
        ("Cautious Backward Walk.fbx", "backward_walk", True),
        ("Running Backward.fbx", "run_backward", True),
        ("Jumping.fbx", "jump_base", False),
        ("Running Jump.fbx", "running_jump", False),
        ("Hiding.fbx", "hiding", True),
        ("Run Look Back.fbx", "upper_look_back", True),
        ("Laughing.fbx", "laughing", True),
    ]
    for fbx_name, alias, loop_flag in fbx_aliases:
        fbx_p = RAW_MIXAMO / fbx_name
        if not fbx_p.exists():
            continue
        out_glb = ACTIONS_OUT / f"{alias}.glb"
        dur, measured = export_fbx_action_glb(fbx_p, out_glb, alias, meter_scale)
        manifest_actions[alias] = make_manifest_entry(alias, f"actions/{alias}.glb", dur, measured, loop_flag)

    # 3. Procedural helper clips (idle_shiver + upper_torch_sweep)
    for proc_id in ("idle_shiver", "upper_torch_sweep"):
        dur, measured = export_procedural_clip(base_fbx, ACTIONS_OUT / f"{proc_id}.glb", proc_id, proc_id, meter_scale)
        manifest_actions[proc_id] = make_manifest_entry(proc_id, f"actions/{proc_id}.glb", dur, measured, True)

    manifest_path = ACTIONS_OUT / "action_manifest.json"
    manifest_path.write_text(
        json.dumps({"skeleton": "mixamorig", "fps": 24, "actions": manifest_actions}, indent=2),
        encoding="utf-8",
    )
    print(f"BATCH 3 HUMANOID COMPLETE -> {len(manifest_actions)} action entries in {manifest_path}")


if __name__ == "__main__":
    main()
