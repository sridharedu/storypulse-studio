"""
Phase 0 (Blender 4.5.10 Headless):
Builds normalized LIMBO silhouette creature rigs & NLA clips:
1. assets/rigs/serpent/king_cobra.glb (12-bone spine/hood/jaw + crawl, rear_up, hood_flare_idle, strike_lunge)
2. assets/rigs/quadruped/hound_wolf.glb + hound_manifest.json (18-bone canine + prowl_walk, idle_snarl, turn_left)
"""
from __future__ import annotations

import json
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Euler, Vector

STUDIO_ROOT = Path(__file__).resolve().parents[2]
SERPENT_OUT = STUDIO_ROOT / "assets" / "rigs" / "serpent"
QUADRUPED_OUT = STUDIO_ROOT / "assets" / "rigs" / "quadruped"


def assign_obsidian_mat(obj: bpy.types.Object, name: str = "LimboObsidian") -> None:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = False
    mat.diffuse_color = (0.02, 0.02, 0.03, 1.0)
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def add_cylinder_segment(bm: bmesh.types.BMesh, p0: Vector, p1: Vector, r0: float, r1: float, segs: int = 10) -> None:
    diff = p1 - p0
    length = diff.length
    if length < 1e-4:
        return
    z_axis = diff.normalized()
    up = Vector((0, 0, 1)) if abs(z_axis.z) < 0.9 else Vector((1, 0, 0))
    x_axis = up.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    ring0, ring1 = [], []
    for i in range(segs):
        ang = (i / segs) * math.pi * 2.0
        ca, sa = math.cos(ang), math.sin(ang)
        v0 = p0 + (x_axis * ca + y_axis * sa) * r0
        v1 = p1 + (x_axis * ca + y_axis * sa) * r1
        ring0.append(bm.verts.new(v0))
        ring1.append(bm.verts.new(v1))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((ring0[i], ring0[ni], ring1[ni], ring1[i]))
    bm.faces.new(list(reversed(ring0)))
    bm.faces.new(ring1)


