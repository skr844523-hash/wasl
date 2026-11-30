#!/usr/bin/env python3
"""WASL launcher icons + splash, from the app's own SVG mark (rendered by Chrome)."""
import os
from PIL import Image, ImageDraw

RES = "/downloads/wasl/android/app/src/main/res"
MARK = Image.open("/downloads/svg/mark.png").convert("RGBA")
BUBBLE = Image.open("/downloads/svg/bubble.png").convert("RGBA")
DARK = (6, 10, 9)
DENS = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}


def fit(img, size, scale=1.0):
    """Crop to content, scale so content is `scale` of size, centre on transparent canvas."""
    box = img.getbbox()
    im = img.crop(box)
    w, h = im.size
    target = size * scale
    f = min(target / w, target / h)
    im = im.resize((max(1, int(w * f)), max(1, int(h * f))), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return canvas


def gradient_tile(size, radius):
    """Diagonal teal gradient rounded square, matching the app mark."""
    stops = [(0.0, (46, 230, 168)), (0.55, (15, 180, 127)), (1.0, (11, 111, 99))]
    base = Image.new("RGB", (size, size))
    d = ImageDraw.Draw(base)
    for y in range(size):
        for_x = y / max(1, size - 1)
        # diagonal: average of x and y progress, approximated per row + horizontal blend
        t = for_x
        for i in range(len(stops) - 1):
            a, ca = stops[i]
            b, cb = stops[i + 1]
            if a <= t <= b:
                k = (t - a) / (b - a)
                row = tuple(int(ca[j] + (cb[j] - ca[j]) * k) for j in range(3))
                break
        else:
            row = stops[-1][1]
        d.line([(0, y), (size, y)], fill=row)
    # light horizontal blend toward the left-top highlight
    hl = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hl)
    for x in range(size):
        a = int(26 * (1 - x / max(1, size - 1)))
        hd.line([(x, 0), (x, size)], fill=(255, 255, 255, a))
    base = Image.alpha_composite(base.convert("RGBA"), hl)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask)
    return out


for dens, px in DENS.items():
    out = os.path.join(RES, f"mipmap-{dens}")
    os.makedirs(out, exist_ok=True)
    fit(MARK, px, 1.0).save(os.path.join(out, "ic_launcher.png"))

    # round icon: circular gradient tile + the bubble
    rnd = gradient_tile(px, px // 2)
    mask = Image.new("L", (px, px), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, px - 1, px - 1], fill=255)
    circle = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    circle.paste(rnd, (0, 0), mask)
    circle.alpha_composite(fit(BUBBLE, px, 0.60))
    circle.save(os.path.join(out, "ic_launcher_round.png"))

    # adaptive foreground: 108dp canvas, bubble inside the 66dp safe zone
    fpx = int(round(px * 108 / 48))
    fit(BUBBLE, fpx, 0.58).save(os.path.join(out, "ic_launcher_foreground.png"))
    print("icons", dens, px)

SPLASH = {
    "drawable": (480, 320),
    "drawable-port-mdpi": (320, 480),
    "drawable-port-hdpi": (480, 800),
    "drawable-port-xhdpi": (720, 1280),
    "drawable-port-xxhdpi": (960, 1600),
    "drawable-port-xxxhdpi": (1280, 1920),
    "drawable-land-mdpi": (480, 320),
    "drawable-land-hdpi": (800, 480),
    "drawable-land-xhdpi": (1280, 720),
    "drawable-land-xxhdpi": (1600, 960),
    "drawable-land-xxxhdpi": (1920, 1280),
}

for d, (w, h) in SPLASH.items():
    out = os.path.join(RES, d)
    os.makedirs(out, exist_ok=True)
    img = Image.new("RGB", (w, h), DARK)
    mark = fit(MARK, int(min(w, h) * 0.62), 1.0)
    img.paste(mark, ((w - mark.width) // 2, (h - mark.height) // 2), mark)
    img.save(os.path.join(out, "splash.png"))
    print("splash", d, w, h)
