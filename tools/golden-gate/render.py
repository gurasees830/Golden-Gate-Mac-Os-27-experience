"""Builds the Golden Gate wallpapers: compiles scene.c, renders each version and develops the result.

Usage: python3 render.py <frontend/public/wallpapers> [--samples 4] [--only stills|live] [day golden night]

Writes gg-<name>.jpg (2880 x 1800) with its thumbnail, and in live/ the layers the desktop uses to
let the fog drift: the lower half of the scene without fog or bridge, the fog's thickness and the
bridge's outline, and the colour of the fog. Needs gcc, numpy, Pillow and OpenCV. A full-size
picture takes about ten minutes on two cores.
"""
import argparse
import os
import subprocess
import tempfile

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SIZE = (2880, 1800)
LIVE = (1440, 900)
# exposure, bloom, saturation, contrast; `peak` is the brightest value kept in the live layers
# (frontend/src/lib/fog.ts develops those with the same numbers)
LOOK = {
    'day': dict(exposure=0.315, bloom=0.035, sat=1.08, contrast=1.08, peak=3.0),
    'golden': dict(exposure=0.60, bloom=0.06, sat=1.10, contrast=1.10, peak=3.0),
    'night': dict(exposure=2.4, bloom=0.10, sat=1.04, contrast=1.05, peak=1.6),
}


def film(x):
    """A filmic curve: soft highlights, a little weight in the shadows."""
    return np.clip((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)


def develop(hdr, name):
    look = LOOK[name]
    h, w = hdr.shape[:2]
    small = cv2.resize(hdr, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
    glow = np.zeros_like(small)
    for s, k in ((3, 0.5), (12, 0.3), (48, 0.2)):
        glow += cv2.GaussianBlur(small, (0, 0), s * w / 2880) * k
    glow = cv2.resize(glow, (w, h), interpolation=cv2.INTER_LINEAR)
    img = (hdr * (1 - look['bloom']) + glow * look['bloom']) * look['exposure']
    # keep bright reds from turning to flat, clipped colour: blend towards their brightness near the top
    img += np.maximum(img.max(axis=2, keepdims=True) - 1.2, 0) * 0.10
    img = film(img)
    luma = (img @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    img = np.clip(luma + (img - luma) * look['sat'], 0, 1) ** (1 / 2.2)
    img = (img - 0.5) * look['contrast'] + 0.5
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    img *= (1 - 0.26 * (((x / w - 0.5) * 1.15) ** 2 + ((y / h - 0.5) * 1.25) ** 2))[..., None]
    grain = np.random.default_rng(27).normal(0, 0.0045, (h, w, 1)).astype(np.float32)
    return (np.clip(img + grain, 0, 1) * 255 + 0.5).astype(np.uint8)


def save_still(hdr, name, out):
    im = Image.fromarray(develop(hdr, name))
    im.save(os.path.join(out, f'gg-{name}.jpg'), quality=85, subsampling=0, progressive=True)
    im.resize((480, 300), Image.LANCZOS).save(os.path.join(out, f'gg-{name}-thumb.jpg'), quality=84)


def save_live(layers, name, out):
    peak = LOOK[name]['peak']
    half = layers[layers.shape[0] // 2:]  # nothing moves in the sky
    store = lambda x: (np.clip(x / peak, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)
    solid, added, fog, bridge, ropes = half[..., :3], half[..., 3:6], 1 - half[..., 6], half[..., 7], half[..., 8]
    # the colour of the fog, spread a little past its edges so that drifting never uncovers a gap
    small = lambda x: cv2.resize(x, (LIVE[0] // 2, LIVE[1] // 4), interpolation=cv2.INTER_AREA)
    c, a = small(added), small(fog)
    tint = np.zeros_like(c)
    for s in (60, 20, 6, 0):
        cs, as_ = (cv2.GaussianBlur(c, (0, 0), s), cv2.GaussianBlur(a, (0, 0), s)) if s else (c, a)
        k = np.clip(as_ / 0.08, 0, 1)[..., None]
        tint = tint * (1 - k) + cs / np.maximum(as_, 1e-3)[..., None] * k
    # a pixel wider than the bridge, so its edges stay whole; ropes only as wide as they are
    bridge = np.maximum(cv2.GaussianBlur(cv2.dilate(bridge, np.ones((3, 3))), (0, 0), 0.7), ropes)
    mask = (np.clip(np.vstack([fog, bridge]), 0, 1) * 255 + 0.5).astype(np.uint8)
    live = os.path.join(out, 'live')
    os.makedirs(live, exist_ok=True)
    Image.fromarray(store(solid)).save(os.path.join(live, f'gg-{name}-solid.webp'), quality=80, method=6)
    Image.fromarray(mask).convert('RGB').save(os.path.join(live, f'gg-{name}-mask.webp'), quality=82, method=6)
    Image.fromarray(store(tint)).save(os.path.join(live, f'gg-{name}-tint.webp'), quality=84, method=6)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('out')
    p.add_argument('names', nargs='*', default=[])
    p.add_argument('--samples', type=int, default=4)
    p.add_argument('--only', choices=['stills', 'live'])
    a = p.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        exe, raw = os.path.join(tmp, 'scene'), os.path.join(tmp, 'out.raw')
        subprocess.run(['gcc', '-O3', '-march=native', '-ffast-math', '-fopenmp', os.path.join(HERE, 'scene.c'), '-o', exe, '-lm'], check=True)
        for name in a.names or list(LOOK):
            for kind, (w, h), extra, c, save in (('stills', SIZE, [], 3, save_still), ('live', LIVE, ['layers'], 9, save_live)):
                if a.only in (None, kind):
                    subprocess.run([exe, name, str(w), str(h), str(a.samples), raw, *extra], check=True, stderr=subprocess.DEVNULL)
                    save(np.fromfile(raw, np.float32).reshape(h, w, c), name, a.out)
            print(name, 'done', flush=True)


if __name__ == '__main__':
    main()