def build_king_cobra(out_glb: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 24

    # 12-bone serpent hierarchy (extending along +X from tail=0.0 to head=2.40, y=0, ground z=0)
    bone_pts = [
        (-1.20, 0.0, 0.05),
        (-0.96, 0.0, 0.06),
        (-0.72, 0.0, 0.07),
        (-0.48, 0.0, 0.08),
        (-0.24, 0.0, 0.09),
        (0.00,  0.0, 0.10),
        (0.24,  0.0, 0.11),
        (0.48,  0.0, 0.12),
        (0.72,  0.0, 0.13),
        (0.92,  0.0, 0.15),
        (1.08,  0.0, 0.17),
        (1.22,  0.0, 0.17),
    ]
    radii = [0.028, 0.045, 0.062, 0.076, 0.082, 0.080, 0.074, 0.070, 0.115, 0.135, 0.078, 0.052]

    arm_data = bpy.data.armatures.new("CobraArmature")
    arm_obj = bpy.data.objects.new("CobraArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    bones = []
    for i in range(11):
        b = arm_data.edit_bones.new(f"Cobra_Spine_{i:02d}")
        b.head = Vector(bone_pts[i])
        b.tail = Vector(bone_pts[i + 1])
        if i > 0:
            b.parent = bones[-1]
            b.use_connect = True
        bones.append(b)
    jaw = arm_data.edit_bones.new("Cobra_Jaw")
    jaw.head = Vector((1.06, 0.0, 0.145))
    jaw.tail = Vector((1.21, 0.0, 0.13))
    jaw.parent = bones[-1]
    bpy.ops.object.mode_set(mode="OBJECT")

    # Tapered organic serpent + wide cobra hood geometry
    mesh = bpy.data.meshes.new("KingCobraMesh")
    mesh_obj = bpy.data.objects.new("KingCobra", mesh)
    bpy.context.collection.objects.link(mesh_obj)
    bm = bmesh.new()
    for i in range(len(bone_pts) - 1):
        p0 = Vector(bone_pts[i])
        p1 = Vector(bone_pts[i + 1])
        add_cylinder_segment(bm, p0, p1, radii[i], radii[i + 1], segs=12)
    bm.to_mesh(mesh)
    bm.free()

    # Flatten Y-profile slightly on hood bones 8 & 9 for iconic wide cobra silhouette from side/oblique
    for v in mesh.vertices:
        if 0.65 <= v.co.x <= 1.04:
            v.co.z = 0.13 + (v.co.z - 0.13) * 1.45
            v.co.y *= 1.35

    assign_obsidian_mat(mesh_obj)
    mesh_obj.parent = arm_obj
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")

    # Create 4 NLA clips: crawl, rear_up, hood_flare_idle, strike_lunge
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    arm_obj.animation_data_create()

    def make_clip(name: str, frame_count: int, fn) -> None:
        act = bpy.data.actions.new(name=name)
        arm_obj.animation_data.action = act
        for f in range(1, frame_count + 1):
            u = (f - 1) / float(max(1, frame_count - 1))
            fn(u, f)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, act)
        strip.action_frame_end = frame_count
        arm_obj.animation_data.action = None

    def set_rot(bname: str, rx: float, ry: float, rz: float, f: int) -> None:
        pb = arm_obj.pose.bones[bname]
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ")
        pb.keyframe_insert(data_path="rotation_euler", frame=f)

    def crawl_fn(u: float, f: int) -> None:
        ph = u * math.pi * 2.0
        for i in range(11):
            w = math.sin(ph - i * 0.65) * (16.0 if i < 8 else 6.0)
            set_rot(f"Cobra_Spine_{i:02d}", 0.0, 0.0, w, f)
        set_rot("Cobra_Jaw", 0.0, 2.0, 0.0, f)

    def rear_fn(u: float, f: int) -> None:
        e = u * u * (3.0 - 2.0 * u)
        for i in range(11):
            if i < 5:
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, 0.0, (i - 2) * 14.0 * e, f)
            elif i < 9:
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, -21.0 * e, 0.0, f)
            else:
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, 22.0 * e, 0.0, f)
        set_rot("Cobra_Jaw", 0.0, 18.0 * e, 0.0, f)

    def idle_fn(u: float, f: int) -> None:
        sway = math.sin(u * math.pi * 2.0) * 5.0
        for i in range(11):
            if i < 5:
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, 0.0, (i - 2) * 14.0, f)
            elif i < 9:
                set_rot(f"Cobra_Spine_{i:02d}", sway * 0.35, -21.0, sway * 0.25, f)
            else:
                set_rot(f"Cobra_Spine_{i:02d}", -sway * 0.4, 22.0, 0.0, f)
        set_rot("Cobra_Jaw", 0.0, 14.0 + abs(sway), 0.0, f)

    def strike_fn(u: float, f: int) -> None:
        lunge = math.sin(min(1.0, u * 1.4) * math.pi)
        for i in range(11):
            if i < 5:
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, 0.0, (i - 2) * 14.0, f)
            elif i < 9:
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, -21.0 + lunge * 22.0, 0.0, f)
            else:
                set_rot(f"Cobra_Spine_{i:02d}", 0.0, 22.0 - lunge * 16.0, 0.0, f)
        set_rot("Cobra_Jaw", 0.0, 18.0 + lunge * 28.0, 0.0, f)

    make_clip("crawl", 25, crawl_fn)
    make_clip("rear_up", 36, rear_fn)
    make_clip("hood_flare_idle", 49, idle_fn)
    make_clip("strike_lunge", 19, strike_fn)
    bpy.ops.object.mode_set(mode="OBJECT")

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out_glb), export_format="GLB", export_nla_strips=True)
    print(f"Exported King Cobra rig -> {out_glb}")


