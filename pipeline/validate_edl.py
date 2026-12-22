#!/usr/bin/env python3
"""
v3.1 Pre-Render EDL & Continuity Critic Linter (`validate_edl.py`).
Hard errors block export:
  - Schema version != 3.1
  - Invalid 6-digit hex colors
  - Missing blueprint refs or duplicate shot IDs
  - Overlapping entity lifecycle IDs
  - Ground lane actors closer than 2.2 world units
  - active_rect outside container_resolution
Soft warnings guide editorial polish without blocking contemplative slow cinema:
  - High-energy shot exceeding 6.5s when allow_long_take is false
  - Consecutive identical lens focal lengths when allow_long_take is false
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BP_DIR = ROOT / "engine/src/v31/blueprints"
DEFAULT_SCENE = ROOT / "engine/src/v31/scenes/rainbow_clearing_slow_cinema.json"
HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def validate_all(scene_path: Path):
    errors = []
    warnings = []

    blueprints = {}
    for p in sorted(BP_DIR.glob("*.json")):
        bp = json.loads(p.read_text(encoding="utf-8"))
        blueprints[bp["blueprint_id"]] = bp
        if bp.get("schema_version") != "3.1":
            errors.append(f"blueprint:{p.name} schema_version != 3.1")
        for n in bp.get("topology", {}).get("nodes", []):
            for hx in n.get("palette", []):
                if not HEX_RE.match(hx):
                    errors.append(f"blueprint:{p.name}.{n['id']} invalid hex {hx}")

    scene = json.loads(scene_path.read_text(encoding="utf-8"))
    if scene.get("schema_version") != "3.1":
        errors.append("scene.schema_version != 3.1")

    cw, ch = scene["container_resolution"]
    ax, ay, aw, ah = scene["active_rect"]
    if ax < 0 or ay < 0 or ax + aw > cw or ay + ah > ch or aw <= 0 or ah <= 0:
        errors.append(f"scene.active_rect {scene['active_rect']} outside container {scene['container_resolution']}")

    seen_shots = set()
    prev_lens = None
    for sh in scene.get("shots", []):
        sid = sh["id"]
        if sid in seen_shots:
            errors.append(f"Duplicate shot id: {sid}")
        seen_shots.add(sid)

        allow_long = bool(sh.get("editorial_flags", {}).get("allow_long_take", False))
        dur = float(sh["duration_sec"])
        energy = float(sh["beat_energy"])
        lens = float(sh["camera"]["lens_mm"])

        if not allow_long and energy >= 0.7 and dur > 6.5:
            warnings.append(f"shot:{sid} duration {dur:.1f}s is long for beat_energy={energy:.2f} (allow_long_take=false)")
        if not allow_long and prev_lens is not None and abs(prev_lens - lens) < 1.0:
            warnings.append(f"shot:{sid} repeats consecutive {lens:.0f}mm lens")
        prev_lens = lens

        # Lifecycle overlap & ground lane clearance (>= 2.2u)
        intervals = {}
        ground_ents = []
        for ent in sh.get("entities", []):
            eid = ent["id"]
            if ent["blueprint_ref"] not in blueprints:
                errors.append(f"shot:{sid} entity:{eid} unknown blueprint_ref {ent['blueprint_ref']}")
            st = float(ent["spawn_t"])
            en = float(ent["despawn_t"]) if ent["despawn_t"] is not None else dur
            if en <= st:
                errors.append(f"shot:{sid} entity:{eid} invalid lifecycle [{st}, {en}]")
            for ps, pe in intervals.get(eid, []):
                if max(st, ps) < min(en, pe):
                    errors.append(f"shot:{sid} entity:{eid} lifecycle ID overlap")
            intervals.setdefault(eid, []).append((st, en))
            if ent.get("lane", "ground") == "ground":
                ground_ents.append((eid, float(ent["init_pos"][0]), float(ent.get("to_pos", ent["init_pos"])[0]), st, en))

        # Check ground actor separation at start, mid, and end of overlap
        for i in range(len(ground_ents)):
            for j in range(i + 1, len(ground_ents)):
                a = ground_ents[i]
                b = ground_ents[j]
                ov_s = max(a[3], b[3])
                ov_e = min(a[4], b[4])
                if ov_e <= ov_s:
                    continue
                for u in (0.0, 0.25, 0.5, 0.75, 1.0):
                    t = ov_s + (ov_e - ov_s) * u
                    ua = (t - a[3]) / max(1e-6, a[4] - a[3])
                    ub = (t - b[3]) / max(1e-6, b[4] - b[3])
                    xa = a[1] + (a[2] - a[1]) * ua
                    xb = b[1] + (b[2] - b[1]) * ub
                    gap = abs(xa - xb)
                    if gap < 2.2:
                        errors.append(f"shot:{sid} ground collision: {a[0]} & {b[0]} gap={gap:.2f}u < 2.20u at t={t:.2f}s")
                        break

    return errors, warnings


def main():
    scene_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SCENE
    errors, warnings = validate_all(scene_path)
    print(f"[validate_edl] Checked {scene_path.name}: {len(errors)} error(s), {len(warnings)} warning(s)")
    for w in warnings:
        print(f"  WARN: {w}")
    for e in errors:
        print(f"  ERROR: {e}")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
