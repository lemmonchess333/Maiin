"""Draws the website's cover words (`src/website/art/cover/*.svg`, and their
sizes in `src/website/art/coverWords.ts`).

    python3 scripts/fonts/cover-words.py

Needs fonttools and brotli. A day's or a sport's name stands across the
whole column in Archivo's heavy italic. Set as text it would need the wide
font (101 KB), would jump when the font arrived, and "Friday" would end
where "Wednesday" is half way. So each word is an outline, and the font's
own width axis is solved per word until every word's ink is the same
measure: "Wednesday" sits near the narrow end and "Friday" near the wide
one, at one height. A word still short at the widest setting ("Food")
keeps that height and says what share of the column it takes.

Each word is a file of its own, which `CoverWord` uses as a mask, so the
page's HTML and script carry none of the 3 KB a word's outline takes.

Archivo is SIL OFL 1.1; the licence ships as public/legal/fonts/
Archivo-OFL.txt.
"""

from pathlib import Path

from fontTools.misc.transform import Transform
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
FONT = (
    ROOT
    / "node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-italic.woff2"
)
ART = ROOT / "src/website/art"
OUT = ART / "coverWords.ts"

WORDS = [
    "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
    "Sunday", "Lifting", "Running", "Food", "Social", "Pro",
]  # fmt: skip

# The measure, in ems: what "Wednesday" fills near the narrow end and
# "Friday" near the wide one.
MEASURE = 4.25
TRACKING = -0.022
UNITS = 1000

_cuts: dict[float, TTFont] = {}


def cut(width: float) -> TTFont:
    width = round(width, 2)
    if width not in _cuts:
        _cuts[width] = instancer.instantiateVariableFont(
            TTFont(FONT), {"wght": 900, "wdth": width}
        )
    return _cuts[width]


def draw(word: str, width: float, scale: float = 1.0, dx: float = 0, dy: float = 0):
    """The word's ink box in units, and its path when it is placed."""
    font = cut(width)
    glyphs, names = font.getGlyphSet(), font.getBestCmap()
    k = UNITS / font["head"].unitsPerEm
    bounds, path = BoundsPen(glyphs), SVGPathPen(glyphs, lambda v: str(round(v)))
    x = 0.0
    for letter in word:
        glyph = glyphs[names[ord(letter)]]
        at = Transform(k, 0, 0, k, x, 0)
        glyph.draw(TransformPen(bounds, at))
        place = Transform(scale, 0, 0, -scale, dx, dy).transform(at)
        glyph.draw(TransformPen(path, place))
        x += glyph.width * k + TRACKING * UNITS
    return bounds.bounds, path.getCommands()


def ink(word: str, width: float) -> float:
    box, _ = draw(word, width)
    return box[2] - box[0]


def solve(word: str) -> float:
    target = MEASURE * UNITS
    low, high = 62.0, 125.0
    if ink(word, high) <= target:
        return high
    if ink(word, low) >= target:
        return low
    for _ in range(9):
        mid = (low + high) / 2
        if ink(word, mid) < target:
            low = mid
        else:
            high = mid
    return round((low + high) / 2, 2)


def main() -> None:
    rows = []
    for word in WORDS:
        width = solve(word)
        box, _ = draw(word, width)
        full = MEASURE * UNITS
        w = box[2] - box[0]
        # A word at the axis's end is drawn a hair larger or smaller so
        # its ink is the measure exactly; one far short keeps its size.
        scale = full / w if abs(full / w - 1) < 0.1 else 1.0
        w *= scale
        _, path = draw(word, width, scale, -box[0] * scale, box[3] * scale)
        h, base = (box[3] - box[1]) * scale, box[3] * scale
        rows.append((word, round(w), round(h), round(base), w / full, path))
        print(f"{word:10} wdth {width:6} ink {w:6.0f} h {h:4.0f} share {w / full:.2f}")
    (ART / "cover").mkdir(parents=True, exist_ok=True)
    for word, w, h, _, _, path in rows:
        (ART / "cover" / f"{word.lower()}.svg").write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">'
            f'<path d="{path}"/></svg>\n'
        )
    lines = [
        "/* Drawn by scripts/fonts/cover-words.py from Archivo (SIL OFL 1.1):",
        "   run it again rather than edit a figure or a file. Each word's ink is",
        "   one measure wide, or `share` of it where the widest cut falls short. */",
        *[
            f'import {word.lower()} from "./cover/{word.lower()}.svg?no-inline";'
            for word, *_ in rows
        ],
        "",
        "export interface CoverWordArt {",
        "  /** The outline, used as a mask. */",
        "  src: string;",
        "  /** The ink's box, and how far down it the letters stand. */",
        "  width: number;",
        "  height: number;",
        "  baseline: number;",
        "  /** The part of the column the word fills. */",
        "  share: number;",
        "}",
        "",
        "export const COVER_WORDS = {",
    ]
    for word, w, h, base, share, _ in rows:
        lines += [
            f"  {word}: {{",
            f"    src: {word.lower()},",
            f"    width: {w},",
            f"    height: {h},",
            f"    baseline: {base},",
            f"    share: {round(min(share, 1), 3):g},",
            "  },",
        ]
    lines += [
        "} as const satisfies Record<string, CoverWordArt>;",
        "",
        "export type CoverWordName = keyof typeof COVER_WORDS;",
        "",
    ]
    OUT.write_text("\n".join(lines))


if __name__ == "__main__":
    main()
