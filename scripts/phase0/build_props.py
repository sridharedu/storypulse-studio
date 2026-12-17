"""
Generates two crisp pure-black silhouette prop assets for the 115s Director's Cut:
1. assets/props/spider_silhouette.png (256x256 RGBA, pure #050507 orb-weaver silhouette)
2. assets/props/bird_flap_strip.png (1024x256 RGBA, 4-frame 256x256 wing-flap silhouette strip)
"""
from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw

STUDIO_ROOT = Path(__file__).resolve().parents[2]
PROPS_OUT = STUDIO_ROOT / "assets" / "props"
INK = (5, 5, 7, 255)


def build_spider(out_path: Path) -> None:
    w, h = 256, 256
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Abdomen + cephalothorax hanging downward
    d.ellipse((104, 62, 152, 124), fill=INK)
    d.ellipse((114, 118, 142, 154), fill=INK)

    # 8 sharp articulated arachnid legs
    cx, cy = 128, 126
    leg_angles = [
        (-55, -22, 46, 48),
        (-28, 8, 52, 44),
        (10, 42, 50, 42),
        (48, 78, 42, 36),
    ]
    for side in (-1, 1):
        for a1_deg, a2_deg, l1, l2 in leg_angles:
            a1 = math.radians(a1_deg)
            a2 = math.radians(a2_deg)
            kx = cx + side * math.cos(a1) * l1
            ky = cy + math.sin(a1) * l1
            fx = kx + side * math.cos(a2) * l2
            fy = ky + math.sin(a2) * l2 + 18
            d.line([(cx + side * 8, cy), (kx, ky), (fx, fy)], fill=INK, width=5)
            d.ellipse((kx - 3, ky - 3, kx + 3, ky + 3), fill=INK)

    img.save(out_path, format="PNG")
    print(f"Saved spider silhouette -> {out_path}")


def build_bird_strip(out_path: Path) -> None:
    fw, fh = 256, 256
    strip = Image.new("RGBA", (fw * 4, fh), (0, 0, 0, 0))

    # 4 wing-flap phases: high upstroke, mid downstroke, full downstroke, glide/recover
    wing_phases = [
        (-62, -48),  # Frame 0: wings swept high up
        (-12, 6),    # Frame 1: wings snapping downward across horizon
        (48, 58),    # Frame 2: full deep downstroke beneath body
        (-24, -14),  # Frame 3: quick up-sweep recovery
    ]

    for idx, (ang1, ang2) in enumerate(wing_phases):
        frame = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        d = ImageDraw.Draw(frame)
        bx, by = 128, 134

        # Sleek nocturnal crow/raven body & sharp beak pointing right (+X)
        d.polygon([
            (bx - 34, by + 6),
            (bx - 6, by - 12),
            (bx + 26, by - 8),
            (bx + 44, by - 18),  # head crown
            (bx + 62, by - 13),  # sharp beak tip
            (bx + 44, by - 6),
            (bx + 24, by + 10),
            (bx - 18, by + 14),
            (bx - 56, by + 22),  # fanned tail feathers
            (bx - 52, by + 4),
        ], fill=INK)

        # Twin dramatic silhouette wings (primary & trailing edge)
        for sign, x_off in ((1, 4), (-1, -10)):
            r1 = math.radians(ang1)
            r2 = math.radians(ang2)
            mid_x = bx + x_off - 14 + math.cos(r1) * 54 * (0.45 if sign < 0 else -0.55)
            mid_y = by - 6 + math.sin(r1) * 72
            tip_x = mid_x + math.cos(r2) * 44 * (-0.65 if sign > 0 else 0.35)
            tip_y = mid_y + math.sin(r2) * 48
            d.polygon([
                (bx + x_off + 12, by - 6),
                (mid_x, mid_y),
                (tip_x, tip_y),
                (tip_x - 14, tip_y + 12),
                (mid_x - 16, mid_y + 18),
                (bx + x_off - 12, by + 4),
            ], fill=INK)

        strip.paste(frame, (idx * fw, 0))

    strip.save(out_path, format="PNG")
    print(f"Saved 4-frame bird flap strip -> {out_path}")


def main() -> None:
    PROPS_OUT.mkdir(parents=True, exist_ok=True)
    build_spider(PROPS_OUT / "spider_silhouette.png")
    build_bird_strip(PROPS_OUT / "bird_flap_strip.png")


if __name__ == "__main__":
    main()
