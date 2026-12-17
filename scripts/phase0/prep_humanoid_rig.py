"""
Phase 0 (Blender 4.5.10 Headless):
1. Normalizes Mixamo base humanoid armature + silhouette mesh -> assets/rigs/humanoid/base_silhouette.glb
   (height = 1.72m, origin at bottom-center feet y=0, canonical `mixamorig:*` bone names).
2. Converts all Mixamo FBXs in raw_assets/mixamo/ into In-Place armature-only .glb clips
   under assets/rigs/humanoid/actions/ and measures strideMeters before stripping Hips XZ drift.
3. Synthesizes clean procedural walk_in_place.glb, idle_shiver.glb, and upper_torch_sweep.glb
   using exact canonical mixamorig:* bones so every clip blends cleanly in Three.js.
4. Writes action_manifest.json and profiles/{raju,meena,child}.json.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path
import bpy
from mathutils import Euler, Quaternion

STUDIO_ROOT = Path(__file__).resolve().parents[2]
RAW_MIXAMO = STUDIO_ROOT / "raw_assets" / "mixamo"
HUMANOID_OUT = STUDIO_ROOT / "assets" / "rigs" / "humanoid"
ACTIONS_OUT = HUMANOID_OUT / "actions"
PROFILES_OUT = HUMANOID_OUT / "profiles"

MIXAMO_PREFIX_RE = re.compile(r"^mixamorig\d*:?")


def canonical_bone_name(name: str) -> str:
    bare = MIXAMO_PREFIX_RE.sub("", name)
    return f"mixamorig{bare}"


def normalize_armature_and_action_bones(arm_obj: bpy.types.Object, action: bpy.types.Action | None) -> None:
    for bone in arm_obj.data.bones:
        bone.name = canonical_bone_name(bone.name)
    if action:
        for fc in action.fcurves:
            m = re.match(r'^pose\.bones\["([^"]+)"\](\..*)$', fc.data_path)
            if m:
                fc.data_path = f'pose.bones["{canonical_bone_name(m.group(1))}"]{m.group(2)}'


def measure_hips_horizontal_span_m(arm_obj: bpy.types.Object, action: bpy.types.Action) -> float:
    """Measures total horizontal displacement of Hips (in meters) across the clip."""
    if not action:
        return 0.0
    scale_x = float(arm_obj.scale[0])
    min_x, max_x = 1e9, -1e9
    min_y, max_y = 1e9, -1e9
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
                # Mixamo FBX Hips local Z maps to forward/back travel before armature X-rot
                min_y, max_y = min(vals), max(vals)
    if not has_loc:
        return 0.0
    dx = (max_x - min_x) * scale_x if max_x > min_x else 0.0
    dz = (max_y - min_y) * scale_x if max_y > min_y else 0.0
    return round(float(math.hypot(dx, dz)), 3)


def strip_hips_horizontal_root_motion(action: bpy.types.Action, scale_factor: float = 1.0) -> None:
    """Converts Mixamo animation to In-Place in meters by locking horizontal Hips X/Z and scaling Y."""
    if not action:
        return
    for fc in action.fcurves:
        if 'pose.bones["mixamorigHips"].location' in fc.data_path:
            if fc.array_index in (0, 2) and fc.keyframe_points:
                base_val = float(fc.keyframe_points[0].co[1]) * scale_factor
                for kp in fc.keyframe_points:
                    kp.co[1] = base_val
                    kp.handle_left[1] = base_val
                    kp.handle_right[1] = base_val
            elif fc.array_index == 1 and fc.keyframe_points and scale_factor != 1.0:
                for kp in fc.keyframe_points:
                    kp.co[1] *= scale_factor
                    kp.handle_left[1] *= scale_factor
                    kp.handle_right[1] *= scale_factor


def reset_to_clean_base_and_export(template_fbx: Path, out_glb: Path) -> float:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(template_fbx))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    normalize_armature_and_action_bones(arm, None)

    # Clear actions and reset pose transforms so mesh sits in neutral standing bind pose
    arm.animation_data_clear()
    for old_act in list(bpy.data.actions):
        bpy.data.actions.remove(old_act)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
        pb.rotation_euler = Euler((0.0, 0.0, 0.0))
        pb.scale = (1.0, 1.0, 1.0)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Apply transforms cleanly and normalize bounding-box height to 1.72m at origin feet y=0
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    bpy.context.view_layer.update()
    zs = []
    for m in meshes:
        for v in m.data.vertices:
            co_w = m.matrix_world @ v.co
            zs.append(co_w.z)
    min_z, max_z = min(zs), max(zs)
    cur_h = max(0.1, max_z - min_z)
    factor = 1.72 / cur_h
    arm.scale = (factor, factor, factor)
    arm.location = (0.0, 0.0, -min_z * factor)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)

    # Assign a clean monochrome placeholder material (replaced at runtime in Three.js)
    mat = bpy.data.materials.new(name="LimboBaseMat")
    mat.use_nodes = False
    mat.diffuse_color = (0.02, 0.02, 0.03, 1.0)
    for m in meshes:
        m.data.materials.clear()
        m.data.materials.append(mat)

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_animations=False,
        export_apply=True,
    )
    print(f"Exported base silhouette -> {out_glb} (norm_factor={factor:.6f})")
    return float(factor * 0.01)


def export_mixamo_action_glb(fbx_path: Path, out_glb: Path, clip_name: str, meter_scale: float, fps: int = 24) -> tuple[float, float]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(fbx_path))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    act = bpy.data.actions[0] if bpy.data.actions else None
    normalize_armature_and_action_bones(arm, act)

    stride_m = 0.0
    duration_sec = 1.0
    if act:
        stride_m = measure_hips_horizontal_span_m(arm, act)
        strip_hips_horizontal_root_motion(act, meter_scale)
        act.name = clip_name
        f0, f1 = act.frame_range
        sc_fps = max(1, bpy.context.scene.render.fps)
        duration_sec = round(float(max(1.0, f1 - f0)) / float(sc_fps), 3)

    # Delete meshes and normalize Armature transform to meters matching base_silhouette.glb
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
        use_selection=True,
        export_animations=True,
        export_nla_strips=False,
        export_force_sampling=True,
    )
    return duration_sec, stride_m


def _set_bone_euler(arm: bpy.types.Object, bone_name: str, rx_deg: float, ry_deg: float, rz_deg: float, frame: int) -> None:
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), "XYZ")
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def build_procedural_mixamo_clip(template_fbx: Path, out_glb: Path, clip_name: str, kind: str, meter_scale: float) -> tuple[float, float]:
    """
    Synthesizes walk, idle_shiver, or upper_torch_sweep directly on the normalized metric
    mixamorig* skeleton so Three.js AnimationMixer blends them seamlessly with Mixamo clips.
    """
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

    act = bpy.data.actions.new(name=clip_name)
    arm.animation_data_create()
    arm.animation_data.action = act

    if kind == "walk":
        frames = 25
        stride_m = 1.48
        for f in range(1, frames + 1):
            u = (f - 1) / float(frames - 1)
            ph = u * math.pi * 2.0
            s = math.sin(ph)
            c = math.cos(ph)
            # Hips vertical double-bounce (in meters!)
            hips = arm.pose.bones["mixamorigHips"]
            hips.location = (0.0, abs(s) * 0.025 - 0.012, 0.0)
            hips.keyframe_insert(data_path="location", frame=f)
            _set_bone_euler(arm, "mixamorigHips", 3.0, s * 5.5, c * 2.0, f)
            _set_bone_euler(arm, "mixamorigSpine", 4.0, -s * 4.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigSpine2", 3.0, -s * 5.0, 0.0, f)
            # Legs stride
            _set_bone_euler(arm, "mixamorigLeftUpLeg", s * 28.0 - 4.0, 0.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigLeftLeg", max(0.0, -c) * 42.0 + 6.0, 0.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigLeftFoot", -s * 14.0, 0.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigRightUpLeg", -s * 28.0 - 4.0, 0.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigRightLeg", max(0.0, c) * 42.0 + 6.0, 0.0, 0.0, f)
            _set_bone_euler(arm, "mixamorigRightFoot", s * 14.0, 0.0, 0.0, f)
            # Natural counter-arm swing (left swings opposite left leg, right held slightly braced)
            _set_bone_euler(arm, "mixamorigLeftArm", 58.0, 0.0, -s * 16.0, f)
            _set_bone_euler(arm, "mixamorigLeftForeArm", 18.0, 0.0, -14.0, f)
            _set_bone_euler(arm, "mixamorigRightArm", 56.0, 0.0, s * 16.0, f)
            _set_bone_euler(arm, "mixamorigRightForeArm", 18.0, 0.0, 14.0, f)
    elif kind == "shiver":
        frames = 49
        stride_m = 0.0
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
        frames = 49
        stride_m = 0.0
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
        use_selection=True,
        export_animations=True,
        export_nla_strips=False,
        export_force_sampling=True,
    )
    return round(float(frames - 1) / 24.0, 3), stride_m


def main() -> None:
    HUMANOID_OUT.mkdir(parents=True, exist_ok=True)
    ACTIONS_OUT.mkdir(parents=True, exist_ok=True)
    PROFILES_OUT.mkdir(parents=True, exist_ok=True)

    template_fbx = RAW_MIXAMO / "Slow Run.fbx"
    meter_scale = reset_to_clean_base_and_export(template_fbx, HUMANOID_OUT / "base_silhouette.glb")

    manifest_actions: dict[str, dict] = {}

    # 1. Procedural core clips synced to Mixamo canonical bones
    for key, kind in (("walk", "walk"), ("idle_shiver", "shiver"), ("upper_torch_sweep", "upper_torch_sweep")):
        dur, stride = build_procedural_mixamo_clip(template_fbx, ACTIONS_OUT / f"{key}.glb", key, kind, meter_scale)
        entry = {
            "path": f"actions/{key}.glb",
            "durationSec": dur,
            "strideMeters": stride,
            "loop": True,
        }
        if key == "upper_torch_sweep":
            entry["upperBodyOnly"] = True
            entry["boneMask"] = [
                "mixamorigSpine1", "mixamorigSpine2", "mixamorigNeck", "mixamorigHead",
                "mixamorigRightShoulder", "mixamorigRightArm", "mixamorigRightForeArm", "mixamorigRightHand",
                "mixamorigLeftShoulder", "mixamorigLeftArm", "mixamorigLeftForeArm", "mixamorigLeftHand",
            ]
        manifest_actions[key] = entry

    # 2. All Mixamo FBX animations converted In-Place
    mixamo_map = [
        ("Slow Run.fbx", "slow_run", 2.35, True, False),
        ("Fast Run.fbx", "run", 3.15, True, False),
        ("Injured Run.fbx", "injured_run", 1.85, True, False),
        ("Cautious Backward Walk.fbx", "backward_walk", 1.15, True, False),
        ("Running Backward.fbx", "run_backward", 2.10, True, False),
        ("Jumping.fbx", "jump_base", 0.0, False, False),
        ("Running Jump.fbx", "running_jump", 2.60, False, False),
        ("Hiding.fbx", "hiding", 0.0, True, False),
        ("Run Look Back.fbx", "upper_look_back", 0.0, True, True),
        ("Laughing.fbx", "laughing", 0.0, True, False),
    ]
    for fbx_name, action_id, default_stride, loop_flag, upper_only in mixamo_map:
        fbx_p = RAW_MIXAMO / fbx_name
        if not fbx_p.exists():
            continue
        dur, measured = export_mixamo_action_glb(fbx_p, ACTIONS_OUT / f"{action_id}.glb", action_id, meter_scale)
        stride = measured if measured > 0.25 else default_stride
        entry = {
            "path": f"actions/{action_id}.glb",
            "durationSec": dur,
            "strideMeters": stride,
            "loop": loop_flag,
        }
        if upper_only:
            entry["upperBodyOnly"] = True
            entry["boneMask"] = [
                "mixamorigSpine1", "mixamorigSpine2", "mixamorigNeck", "mixamorigHead",
                "mixamorigRightShoulder", "mixamorigRightArm", "mixamorigRightForeArm",
                "mixamorigLeftShoulder", "mixamorigLeftArm", "mixamorigLeftForeArm",
            ]
        manifest_actions[action_id] = entry

    (ACTIONS_OUT / "action_manifest.json").write_text(
        json.dumps({"skeleton": "mixamorig", "fps": 24, "actions": manifest_actions}, indent=2),
        encoding="utf-8",
    )

    # 3. Character Profiles (strict pale-white #eef5ff eye pinprick grammar)
    profiles = {
        "raju": {
            "id": "raju",
            "displayName": "Raju",
            "heightMeters": 1.62,
            "silhouetteVariant": "boy_scarf_torch",
            "proportions": {"scaleX": 0.96, "scaleY": 0.94, "scaleZ": 0.96},
            "accessories": {"skirt": False, "ponytail": False, "scarf": True, "flashlightHand": "mixamorigRightHand"},
            "eyes": {"color": "#eef5ff", "radius": 0.022, "bloom": 0.35, "offset": [0.042, 0.035, 0.105], "separation": 0.056},
        },
        "meena": {
            "id": "meena",
            "displayName": "Meena",
            "heightMeters": 1.54,
            "silhouetteVariant": "girl_skirt_pigtail",
            "proportions": {"scaleX": 0.88, "scaleY": 0.895, "scaleZ": 0.88},
            "accessories": {"skirt": True, "ponytail": True, "scarf": True, "flashlightHand": None},
            "eyes": {"color": "#eef5ff", "radius": 0.022, "bloom": 0.35, "offset": [0.040, 0.034, 0.102], "separation": 0.054},
        },
        "child": {
            "id": "child",
            "displayName": "Village Child",
            "heightMeters": 1.38,
            "silhouetteVariant": "neutral",
            "proportions": {"scaleX": 0.80, "scaleY": 0.80, "scaleZ": 0.80},
            "accessories": {"skirt": False, "ponytail": False, "scarf": False, "flashlightHand": None},
            "eyes": {"color": "#eef5ff", "radius": 0.022, "bloom": 0.35, "offset": [0.038, 0.032, 0.098], "separation": 0.052},
        },
    }
    for pid, pdata in profiles.items():
        (PROFILES_OUT / f"{pid}.json").write_text(json.dumps(pdata, indent=2), encoding="utf-8")

    print("PHASE 0 HUMANOID RIG & ACTIONS COMPLETE")


if __name__ == "__main__":
    main()
