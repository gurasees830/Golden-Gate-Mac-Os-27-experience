"""Draws the abstract wallpapers, Silk Folds and Bay Glass, from formulas (no external imagery).
The Golden Gate pictures come from golden-gate/render.py.

Usage: python3 -I wallpapers.py <out_dir> [names...]
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import zoom

W, H = 2880, 1800


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t)
    if t.ndim == 2:
        t = t[..., None]
    return a * (1 - t) + b * t


def col(hexs):
    hexs = hexs.lstrip('#')
    return np.array([int(hexs[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def fbm(h, w, base=8, octaves=6, persistence=0.5, seed=0, stretch=1.0):
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        gh = max(2, int(base * (2 ** o) / stretch))
        gw = max(2, int(base * (2 ** o) * w / h))
        g = r.random((gh + 3, gw + 3)).astype(np.float32)
        up = zoom(g, (h / gh, w / gw), order=3)[:h, :w]
        out += amp * up
        tot += amp
        amp *= persistence
    out /= tot
    return (out - out.min()) / (out.max() - out.min() + 1e-6)


YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)
NX, NY = XX / W, YY / H


def vertical_gradient(stops):
    """stops: list of (pos, hex)"""
    img = np.zeros((H, W, 3), np.float32)
    pos = [p for p, _ in stops]
    cols = [col(c) for _, c in stops]
    for ch in range(3):
        img[..., ch] = np.interp(NY, pos, [c[ch] for c in cols])
    return img


def glow(cx, cy, r, aspect=1.0):
    d2 = ((NX - cx) * W) ** 2 + (((NY - cy) * H) * aspect) ** 2
    return np.exp(-d2 / (2 * (r * W) ** 2))


def finish(img, grain=0.012, vignette=0.22, seed=1):
    v = 1 - vignette * (((NX - 0.5) * 1.1) ** 2 + ((NY - 0.5) * 1.3) ** 2)
    img = img * v[..., None]
    n = np.random.default_rng(seed).normal(0, grain, (H, W, 1)).astype(np.float32)
    img = img + n
    return np.clip(img, 0, 1)


def save(img, path, quality=90):
    im = Image.fromarray((np.clip(img, 0, 1) ** (1 / 1.0) * 255).astype(np.uint8))
    im.save(path, quality=quality, optimize=True, progressive=True)
    th = im.resize((480, 300), Image.LANCZOS)
    th.save(path.replace('.jpg', '-thumb.jpg'), quality=82)


# ---------------------------------------------------------------- silk folds
def folds(dark=False):
    xs = np.linspace(0, 1, W)
    # each sheet: boundary curve y = c(x); sheet covers region BELOW-RIGHT (y > c(x)) or above
    def curve(a, b, c, d, e):
        return a + b * xs + c * np.sin(xs * d + e)

    sheets = [
        # (curve params, side, colorL, colorR)
        ((0.42, -0.70, 0.30, 4.2, 0.2), 1),
        ((0.78, -0.80, 0.30, 4.0, 0.6), 1),
        ((1.12, -0.86, 0.28, 3.8, 0.9), 1),
        ((1.45, -0.92, 0.26, 3.6, 1.2), 1),
        ((1.80, -0.98, 0.24, 3.4, 1.5), 1),
    ]
    if dark:
        palL = [col('#3a2a52'), col('#2a2346'), col('#1d1a38'), col('#2b1e3d'), col('#151329'), col('#0c0b1c')]
        palR = [col('#20263f'), col('#283050'), col('#3a3a63'), col('#4b3f6b'), col('#2c2c52'), col('#1a1b38')]
        rim_c = col('#f6c98d')
        base = vertical_gradient([(0, '#0d0c1d'), (1, '#1b1630')])
    else:
        palL = [col('#c7a173'), col('#e9d5bb'), col('#a3774b'), col('#efe1cf'), col('#b8936c'), col('#f3e8db')]
        palR = [col('#7a6f86'), col('#cfc9d4'), col('#575269'), col('#e2dfe6'), col('#8b8aa3'), col('#f0eef2')]
        rim_c = col('#fffaf0')
        base = vertical_gradient([(0, '#a07a52'), (1, '#6e5e72')])

    img = base.copy()
    lx = mix(np.zeros(1), np.ones(1), 0)
    for i, (p, side) in enumerate(sheets):
        c = curve(*p)
        dc = np.gradient(c, xs) / (H / W)
        sd = (NY - c[None, :]) / np.sqrt(1 + dc[None, :] ** 2)  # >0 below curve (normalized by H)
        cover = smoothstep(-0.0008, 0.0008, sd)
        # color across x with diagonal blend
        t = smoothstep(0.0, 1.0, NX * 0.9 + (NY - 0.5) * 0.25 + 0.05)
        cl = mix(palL[i + 1], palR[i + 1], t)
        # bevel: rolled edge bright then dark trough, then broad gradient
        d = np.maximum(sd, 0) * H
        bevel = 0.30 * np.exp(-d / 26) - 0.22 * np.exp(-((d - 90) / 70) ** 2) + 0.10 * np.exp(-((d - 420) / 260) ** 2)
        broad = 0.92 + 0.16 * np.sin(sd * 3.1 + i)
        shade = cl * (broad + bevel)[..., None]
        # thin specular rim line
        rim = np.exp(-((d - 3.5) / 2.2) ** 2) * 0.9
        shade = shade + rim[..., None] * rim_c * (0.55 if dark else 0.7)
        # shadow cast on lower layer (outside this sheet, above the curve)
        out = np.maximum(-sd, 0) * H
        shadow = np.exp(-out / 60) * (1 - cover) * (0.45 if dark else 0.35)
        img = img * (1 - shadow[..., None])
        img = mix(img, shade, cover)
    # soft overall light from top-left
    light = 0.9 + 0.2 * (1 - NX) * (1 - NY)
    img = img * light[..., None]
    img += glow(0.05, 0.25, 0.4)[..., None] * (col('#ffcf9a') if not dark else col('#6b4c8a')) * 0.18
    return finish(img, grain=0.008, vignette=0.12)


def glass(dark=False):
    """Soft mesh-gradient wallpaper (bay at dawn / dusk)."""
    if dark:
        blobs = [((0.15, 0.2), 0.45, '#3a1f6b'), ((0.85, 0.15), 0.4, '#0f3a6e'), ((0.7, 0.85), 0.5, '#b4462f'), ((0.2, 0.9), 0.4, '#5a1f4a'), ((0.5, 0.5), 0.3, '#1d2b5c')]
        img = vertical_gradient([(0, '#0a0d1f'), (1, '#120a1c')])
    else:
        blobs = [((0.12, 0.18), 0.45, '#9cc9ff'), ((0.88, 0.12), 0.40, '#ffc7a6'), ((0.75, 0.82), 0.5, '#f5a3c0'), ((0.18, 0.88), 0.42, '#b9b2ff'), ((0.5, 0.45), 0.3, '#fff1d6')]
        img = vertical_gradient([(0, '#e9eef8'), (1, '#f3e6ef')])
    warp = fbm(H, W, base=1, octaves=2, seed=301) - 0.5
    for (cx, cy), r, c in blobs:
        g = glow(cx + warp * 0.08, cy + warp * 0.06, r * 0.55)
        img = mix(img, np.broadcast_to(col(c), img.shape), np.clip(g * 1.1, 0, 1))
    return finish(img, grain=0.006, vignette=0.08)


if __name__ == '__main__':
    out = sys.argv[1]
    pictures = {'folds-light': (folds, False), 'folds-dark': (folds, True), 'glass-light': (glass, False), 'glass-dark': (glass, True)}
    os.makedirs(out, exist_ok=True)
    for name in sys.argv[2:] or pictures:
        draw, dark = pictures[name]
        save(draw(dark), os.path.join(out, name + '.jpg'))
        print('wrote', name)
