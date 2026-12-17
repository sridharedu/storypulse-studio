"""
BATCH 2: 6-Plate `limbo_forest` Biome Processor (Pillow + numpy)
Processes raw_assets/biome_raw/L1_raw.png .. L4_raw.png into halo-free 3840x1440
monochrome silhouette RGBA plates, plus L0_sky_moon.png and L3_puddle_mask.png.
"""
from __future__ import annotations

from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

STUDIO_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = STUDIO_ROOT / "raw_assets" / "biome_raw"
OUT_DIR = STUDIO_ROOT / "assets" / "biomes" / "limbo_forest"

TARGET_W = 3840
TARGET_H = 1440


def hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def process_silhouette_plate(
    raw_path: Path,
    out_path: Path,
    hex_color: str,
    blur_radius: float,
) -> None:
    if not raw_path.exists():
        raise FileNotFoundError(f"Missing raw biome plate: {raw_path}")

    with Image.open(raw_path) as im:
        lum_img = im.convert("L").resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)

    lum = np.asarray(lum_img, dtype=np.float32)
    alpha_f = np.clip((245.0 - lum) / 225.0, 0.0, 1.0) * 255.0
    alpha_img = Image.fromarray(alpha_f.astype(np.uint8), mode="L")
    if blur_radius > 0.0:
        alpha_img = alpha_img.filter(ImageFilter.GaussianBlur(radius=blur_radius))

    r, g, b = hex_to_rgb(hex_color)
    rgba = np.empty((TARGET_H, TARGET_W, 4), dtype=np.uint8)
    rgba[..., 0] = r
    rgba[..., 1] = g
    rgba[..., 2] = b
    rgba[..., 3] = np.asarray(alpha_img, dtype=np.uint8)

    out_img = Image.fromarray(rgba, mode="RGBA")
    out_img.save(out_path, format="PNG")
    print(f"Saved {out_path.name} ({TARGET_W}x{TARGET_H} RGBA, {hex_color}, blur={blur_radius})")


def generate_sky_moon(out_path: Path) -> None:
    """3840x1440 RGB smooth radial silver-grey moonlit gradient + 1-bit dither."""
    y = np.linspace(0.0, 1.0, TARGET_H, dtype=np.float32)[:, None]
    x = np.linspace(0.0, 1.0, TARGET_W, dtype=np.float32)[None, :]

    # Moon center slightly above horizon and right-of-center for dramatic rim backlight
    cx, cy = 0.56, 0.34
    aspect = TARGET_W / float(TARGET_H)
    dx = (x - cx) * aspect
    dy = y - cy
    dist = np.sqrt(dx * dx + dy * dy)

    # Smooth radial falloff + subtle vertical horizon mist band
    radial = np.exp(- (dist ** 1.5) * 1.35)
    horizon_glow = np.exp(- ((y - 0.70) ** 2) / 0.075) * 0.28
    t = np.clip(radial * 0.88 + horizon_glow, 0.0, 1.0)

    # Genuine Playdead LIMBO luminous silver-grey moonlight mist (#5a636d edges -> #9aa5b0 central clearing)
    c_dark = np.array([90.0, 99.0, 109.0], dtype=np.float32)    # #5a636d
    c_light = np.array([154.0, 165.0, 176.0], dtype=np.float32) # #9aa5b0
    rgb = c_dark[None, None, :] + (c_light - c_dark)[None, None, :] * t[..., None]

    # Deterministic 1-bit dither to eliminate 8-bit gradient banding
    rng = np.random.default_rng(42)
    dither = rng.choice(np.array([-0.5, 0.5], dtype=np.float32), size=(TARGET_H, TARGET_W, 1))
    rgb_u8 = np.clip(np.rint(rgb + dither), 0.0, 255.0).astype(np.uint8)

    Image.fromarray(rgb_u8, mode="RGB").save(out_path, format="PNG")
    print(f"Saved {out_path.name} ({TARGET_W}x{TARGET_H} RGB)")


def generate_puddle_mask(out_path: Path) -> None:
    """3840x1440 'L' pure black with 3 soft-feathered organic white puddles along ground path."""
    mask = Image.new("L", (TARGET_W, TARGET_H), 0)
    draw = ImageDraw.Draw(mask)

    # 3 organic puddles positioned along the lower ground path (y ~ 80%-90% of height)
    puddles = [
        # (center_x_px, center_y_px, rx_px, ry_px)
        (920, 1215, 290, 26),
        (1980, 1235, 360, 30),
        (2980, 1205, 260, 24),
    ]
    for cx, cy, rx, ry in puddles:
        # Layered slightly offset ellipses for organic non-geometric puddle contours
        draw.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=255)
        draw.ellipse((cx - int(rx * 0.72), cy - int(ry * 0.85), cx + int(rx * 0.92), cy + int(ry * 0.75)), fill=255)
        draw.ellipse((cx - int(rx * 0.95), cy - int(ry * 0.65), cx + int(rx * 0.55), cy + int(ry * 0.90)), fill=255)

    mask = mask.filter(ImageFilter.GaussianBlur(radius=18.0))
    mask.save(out_path, format="PNG")
    print(f"Saved {out_path.name} ({TARGET_W}x{TARGET_H} L)")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    specs = [
        ("L1_raw.png", "L1_far_trees.png", "#3a424b", 3.0),
        ("L2_raw.png", "L2_mid_banyan_web.png", "#0e1014", 1.2),
        ("L3_raw.png", "L3_ground_rocks.png", "#050507", 0.0),
        ("L4_raw.png", "L4_fg_roots_ferns.png", "#040406", 4.0),
    ]
    for raw_name, out_name, hex_col, blur in specs:
        process_silhouette_plate(RAW_DIR / raw_name, OUT_DIR / out_name, hex_col, blur)

    generate_sky_moon(OUT_DIR / "L0_sky_moon.png")
    generate_puddle_mask(OUT_DIR / "L3_puddle_mask.png")
    print("BATCH 2 COMPLETE: 6 limbo_forest plates saved.")


if __name__ == "__main__":
    main()