def build_hound_wolf(out_glb: Path, manifest_path: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 24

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

    root = mk("Hound_Hips", (-0.36, 0, 0.56), (-0.12, 0, 0.57))
    spine = mk("Hound_Spine", (-0.12, 0, 0.57), (0.24, 0, 0.60), root)
    chest = mk("Hound_Chest", (0.24, 0, 0.60), (0.44, 0, 0.62), spine)
    neck = mk("Hound_Neck", (0.42, 0, 0.63), (0.58, 0, 0.76), chest)
    head = mk("Hound_Head", (0.58, 0, 0.76), (0.78, 0, 0.74), neck)
    jaw = mk("Hound_Jaw", (0.60, 0, 0.71), (0.76, 0, 0.68), head)
    tail0 = mk("Hound_Tail0", (-0.38, 0, 0.56), (-0.64, 0, 0.52), root)
    tail1 = mk("Hound_Tail1", (-0.64, 0, 0.52), (-0.88, 0, 0.44), tail0)

    legs = {}
    for side_tag, sy in (("L", 0.11), ("R", -0.11)):
        fl_u = mk(f"Hound_FrontUpLeg_{side_tag}", (0.36, sy, 0.54), (0.32, sy, 0.31), chest)
        fl_l = mk(f"Hound_FrontLeg_{side_tag}", (0.32, sy, 0.31), (0.36, sy, 0.03), fl_u)
        rl_u = mk(f"Hound_RearUpLeg_{side_tag}", (-0.32, sy, 0.52), (-0.38, sy, 0.29), root)
        rl_l = mk(f"Hound_RearLeg_{side_tag}", (-0.38, sy, 0.29), (-0.35, sy, 0.03), rl_u)
        legs[side_tag] = (fl_u, fl_l, rl_u, rl_l)

    bpy.ops.object.mode_set(mode="OBJECT")

    mesh = bpy.data.meshes.new("HoundMesh")
    mesh_obj = bpy.data.objects.new("HoundMesh", mesh)
    bpy.context.collection.objects.link(mesh_obj)
    bm = bmesh.new()

    segs = [
        ((-0.40, 0, 0.55), (-0.12, 0, 0.57), 0.145, 0.16),
        ((-0.12, 0, 0.57), (0.24, 0, 0.60), 0.16, 0.19),
        ((0.24, 0, 0.60), (0.45, 0, 0.63), 0.19, 0.165),
        ((0.42, 0, 0.63), (0.58, 0, 0.76), 0.14, 0.11),
        ((0.56, 0, 0.75), (0.76, 0, 0.74), 0.11, 0.065),  # Snout
        ((0.55, 0.06, 0.82), (0.53, 0.07, 0.94), 0.035, 0.008),  # Pointed ear L
        ((0.55, -0.06, 0.82), (0.53, -0.07, 0.94), 0.035, 0.008),  # Pointed ear R
        ((-0.38, 0, 0.56), (-0.64, 0, 0.52), 0.052, 0.042),
        ((-0.64, 0, 0.52), (-0.88, 0, 0.44), 0.042, 0.018),
    ]
    for sy in (0.11, -0.11):
        segs.extend([
            ((0.36, sy, 0.54), (0.32, sy, 0.30), 0.068, 0.042),
            ((0.32, sy, 0.30), (0.36, sy, 0.0), 0.042, 0.032),
            ((-0.32, sy, 0.52), (-0.38, sy, 0.28), 0.082, 0.046),
            ((-0.38, sy, 0.28), (-0.35, sy, 0.0), 0.046, 0.034),
        ])
    for p0, p1, r0, r1 in segs:
        add_cylinder_segment(bm, Vector(p0), Vector(p1), r0, r1, segs=10)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.validate(verbose=True)

    assign_obsidian_mat(mesh_obj)
    mesh_obj.parent = arm_obj
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")

    bpy.ops.object.mode_set(mode="POSE")
    arm_obj.animation_data_create()

    def set_rot(bname: str, rx: float, ry: float, rz: float, f: int) -> None:
        pb = arm_obj.pose.bones[bname]
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ")
        pb.keyframe_insert(data_path="rotation_euler", frame=f)

    def make_clip(name: str, frame_count: int, fn) -> None:
        act = bpy.data.actions.new(name=name)
        arm_obj.animation_data.action = act
        for f in range(1, frame_count + 1):
            u = (f - 1) / float(max(1, frame_count - 1))
            fn(u, f)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, act)
        strip.action_frame_end = frame_count
        arm_obj.animation_data.action = None

    def prowl_fn(u: float, f: int) -> None:
        ph = u * math.pi * 2.0
        s = math.sin(ph)
        c = math.cos(ph)
        set_rot("Hound_Chest", 0.0, 4.0 + abs(s) * 3.0, 0.0, f)
        set_rot("Hound_Neck", 0.0, 12.0, s * 2.0, f)
        set_rot("Hound_Head", 0.0, -8.0, 0.0, f)
        set_rot("Hound_Tail0", 0.0, -4.0, s * 8.0, f)
        set_rot("Hound_FrontUpLeg_L", 0.0, s * 26.0, 0.0, f)
        set_rot("Hound_FrontLeg_L", 0.0, -max(0.0, c) * 28.0, 0.0, f)
        set_rot("Hound_FrontUpLeg_R", 0.0, -s * 26.0, 0.0, f)
        set_rot("Hound_FrontLeg_R", 0.0, -max(0.0, -c) * 28.0, 0.0, f)
        set_rot("Hound_RearUpLeg_L", 0.0, -s * 24.0, 0.0, f)
        set_rot("Hound_RearLeg_L", 0.0, max(0.0, -c) * 24.0, 0.0, f)
        set_rot("Hound_RearUpLeg_R", 0.0, s * 24.0, 0.0, f)
        set_rot("Hound_RearLeg_R", 0.0, max(0.0, c) * 24.0, 0.0, f)

    def snarl_fn(u: float, f: int) -> None:
        br = math.sin(u * math.pi * 2.0)
        set_rot("Hound_Chest", 0.0, 7.0 + br * 2.0, 0.0, f)
        set_rot("Hound_Neck", 0.0, 15.0, 0.0, f)
        set_rot("Hound_Head", 0.0, -10.0, 0.0, f)
        set_rot("Hound_Jaw", 0.0, 16.0 + abs(br) * 14.0, 0.0, f)
        set_rot("Hound_Tail0", 0.0, -10.0, br * 6.0, f)

    def turn_fn(u: float, f: int) -> None:
        set_rot("Hound_Neck", 0.0, 8.0, -25.0 * u, f)
        set_rot("Hound_Head", 0.0, -4.0, -30.0 * u, f)

    make_clip("prowl_walk", 25, prowl_fn)
    make_clip("idle_snarl", 37, snarl_fn)
    make_clip("turn_left", 19, turn_fn)
    bpy.ops.object.mode_set(mode="OBJECT")

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out_glb), export_format="GLB", export_nla_strips=True)

    manifest = {
        "id": "hound_wolf",
        "strideMeters": 1.35,
        "eyes": {
            "color": "#d62828",
            "radius": 0.024,
            "bloom": 0.65,
            "bone": "Hound_Head",
            "offset": [0.06, 0.04, 0.065],
        },
        "actions": {
            "prowl_walk": {"durationSec": 1.0, "strideMeters": 1.35, "loop": True},
            "idle_snarl": {"durationSec": 1.5, "strideMeters": 0.0, "loop": True},
            "turn_left": {"durationSec": 0.75, "strideMeters": 0.0, "loop": False},
        },
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Exported Hound Wolf rig -> {out_glb}")


def main() -> None:
    build_king_cobra(SERPENT_OUT / "king_cobra.glb")
    build_hound_wolf(QUADRUPED_OUT / "hound_wolf.glb", QUADRUPED_OUT / "hound_manifest.json")


if __name__ == "__main__":
    main()
