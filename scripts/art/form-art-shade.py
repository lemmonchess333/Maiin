#!/usr/bin/env python3
"""Give a form drawing the library's one look: the same white body, the same
two purples and the same amount of shading, whatever model drew it.

  python3 scripts/art/form-art-shade.py in.webp out.webp --id=db-curl --frame=1

Main muscles come out as MAIN and helping ones as HELP. Which is which is
read from the drawing itself (the stronger purple is main). Where a drawing
got a muscle's job wrong, docs/exercise-art/shade-roles.json says so for that
lift and frame, by the piece's number (--pieces draws them) or an outline:
M main, H helping, 0 not worked, A add a helping muscle.

The numbers and outlines there belong to the drawings as they were before
24 December 2026 (git holds them), so a redrawn lift needs its own.
Output is lossless WebP. Needs Pillow, NumPy and SciPy."""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

MAIN = np.array([92, 72, 235.0])
HELP = np.array([190, 180, 250.0])
ROLES = Path(__file__).resolve().parents[2] / "docs/exercise-art/shade-roles.json"


def blur(a, s):
    # three box blurs, any size, floats
    r = max(1, int(round(s)))
    a = a.astype(np.float64)
    for _ in range(3):
        for ax in (0, 1):
            p = np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in (0, 1)], mode="edge").cumsum(
                ax
            )
            n = 2 * r + 1
            a = (
                np.take(p, range(n, p.shape[ax]), ax) - np.take(p, range(0, p.shape[ax] - n), ax)
            ) / n
    return a


def filt(m, k, f):
    return np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(f(k))) > 127


def tidy(p, main):
    # a speck of one purple inside the other takes the colour round it
    from scipy.ndimage import label, binary_dilation, find_objects

    A = max(p.sum(), 1)
    for v, lim in ((False, 0.05), (True, 0.02)):
        lab, n = label(p & (main == v))
        for k, sl in enumerate(find_objects(lab), 1):
            y, x = [slice(max(0, s.start - 4), s.stop + 4) for s in sl]
            c = lab[y, x] == k
            if c.sum() > lim * A:
                continue
            ring = binary_dilation(c, iterations=3) & ~c
            r = ring.sum()
            o = (ring & p[y, x] & (main[y, x] != v)).sum()
            if r and o / r > 0.6:
                main[y, x][c] = not v
    return main


def parts(p, main, lum):
    # the coloured muscles as numbered pieces: an ink line or a change of purple parts them; every coloured dot belongs to one
    from scipy.ndimage import label, distance_transform_edt, binary_erosion

    s = max(3, np.sqrt(max(p.sum(), 1)) / 25)
    loc = np.where(p, blur(np.where(p, lum, 0), s) / (blur(p, s) + 1e-6), 1)
    ink = p & ((lum / np.maximum(loc, 1)) < 0.72)
    lab = np.zeros(p.shape, int)
    k = 0
    A = max(p.sum(), 1)
    for v in (True, False):
        l, n = label(binary_erosion(p & ~ink & (main == v), iterations=1))
        z = np.bincount(l.ravel())
        for q in range(1, n + 1):
            if z[q] > 0.003 * A:
                k += 1
                lab[l == q] = k
    if k:
        for v in (
            True,
            False,
        ):  # what is left goes to the nearest piece of the same purple, or of any
            ok = (lab > 0) & (main == v)
            w = p & (lab == 0) & (main == v)
            if not ok.any():
                ok = lab > 0
            iy, ix = distance_transform_edt(~ok, return_distances=False, return_indices=True)
            lab[w] = lab[iy[w], ix[w]]
    return [lab == q for q in range(1, k + 1)]


