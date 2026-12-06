#!/usr/bin/env python3
"""Generate the PWA icon set (no external assets, no network)."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent / "public" / "icons"
BG = (9, 10, 13, 255)
STROKES = [((255, 89, 77), -20, 0.30, 0.46), ((243, 240, 232), 20, 0.50, 0.66), ((84, 227, 189), -20, 0.70, 0.34)]


def mark(size: int, inset: float, radius_ratio: float, transparent=False) -> Image.Image:
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0) if transparent else BG)
    if not transparent:
        mask = Image.new("L", (s, s), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * radius_ratio), fill=255)
        base = Image.new("RGBA", (s, s), BG)
        img = Image.composite(base, img, mask)

    box = s * (1 - inset * 2)
    origin = s * inset
    for colour, angle, cx, height in STROKES:
        w = max(2 * scale, int(box * 0.075))
        h = int(box * height)
        bar = Image.new("RGBA", (w, h), colour + (255,))
        bar = bar.rotate(angle, resample=Image.BICUBIC, expand=True)
        px = int(origin + box * cx - bar.width / 2)
        py = int(origin + box * 0.5 - bar.height / 2)
        img.alpha_composite(bar, (px, py))
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        mark(size, inset=0.16, radius_ratio=0.16).save(OUT / f"icon-{size}.png")
    # maskable: art inside the 80% safe zone, full-bleed background
    mark(512, inset=0.26, radius_ratio=0.0, transparent=False).save(OUT / "maskable-512.png")
    mark(180, inset=0.16, radius_ratio=0.0).save(OUT / "apple-touch-icon.png")
    mark(32, inset=0.12, radius_ratio=0.14).save(OUT / "favicon-32.png")
    mark(64, inset=0.14, radius_ratio=0.14).save(OUT / "favicon-64.png")
    print("icons:", ", ".join(sorted(p.name for p in OUT.glob("*.png"))))


if __name__ == "__main__":
    main()
