"""
Phase 0: Normalize raw_assets/biome_raw/*.png into 3840x1440 aligned transparent PNGs,
synthesize L0_sky.png, L3_puddle_mask.png, seamless fog_perlin_seamless.png,
8-frame 35mm film_grain_pack, and assets/biomes/limbo_forest/biome.json.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

STUDIO_ROOT = Path(__file__).resolve().parents[2]
RAW_BIOME_DIR = STUDIO_ROOT / "raw_assets" / "biome_raw"
BIOME_OUT = STUDIO_ROOT / "assets" / "biomes" / "limbo_forest"
TEX_OUT = STUDIO_ROOT / "assets" / "textures"
GRAIN_OUT = TEX_OUT / "film_grain_pack"

TARGET_W = 3840
TARGET_H = 1440


def remove_bottom_right_sparkle(arr: np.ndarray, mode: str) -> np.ndarray:
    """Cleanly removes Gemini's bottom-right star watermark (~95x95 region) on raw plates."""
    h, w, _ = arr.shape
    out = arr.copy()
    x0, y0 = max(0, w - 125), max(0, h - 125)
    if mode in ("ground", "solid_bottom"):
        # Bottom corners of L1/L2/L3 are solid black ground silhouette
        out[y0:h, x0:w, 0:3] = 4
    elif mode == "l4":
        # L4 bottom-right corner is dense dark corner framing shadow/ferns
        out[y0:h, x0:w, 0:3] = np.minimum(out[y0:h, x0:w, 0:3], 12)
    else:
        out[y0:h, x0:w, 0:3] = 255
    return out


