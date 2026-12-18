"""Generates the app logo (PNG) and every launcher icon from one drawing. Needs Pillow.
Usage: python3 scripts/gen-assets.py   -> writes res/mipmap-*/ and store-assets/logo-*.png"""
import os, math
from PIL import Image, ImageDraw, ImageChops

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
RES = os.path.join(ROOT, 'android/app/src/main/res')
OUT = os.path.join(ROOT, 'store-assets')
SS = 4  # supersampling factor

NAVY, PRIMARY, ELECTRIC, LIGHT = (9, 43, 85), (21, 101, 216), (41, 121, 255), (234, 243, 255)

def gradient(size):
    img = Image.new('RGB', (size, size)); px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x * 0.35 + y * 0.65) / size
            px[x, y] = tuple(int(NAVY[i] + (PRIMARY[i] - NAVY[i]) * t) for i in range(3))
    return img

def mark(size, scale=1.0, dy=0):
    """The logo mark on a transparent square canvas. scale < 1 keeps it inside the adaptive-icon safe zone."""
    S = size * SS
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    k = S / 1024.0
    def P(x, y): return ((512 + (x - 512) * scale) * k, (512 + (y - 512) * scale + dy) * k)
    def box(x0, y0, x1, y1): a, b = P(x0, y0), P(x1, y1); return [a[0], a[1], b[0], b[1]]
    r = lambda v: v * scale * k
    # folder back + tab
    d.rounded_rectangle(box(150, 300, 874, 800), radius=r(70), fill=(190, 214, 255, 255))
    d.rounded_rectangle(box(150, 250, 470, 420), radius=r(56), fill=(190, 214, 255, 255))
    # document sheet (rotated) peeking out
    sheet = Image.new('RGBA', (S, S), (0, 0, 0, 0)); sd = ImageDraw.Draw(sheet)
    sd.rounded_rectangle(box(290, 190, 650, 560), radius=r(34), fill=LIGHT + (255,))
    for i, w in enumerate((250, 200, 230)):
        sd.rounded_rectangle(box(335, 270 + i * 70, 335 + w, 292 + i * 70), radius=r(11), fill=(120, 160, 220, 255))
    c = P(470, 380)
    img.alpha_composite(sheet.rotate(6, center=c, resample=Image.BICUBIC))
    d = ImageDraw.Draw(img)
    # folder front
    d.rounded_rectangle(box(150, 400, 874, 800), radius=r(70), fill=(255, 255, 255, 255))
    # badge with check
    cx, cy, R = 735, 735, 175
    a, b = P(cx - R - 26, cy - R - 26), P(cx + R + 26, cy + R + 26)
    d.ellipse([a[0], a[1], b[0], b[1]], fill=(255, 255, 255, 255))
    a, b = P(cx - R, cy - R), P(cx + R, cy + R)
    d.ellipse([a[0], a[1], b[0], b[1]], fill=ELECTRIC + (255,))
    pts = [P(cx - 82, cy + 4), P(cx - 22, cy + 66), P(cx + 86, cy - 62)]
    d.line(pts, fill=(255, 255, 255, 255), width=int(r(46)), joint='curve')
    for p in (pts[0], pts[2]):
        d.ellipse([p[0] - r(23), p[1] - r(23), p[0] + r(23), p[1] + r(23)], fill=(255, 255, 255, 255))
    return img.resize((size, size), Image.LANCZOS)

def rounded_icon(size, radius_frac=0.22):
    bg = gradient(size).convert('RGBA')
    m = mark(size, 0.9, 6)
    bg.alpha_composite(m)
    mask = Image.new('L', (size * SS, size * SS), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size * SS - 1, size * SS - 1], radius=int(size * SS * radius_frac), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0)); out.paste(bg, (0, 0), mask)
    return out

def round_icon(size):
    bg = gradient(size).convert('RGBA'); bg.alpha_composite(mark(size, 0.82, 6))
    mask = Image.new('L', (size * SS, size * SS), 0); ImageDraw.Draw(mask).ellipse([0, 0, size * SS - 1, size * SS - 1], fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0)); out.paste(bg, (0, 0), mask); return out

os.makedirs(OUT, exist_ok=True)
rounded_icon(1024).save(os.path.join(OUT, 'logo-1024.png'))
rounded_icon(512).save(os.path.join(OUT, 'logo-512.png'))
# transparent mark only (for README / docs)
mark(512, 1.0).save(os.path.join(OUT, 'logo-mark-512.png'))
dens = {'mdpi': (48, 108), 'hdpi': (72, 162), 'xhdpi': (96, 216), 'xxhdpi': (144, 324), 'xxxhdpi': (192, 432)}
for name, (legacy, fg) in dens.items():
    d = os.path.join(RES, 'mipmap-' + name); os.makedirs(d, exist_ok=True)
    rounded_icon(legacy, 0.2).save(os.path.join(d, 'ic_launcher.png'))
    mark(fg, 0.58, 4).save(os.path.join(d, 'ic_launcher_fg.png'))   # adaptive foreground: content stays inside the 66dp safe zone
print('assets written')
