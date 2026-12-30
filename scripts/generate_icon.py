"""Generate the app icon (PNG + multi-size Windows ICO).

Run with the bundled Python environment:
    python scripts/generate_icon.py
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)

DESIGN = 1024
SCALE = 2
N = DESIGN * SCALE


def s(value):
    return int(round(value * SCALE))


def lerp_color(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


# Diagonal blue gradient.
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / (N - 1)
t = np.clip(0.56 * yy + 0.44 * xx, 0, 1)
start = np.array([63, 154, 236], dtype=np.float32)
mid = np.array([15, 108, 189], dtype=np.float32)
end = np.array([9, 78, 143], dtype=np.float32)
first = t <= 0.55
t1 = np.where(first, t / 0.55, 0)
t2 = np.where(first, 0, (t - 0.55) / 0.45)
rgb = np.empty((N, N, 3), dtype=np.float32)
for channel in range(3):
    rgb[:, :, channel] = np.where(
        first,
        start[channel] + (mid[channel] - start[channel]) * t1,
        mid[channel] + (end[channel] - mid[channel]) * t2,
    )

# Soft top-left sheen.
sheen = np.clip((0.72 - (0.58 * yy + 0.42 * xx)) / 0.72, 0, 1) ** 2 * 0.16
rgb = rgb + (255 - rgb) * sheen[:, :, None]
gradient = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB").convert("RGBA")

# Rounded-square mask with a transparent background.
mask = Image.new("L", (N, N), 0)
ImageDraw.Draw(mask).rounded_rectangle((s(20), s(20), s(1004), s(1004)), radius=s(232), fill=255)

base = Image.new("RGBA", (N, N), (0, 0, 0, 0))
base.paste(gradient, (0, 0), mask)

draw = ImageDraw.Draw(base)

# Soft subtle highlight just inside the top edge.
draw.rounded_rectangle(
    (s(28), s(28), s(996), s(996)),
    radius=s(226),
    outline=(255, 255, 255, 36),
    width=s(4),
)

# Speech bubble with a small tail.
draw.rounded_rectangle((s(190), s(270), s(812), s(654)), radius=s(148), fill=(255, 255, 255, 255))
draw.polygon([(s(300), s(638)), (s(300), s(790)), (s(470), s(642))], fill=(255, 255, 255, 255))

# Two text lines inside the bubble.
draw.rounded_rectangle((s(314), s(398), s(704), s(444)), radius=s(23), fill=(15, 108, 189, 255))
draw.rounded_rectangle((s(314), s(496), s(596), s(542)), radius=s(23), fill=(47, 139, 226, 255))

# Sparkle accent.
sparkle = [
    (s(772), s(142)),
    (s(797), s(211)),
    (s(865), s(236)),
    (s(797), s(261)),
    (s(772), s(330)),
    (s(747), s(261)),
    (s(679), s(236)),
    (s(747), s(211)),
]
draw.polygon(sparkle, fill=(255, 255, 255, 245))

# Fine shadow under the bubble for a subtle Fluent depth.
shadow = Image.new("RGBA", (N, N), (0, 0, 0, 0))
shadow_draw = ImageDraw.Draw(shadow)
shadow_draw.rounded_rectangle(
    (s(205), s(306), s(820), s(690)),
    radius=s(150),
    fill=(5, 46, 91, 85),
)
shadow = shadow.filter(ImageFilter.GaussianBlur(s(22)))
base = Image.alpha_composite(shadow, base)
draw = ImageDraw.Draw(base)
draw.rounded_rectangle((s(190), s(270), s(812), s(654)), radius=s(148), fill=(255, 255, 255, 255))
draw.polygon([(s(300), s(638)), (s(300), s(790)), (s(470), s(642))], fill=(255, 255, 255, 255))
draw.rounded_rectangle((s(314), s(398), s(704), s(444)), radius=s(23), fill=(15, 108, 189, 255))
draw.rounded_rectangle((s(314), s(496), s(596), s(542)), radius=s(23), fill=(47, 139, 226, 255))
draw.polygon(sparkle, fill=(255, 255, 255, 245))

final = base.resize((512, 512), Image.Resampling.LANCZOS)
png_path = ASSETS / "icon.png"
final.save(png_path)

icon_256 = final.resize((256, 256), Image.Resampling.LANCZOS)
ico_path = ASSETS / "icon.ico"
icon_256.save(
    ico_path,
    format="ICO",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)

print(f"Wrote {png_path}")
print(f"Wrote {ico_path}")