def key_silhouette_rgba(
    src_path: Path,
    ink_rgb: tuple[int, int, int],
    sparkle_mode: str,
    low_lum: float = 95.0,
    high_lum: float = 242.0,
) -> Image.Image:
    """
    Converts a crisp black-on-white silhouette plate into a halo-free RGBA plate
    and expands horizontally with seamless mirror wings to 3840x1440.
    """
    im = Image.open(src_path).convert("RGBA")
    arr = np.array(im, dtype=np.uint8)
    arr = remove_bottom_right_sparkle(arr, sparkle_mode)

    rgb = arr[..., :3].astype(np.float32)
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]

    # Map bright white background -> 0 alpha, dark ink -> 255 alpha (no white fringe)
    alpha_f = np.clip((high_lum - lum) / max(1.0, high_lum - low_lum), 0.0, 1.0)
    alpha_f = np.power(alpha_f, 1.12)

    rgba = np.zeros((arr.shape[0], arr.shape[1], 4), dtype=np.uint8)
    # Subtle internal tonal variation for distant trunks while staying strictly obsidian-silver
    detail = np.clip(lum / 255.0, 0.0, 0.25)
    rgba[..., 0] = np.clip(ink_rgb[0] + detail * 28.0, 0, 255).astype(np.uint8)
    rgba[..., 1] = np.clip(ink_rgb[1] + detail * 28.0, 0, 255).astype(np.uint8)
    rgba[..., 2] = np.clip(ink_rgb[2] + detail * 32.0, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(alpha_f * 255.0, 0, 255).astype(np.uint8)

    keyed = Image.fromarray(rgba, mode="RGBA")
    # Scale proportionally so height matches TARGET_H (1440), giving ~3360px width
    scaled_w = int(round(keyed.width * (TARGET_H / keyed.height)))
    scaled = keyed.resize((scaled_w, TARGET_H), Image.Resampling.LANCZOS)

    if scaled_w >= TARGET_W:
        left = (scaled_w - TARGET_W) // 2
        return scaled.crop((left, 0, left + TARGET_W, TARGET_H))

    # Seamless horizontal mirror-wing extension to full 3840px overscan width
    pad_total = TARGET_W - scaled_w
    pad_l = pad_total // 2
    pad_r = pad_total - pad_l
    out = Image.new("RGBA", (TARGET_W, TARGET_H), (ink_rgb[0], ink_rgb[1], ink_rgb[2], 0))
    out.paste(scaled, (pad_l, 0))
    if pad_l > 0:
        wing_l = scaled.crop((0, 0, pad_l, TARGET_H)).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        out.paste(wing_l, (0, 0))
    if pad_r > 0:
        wing_r = scaled.crop((scaled_w - pad_r, 0, scaled_w, TARGET_H)).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        out.paste(wing_r, (pad_l + scaled_w, 0))
    return out


def build_l0_sky(out_path: Path) -> None:
    """Synthesizes banding-free 3840x1440 radial silver-grey moonlit sky mist."""
    yy, xx = np.mgrid[0:TARGET_H, 0:TARGET_W].astype(np.float32)
    cx = TARGET_W * 0.53
    cy = TARGET_H * 0.34
    dx = (xx - cx) / (TARGET_W * 0.55)
    dy = (yy - cy) / (TARGET_H * 0.85)
    dist = np.sqrt(dx * dx + dy * dy)

    # Smooth moonlit radial glow (#8c949e core -> #383e46 mid -> #090b0d edge)
    glow = np.exp(-dist * dist * 1.85)
    rng = np.random.default_rng(202612)
    dither = rng.uniform(-0.65, 0.65, size=(TARGET_H, TARGET_W)).astype(np.float32)

    r = np.clip(9.0 + glow * 132.0 + dither, 5, 225).astype(np.uint8)
    g = np.clip(11.0 + glow * 140.0 + dither, 5, 232).astype(np.uint8)
    b = np.clip(13.0 + glow * 150.0 + dither, 7, 240).astype(np.uint8)
    a = np.full((TARGET_H, TARGET_W), 255, dtype=np.uint8)
    Image.fromarray(np.stack([r, g, b, a], axis=-1), mode="RGBA").save(out_path, optimize=True)


def extract_ground_profile_and_puddles(l3_img: Image.Image, mask_out: Path) -> list[dict]:
    """
    Extracts normalized ground height Y from L3_ground.png alpha mask and paints
    aligned trail puddle shapes into L3_puddle_mask.png.
    """
    arr = np.array(l3_img)
    alpha = arr[..., 3]
    h, w = alpha.shape
    profile = []

    # Sample 96 points across width: topmost opaque ground pixel for each x column
    ground_y_px = np.zeros(w, dtype=np.float32)
    for x in range(w):
        ys = np.where(alpha[:, x] > 160)[0]
        # Focus on lower 45% terrain silhouette
        low_ys = ys[ys > int(h * 0.50)]
        ground_y_px[x] = float(low_ys[0]) if len(low_ys) else float(h * 0.85)

    for i in range(96):
        nx = i / 95.0
        px = int(round(nx * (w - 1)))
        # Convert image Y (0=top, h=bottom) to world ground offset relative to plate height
        # Plate world height at z=0 is computed from FOV=20, z=32 (~11.3m total visible height)
        ny = float(ground_y_px[px]) / float(h)
        profile.append({"nx": round(float(nx), 4), "ny": round(ny, 4)})

    # Build L3_puddle_mask.png: soft organic puddles nestled at low valleys in ground plane
    mask = Image.new("L", (TARGET_W, TARGET_H), 0)
    draw = ImageDraw.Draw(mask)
    puddle_specs = [
        (0.37, 0.845, 210, 26),
        (0.55, 0.852, 260, 30),
        (0.71, 0.842, 185, 24),
    ]
    for cx_n, cy_n, rx, ry in puddle_specs:
        cx = int(cx_n * TARGET_W)
        # Snap puddle vertically just below local terrain crest
        col_y = int(ground_y_px[cx]) + 22
        cy = max(int(cy_n * TARGET_H), min(TARGET_H - ry - 12, col_y))
        draw.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=255)
        draw.ellipse((cx - rx * 0.6, cy - ry * 1.15, cx + rx * 0.75, cy + ry * 0.85), fill=255)

    mask = mask.filter(ImageFilter.GaussianBlur(radius=9))
    mask.save(mask_out, optimize=True)
    return profile