def unify(
    im, cut=None, shade=0.20, fibre=0.55, flat=True, roles=None, show=False, sat=7, soft=0, pm=None
):
    a = np.asarray(im.convert("RGB")).astype(float)
    h = np.asarray(im.convert("HSV")).astype(float)
    H, Sa, V = h[..., 0] * 360 / 255, h[..., 1] / 2.55, h[..., 2]
    p = (H > 222) & (H < 305) & (((Sa > sat) & (V > 185)) | ((Sa > 30) & (V > 95)))
    p = filt(
        filt(p, 5, ImageFilter.MaxFilter), 5, ImageFilter.MinFilter
    )  # keep the thin lines inside a muscle
    p = filt(filt(p, 3, ImageFilter.MinFilter), 3, ImageFilter.MaxFilter)
    if soft:  # a fade that crosses the threshold in tatters becomes one clean edge; specks go, pinholes close
        from scipy.ndimage import label

        L0 = a @ np.array([0.3, 0.59, 0.11])
        man = (L0 > 150) & (Sa < 30) | p
        A = p.sum()
        sz = np.sqrt(A) * soft / 40
        q = (blur(p & man, sz) / (blur(man, sz) + 1e-6) > 0.5) & (man | p)
        for v, lim in ((True, 0.02), (False, 0.02)):
            l, n = label(q == v)
            z = np.bincount(l.ravel())
            small = [k for k in range(1, n + 1) if z[k] < lim * A]
            if v:
                q &= ~np.isin(l, small)
            else:
                q |= np.isin(l, small) & man
        p = q
    size = np.sqrt(max(p.sum(), 1))
    sg = max(3, size / 40)
    sc = size / (40 if flat else 13)
    w = blur(p, sc) + 1e-6
    sm = blur(np.where(p, Sa, 0), sc) / w  # local strength of the purple
    if cut is None:
        q = sm[p]
        c = np.array([np.percentile(q, 10), np.percentile(q, 90)])
        for _ in range(20):
            l = abs(q[:, None] - c).argmin(1)
            c = np.array([q[l == k].mean() if (l == k).any() else c[k] for k in (0, 1)])
        cut = c.mean() if c[1] - c[0] > 9 else -1
    main = sm > cut
    main = filt(main, 9, ImageFilter.MedianFilter)
    main = tidy(p, main.copy())
    if pm is not None:
        p, main, gone = pm
        roles = [] if not gone.any() else [([(-9, -9), (-8, -9), (-8, -8)], "H")]
    if show:
        return p, main, parts(p, main, a @ np.array([0.3, 0.59, 0.11]))
    if roles:  # a muscle whose shade is wrong for its job: M main, H helping, 0 not worked
        add = np.zeros(p.shape, bool)
        P = parts(p, main, a @ np.array([0.3, 0.59, 0.11]))
        main = main.copy()
        p = p.copy()
        off = np.zeros(p.shape, bool)
        for q, r in roles:  # a piece by its number, "all", or a hand-drawn outline
            if q == "all":
                c = p.copy()
            elif isinstance(q, int):
                c = P[q]
            else:
                z = Image.new("L", im.size)
                ImageDraw.Draw(z).polygon(q, fill=1)
                c = p & (np.asarray(z) > 0)
            if r == "0":
                off |= c & ~main
            elif r == "A":
                z = Image.new("L", im.size)
                ImageDraw.Draw(z).polygon(q, fill=1)
                add |= (
                    (blur(np.asarray(z) > 0, size / 60) > 0.5)
                    & (a @ np.array([0.3, 0.59, 0.11]) > 60)
                    & ~main
                )
            else:
                main[c] = r == "M"
        if pm is not None:
            off |= gone
        p &= ~off
        c = off
        if c.any():
            l = a @ np.array([0.3, 0.59, 0.11])
            e = blur(c, 1.2)[..., None]
            s = max(3, size / 12)
            m = blur(np.where(c, l, 0), s) / (blur(c, s) + 1e-6)
            grey = np.where(c, np.clip(236 * (l / np.maximum(m, 1)) ** 0.8, 0, 249), l)
            a = a * (1 - e) + grey[..., None] * e
            a[c] = grey[c][:, None]
            h = np.asarray(Image.fromarray(a.clip(0, 255).astype(np.uint8)).convert("HSV")).astype(
                float
            )
            Sa, V = h[..., 1] / 2.55, h[..., 2]
    if roles and add.any():
        p |= add
        main[add] = False
    lum = a @ np.array([0.3, 0.59, 0.11])
    lm = np.zeros_like(lum)
    for part in (p & main, p & ~main):
        ww = blur(part, sg * 1.6) + 1e-6
        lm = np.where(part, blur(np.where(part, lum, 0), sg * 1.6) / ww, lm)
    d = np.where(p, (lum - lm) / np.maximum(lm, 30), 0)
    amp = np.std(d[p]) if p.any() else 1
    line = d < -2.2 * max(amp, 0.02)
    fine = np.clip(
        d * min(1.6, 0.075 / max(amp, 1e-3)) * fibre / 0.55, -0.55, 0.28
    )  # same amount of fibre in every drawing
    fine = np.where(line, np.minimum(fine, -0.32), fine)
    solid = p & ~line
    dome = blur(solid, max(3, size / 22))
    dome = np.where(p, np.clip((dome - 0.45) / 0.55, 0, 1), 0)
    sh = 1 - shade * (1 - dome)  # soft edge to each muscle
    base = np.where((main)[..., None], MAIN, HELP)
    col = base * (sh * (1 + fine))[..., None]
    hi = np.clip(fine, 0, 0.28)[..., None] * 0.55
    col = col * (1 - hi) + 255 * hi
    out = a.copy()
    al = blur(p, 1)[..., None]
    # the body: neutral grey, same white and same strength of shading
    body = (~p) & (Sa < 14) & (V > 120)
    bb = filt(filt(body, 7, ImageFilter.MaxFilter), 7, ImageFilter.MinFilter) & ~p
    b = lum[bb & (lum > 200)]
    med = np.median(b) if b.size else 238
    lo = np.percentile(b, 12) if b.size else 215
    k = np.clip((239 - 218) / max(med - lo, 4), 0.45, 1.5)
    y = np.where(lum > 150, 239 + (lum - med) * np.where(lum < med, k, 0.6), lum)
    y = np.clip(y, 0, 250)
    bright = np.clip((lum - 120) / 50, 0, 1) * blur(bb, 1)
    out = out * (1 - bright[..., None]) + np.repeat(y[..., None], 3, 2) * bright[..., None]
    out = out * (1 - al) + col * al
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def pieces_sheet(im, **options):
    p, main, found = unify(im, show=True, **options)
    out = im.convert("RGB")
    draw = ImageDraw.Draw(out)
    for k, piece in enumerate(found):
        ys, xs = np.where(piece)
        m = len(ys) // 2
        draw.text(
            (xs[m], ys[m]),
            f"{k}{'M' if main[piece].mean() > 0.5 else 'H'}",
            fill="red",
            font_size=28,
        )
    return out


def main():
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("source")
    ap.add_argument("out")
    ap.add_argument("--id", help="the exercise, to use its corrections")
    ap.add_argument("--frame", help="the drawing's number, 1 to 6")
    ap.add_argument("--pieces", action="store_true", help="number the coloured pieces instead")
    args = ap.parse_args()
    lift = json.loads(ROLES.read_text()).get(args.id or "", {})
    options = lift.get("options", {})
    im = Image.open(args.source).convert("RGB")
    if args.pieces:
        pieces_sheet(im, **options).save(args.out)
        return
    roles = [
        (q if isinstance(q, (int, str)) else [tuple(p) for p in q], r)
        for q, r in lift.get("roles", {}).get(args.frame or "", [])
    ]
    unify(im, roles=roles or None, **options).save(args.out, lossless=True, quality=100, method=6)


if __name__ == "__main__":
    main()
