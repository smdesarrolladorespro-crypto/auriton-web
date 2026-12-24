"""Genera los iconos de Auriton Music (Pillow)."""
from PIL import Image, ImageDraw, ImageFilter
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
os.makedirs(OUT, exist_ok=True)

def lerp(a, b, t): return int(a + (b - a) * t)

def gradient(size, c1=(108, 92, 255), c2=(0, 208, 255), c3=(255, 70, 190)):
    img = Image.new("RGB", (size, size)); px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x / size * 0.55 + y / size * 0.45)
            if t < 0.55:
                u = t / 0.55; col = (lerp(c1[0], c2[0], u), lerp(c1[1], c2[1], u), lerp(c1[2], c2[2], u))
            else:
                u = (t - 0.55) / 0.45; col = (lerp(c2[0], c3[0], u), lerp(c2[1], c3[1], u), lerp(c2[2], c3[2], u))
            px[x, y] = col
    return img

def draw_icon(size, maskable=False):
    S = size * 2
    bg = gradient(S).convert("RGBA")
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0)); gd = ImageDraw.Draw(glow)
    gd.ellipse([S*0.12, S*0.06, S*0.88, S*0.82], fill=(255, 255, 255, 46))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.09))
    bg = Image.alpha_composite(bg, glow)
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
    if maskable:
        cx, cy = S * 0.5, S * 0.5
        bars = [(-0.165, 0.055, 0.30), (-0.082, 0.055, 0.50), (0.0, 0.06, 0.66), (0.082, 0.055, 0.50), (0.165, 0.055, 0.30)]
        wf_scale = 0.72
    else:
        cx, cy = S * 0.5, S * 0.52
        bars = [(-0.20, 0.06, 0.36), (-0.10, 0.06, 0.62), (0.0, 0.065, 0.84), (0.10, 0.06, 0.62), (0.20, 0.06, 0.36)]
        wf_scale = 1.0
    for dx, w, h in bars:
        x0 = cx + dx * S - w * S / 2; x1 = cx + dx * S + w * S / 2
        y0 = cy - h * S * wf_scale / 2; y1 = cy + h * S * wf_scale / 2
        d.rounded_rectangle([x0, y0, x1, y1], radius=w * S / 2, fill=(255, 255, 255, 245))
    d.ellipse([cx - S*0.115, cy - S*0.42*wf_scale, cx - S*0.045, cy - S*0.35*wf_scale], fill=(255, 255, 255, 220))
    bg = Image.alpha_composite(bg, layer)
    return bg.resize((size, size), Image.LANCZOS)

def rounded(img, radius_ratio=0.22):
    size = img.size[0]
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0)); out.paste(img, (0, 0), mask); return out

for s in (192, 512):
    rounded(draw_icon(s)).save(os.path.join(OUT, f"icon-{s}.png"))
    draw_icon(s, maskable=True).save(os.path.join(OUT, f"maskable-{s}.png"))
rounded(draw_icon(180)).save(os.path.join(OUT, "apple-touch-icon.png"))
rounded(draw_icon(32)).save(os.path.join(OUT, "favicon-32.png"))
print("iconos generados en", OUT)