def build_seamless_fog_texture(out_path: Path, size: int = 1024) -> None:
    """Builds a seamlessly tileable periodic multi-octave silver-grey fog texture."""
    rng = np.random.default_rng(7711)
    u = np.linspace(0.0, 2.0 * math.pi, size, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 2.0 * math.pi, size, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(u, v)

    field = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    for freq in (1, 2, 3, 5, 8, 13):
        for _ in range(3):
            fx = int(rng.integers(1, freq + 1)) * (1 if rng.random() > 0.5 else -1)
            fy = int(rng.integers(1, freq + 1)) * (1 if rng.random() > 0.5 else -1)
            ph = float(rng.uniform(0, 2.0 * math.pi))
            field += np.sin(fx * uu + fy * vv + ph) * amp
        amp *= 0.58

    field = (field - field.min()) / max(1e-6, (field.max() - field.min()))
    alpha = np.clip(np.power(field, 1.35) * 235.0, 0, 235).astype(np.uint8)
    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    rgba[..., 0] = 108  # #6c737a silver-grey mist
    rgba[..., 1] = 115
    rgba[..., 2] = 122
    rgba[..., 3] = alpha
    Image.fromarray(rgba, mode="RGBA").save(out_path, optimize=True)


def build_film_grain_pack(out_dir: Path, count: int = 8, size: int = 512) -> None:
    """Generates 8 deterministic 35mm monochrome film grain PNG plates."""
    out_dir.mkdir(parents=True, exist_ok=True)
    for idx in range(count):
        rng = np.random.default_rng(9100 + idx * 97)
        coarse = rng.normal(128.0, 22.0, (size // 2, size // 2))
        coarse_img = Image.fromarray(np.clip(coarse, 0, 255).astype(np.uint8), mode="L").resize(
            (size, size), Image.Resampling.BILINEAR
        )
        fine = rng.normal(0.0, 14.0, (size, size))
        combined = np.clip(np.array(coarse_img, dtype=np.float32) + fine, 0, 255).astype(np.uint8)
        rgb = np.stack([combined, combined, combined], axis=-1)
        Image.fromarray(rgb, mode="RGB").save(out_dir / f"grain_{idx:02d}.png", optimize=True)


def main() -> None:
    BIOME_OUT.mkdir(parents=True, exist_ok=True)
    TEX_OUT.mkdir(parents=True, exist_ok=True)

    print("1/5 Building L0_sky.png...")
    build_l0_sky(BIOME_OUT / "L0_sky.png")

    print("2/5 Keying L1_trees.png, L2_banyan.png, L3_ground.png, L4_foreground.png (3840x1440)...")
    l1 = key_silhouette_rgba(RAW_BIOME_DIR / "L1_raw.png", ink_rgb=(22, 25, 30), sparkle_mode="ground")
    l1.save(BIOME_OUT / "L1_trees.png", optimize=True)

    l2 = key_silhouette_rgba(RAW_BIOME_DIR / "L2_raw.png", ink_rgb=(10, 11, 14), sparkle_mode="ground")
    l2.save(BIOME_OUT / "L2_banyan.png", optimize=True)

    l3 = key_silhouette_rgba(RAW_BIOME_DIR / "L3_raw.png", ink_rgb=(5, 5, 7), sparkle_mode="ground")
    l3.save(BIOME_OUT / "L3_ground.png", optimize=True)

    l4 = key_silhouette_rgba(RAW_BIOME_DIR / "L4_raw.png", ink_rgb=(3, 3, 5), sparkle_mode="l4")
    l4.save(BIOME_OUT / "L4_foreground.png", optimize=True)

    print("3/5 Extracting L3 ground contour & L3_puddle_mask.png...")
    profile = extract_ground_profile_and_puddles(l3, BIOME_OUT / "L3_puddle_mask.png")

    print("4/5 Generating fog_perlin_seamless.png & 8 film grain plates...")
    build_seamless_fog_texture(TEX_OUT / "fog_perlin_seamless.png")
    build_film_grain_pack(GRAIN_OUT, count=8, size=512)

    print("5/5 Writing biome.json...")
    biome_manifest = {
        "id": "limbo_forest",
        "aspect": 16 / 9,
        "plateResolution": [TARGET_W, TARGET_H],
        "cameraDefaults": {
            "fovDeg": 20,
            "cameraZ": 32,
            "centerY": 1.45,
            "visibleHeightAtZ0": 11.28,
            "visibleWidthAtZ0": 20.05,
        },
        "planes": [
            {"id": "L0_sky", "path": "L0_sky.png", "z": -34.0, "tint": "#ffffff", "transparent": False},
            {"id": "L1_trees", "path": "L1_trees.png", "z": -22.0, "tint": "#ffffff", "transparent": True},
            {"id": "L2_banyan", "path": "L2_banyan.png", "z": -9.0, "tint": "#ffffff", "transparent": True},
            {"id": "L3_ground", "path": "L3_ground.png", "z": 0.0, "tint": "#ffffff", "transparent": True},
            {"id": "L4_foreground", "path": "L4_foreground.png", "z": 4.5, "tint": "#ffffff", "transparent": True},
        ],
        "puddleMask": "L3_puddle_mask.png",
        "groundY": -1.45,
        "groundProfile": profile,
    }
    (BIOME_OUT / "biome.json").write_text(json.dumps(biome_manifest, indent=2), encoding="utf-8")
    print(f"PHASE 0 BIOME PREP COMPLETE -> {BIOME_OUT}")


if __name__ == "__main__":
    main()
