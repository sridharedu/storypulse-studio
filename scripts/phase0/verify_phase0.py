"""
BATCH 4 (Step 1) — Phase 0 Asset Verification & Composite Preview:
- Asserts every expected .glb, .json, and .png in assets/ exists and is > 0 bytes.
- Asserts all 6 biome PNGs are 3840x1440 and L1, L2, L3_ground, L4 are RGBA with transparent pixels.
- Composites L0 -> L1 -> fog -> L2 -> L3_ground -> L4 into
  assets/_phase0_preview/biome_stack_preview.png (1920x720) and prints a PASS/FAIL table.
"""
from __future__ import annotations

import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

STUDIO_ROOT = Path(__file__).resolve().parents[2]
ASSETS_DIR = STUDIO_ROOT / "assets"
BIOME_DIR = ASSETS_DIR / "biomes" / "limbo_forest"
HUMANOID_DIR = ASSETS_DIR / "rigs" / "humanoid"
ACTIONS_DIR = HUMANOID_DIR / "actions"
PREVIEW_OUT = ASSETS_DIR / "_phase0_preview" / "biome_stack_preview.png"

BIOME_PLATES = [
    ("L0_sky_moon.png", "RGB", False),
    ("L1_far_trees.png", "RGBA", True),
    ("L2_mid_banyan_web.png", "RGBA", True),
    ("L3_ground_rocks.png", "RGBA", True),
    ("L4_fg_roots_ferns.png", "RGBA", True),
    ("L3_puddle_mask.png", "L", False),
]


def main() -> None:
    results: list[tuple[str, bool, str]] = []

    def record(name: str, ok: bool, detail: str) -> None:
        results.append((name, ok, detail))

    # 1. Check Biome PNGs
    loaded_plates: dict[str, Image.Image] = {}
    for fname, expected_mode, need_alpha in BIOME_PLATES:
        p = BIOME_DIR / fname
        if not p.exists() or p.stat().st_size == 0:
            record(f"biome/{fname}", False, "missing or 0 bytes")
            continue
        with Image.open(p) as im:
            im.load()
            size_ok = im.size == (3840, 1440)
            mode_ok = im.mode == expected_mode
            alpha_ok = True
            if need_alpha and mode_ok:
                alpha_min = int(np.asarray(im.getchannel("A")).min())
                alpha_ok = alpha_min < 255
            ok = size_ok and mode_ok and alpha_ok
            detail = f"{im.size[0]}x{im.size[1]} {im.mode} ({p.stat().st_size // 1024}KB)"
            if not alpha_ok:
                detail += " [NO TRANSPARENCY]"
            record(f"biome/{fname}", ok, detail)
            loaded_plates[fname] = im.copy()

    # 2. Check Humanoid base + profiles + action_manifest + all action GLBs
    base_glb = HUMANOID_DIR / "base_silhouette.glb"
    record(
        "humanoid/base_silhouette.glb",
        base_glb.exists() and base_glb.stat().st_size > 0,
        f"{base_glb.stat().st_size // 1024}KB" if base_glb.exists() else "missing",
    )

    for prof in ("raju.json", "meena.json", "child.json"):
        pp = HUMANOID_DIR / "profiles" / prof
        record(
            f"profiles/{prof}",
            pp.exists() and pp.stat().st_size > 0,
            f"{pp.stat().st_size}B" if pp.exists() else "missing",
        )

    manifest_path = ACTIONS_DIR / "action_manifest.json"
    if manifest_path.exists() and manifest_path.stat().st_size > 0:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        actions = data.get("actions", {})
        record("actions/action_manifest.json", len(actions) > 0, f"{len(actions)} actions")
        for aid, spec in actions.items():
            rel = spec.get("file") or spec.get("path") or ""
            gp = HUMANOID_DIR / rel
            ok = gp.exists() and gp.stat().st_size > 0
            if not ok:
                record(f"actions/{aid}", False, f"missing {rel}")
    else:
        record("actions/action_manifest.json", False, "missing or empty")

    # 3. Check Predator GLBs
    cobra_glb = ASSETS_DIR / "rigs" / "serpent" / "king_cobra.glb"
    record(
        "serpent/king_cobra.glb",
        cobra_glb.exists() and cobra_glb.stat().st_size > 0,
        f"{cobra_glb.stat().st_size // 1024}KB" if cobra_glb.exists() else "missing",
    )
    hound_glb = ASSETS_DIR / "rigs" / "quadruped" / "hound_wolf.glb"
    record(
        "quadruped/hound_wolf.glb",
        hound_glb.exists() and hound_glb.stat().st_size > 0,
        f"{hound_glb.stat().st_size // 1024}KB" if hound_glb.exists() else "missing",
    )

    # 4. Composite L0 -> L1 -> fog -> L2 -> L3_ground -> L4 into 1920x720 preview
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    l0 = loaded_plates["L0_sky_moon.png"].convert("RGBA").resize((1920, 720), Image.Resampling.LANCZOS)
    l1 = loaded_plates["L1_far_trees.png"].resize((1920, 720), Image.Resampling.LANCZOS)
    l2 = loaded_plates["L2_mid_banyan_web.png"].resize((1920, 720), Image.Resampling.LANCZOS)
    l3 = loaded_plates["L3_ground_rocks.png"].resize((1920, 720), Image.Resampling.LANCZOS)
    l4 = loaded_plates["L4_fg_roots_ferns.png"].resize((1920, 720), Image.Resampling.LANCZOS)

    # Subtle silver-grey atmospheric fog band between L1 and L2
    fog = Image.new("RGBA", (1920, 720), (0, 0, 0, 0))
    fog_arr = np.zeros((720, 1920, 4), dtype=np.uint8)
    y_norm = np.linspace(0.0, 1.0, 720, dtype=np.float32)[:, None]
    fog_alpha = np.clip(np.exp(-((y_norm - 0.62) ** 2) / 0.06) * 58.0, 0.0, 255.0).astype(np.uint8)
    fog_arr[..., 0] = 165
    fog_arr[..., 1] = 175
    fog_arr[..., 2] = 188
    fog_arr[..., 3] = fog_alpha
    fog = Image.fromarray(fog_arr, mode="RGBA")

    comp = Image.alpha_composite(l0, l1)
    comp = Image.alpha_composite(comp, fog)
    comp = Image.alpha_composite(comp, l2)
    comp = Image.alpha_composite(comp, l3)
    comp = Image.alpha_composite(comp, l4)
    comp.convert("RGB").save(PREVIEW_OUT, format="PNG")
    record("preview/biome_stack_preview.png", PREVIEW_OUT.exists() and PREVIEW_OUT.stat().st_size > 0, "1920x720 RGB")

    # 5. Print PASS/FAIL table
    print("\n=== PHASE 0 VERIFICATION REPORT ===")
    print(f"{'ASSET':<36} | {'STATUS':<6} | DETAIL")
    print("-" * 76)
    all_ok = True
    for name, ok, detail in results:
        status = "PASS" if ok else "FAIL"
        if not ok:
            all_ok = False
        print(f"{name:<36} | {status:<6} | {detail}")
    print("-" * 76)
    print(f"OVERALL: {'PASS' if all_ok else 'FAIL'}\n")
    if not all_ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
