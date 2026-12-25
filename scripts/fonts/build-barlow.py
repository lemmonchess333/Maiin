"""Build the app's Barlow (src/assets/fonts/barlow-*.woff2).

Words looked weak and figures ran together, and the cause was in the files:
Barlow Regular's stems are 71 units, thin at 13 to 15 px on a phone; its word
space is about a quarter narrower than most text faces'; and its multiplication
sign is so small that "80 kg x 8" read as one word. This draws the same design
with those three put right (DESIGN_GUIDE section 3), and still calls the
weights 400, 500, 600 and 700:

  - Regular's stems go from 71 to 83.5 units, half way to Medium. Glyphs whose
    points match in Regular and Medium are interpolated between the two; the
    rest come from the project's own variable font. Kerning and accent
    positions move with them.
  - 943 units to the em, which is the 106% `size-adjust` used to do.
  - The word space is 236 units (was 200).
  - The multiplication sign is drawn at 128% on a 122% advance.
  - Capitals sit in the middle of the line: ascent 952, descent -248.
  - No hinting. iPhones ignore it, and it was a third of each file.

All three subsets are built alike, or an accented name would mix two Regulars.

Barlow is under the SIL Open Font Licence 1.1 with no reserved font name, so a
changed version may keep the name. The licence ships in
public/legal/fonts/Barlow-OFL.txt.

Run it (Python with fonttools 4.60 and brotli) from the repository root:

  python3 scripts/fonts/build-barlow.py <path to BarlowGX.ttf>

BarlowGX.ttf is fonts/gx/BarlowGX.ttf in github.com/jpt/barlow. The other
input is @fontsource/barlow in node_modules.
"""

import hashlib
import sys
from pathlib import Path

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "node_modules/@fontsource/barlow/files"
OUT = ROOT / "src/assets/fonts"
GX_SHA256 = "921c6199a2b4bae2432b1fc74cd9a82aa379e55ca6ac2689f999cfccc413536c"

SUBSETS = ("latin", "latin-ext", "vietnamese")
WEIGHTS = (400, 500, 600, 700)

REGULAR_STEM, MEDIUM_STEM, BOOK_STEM = 71, 96, 83.5
K = (BOOK_STEM - REGULAR_STEM) / (MEDIUM_STEM - REGULAR_STEM)

UNITS_PER_EM = 943
WORD_SPACE = 236
TIMES_SCALE, TIMES_ADVANCE, TIMES_LIFT = 1.28, 1.22, 8
ASCENT, DESCENT = 952, -248


# Drawn differently in the two weights and absent from the variable font, so
# they stay as Regular draws them: a dotless j, the double prime, the okina,
# the loose hook and horn accents, the breve with a tilde, the schwa, the ezh
# and the barred g.
AS_REGULAR = {
    "uni0237",
    "second",
    "uni02BB",
    "hookabovecomb",
    "uni031B",
    "uni03060303",
    "uni0259",
    "uni018F",
    "uni0292",
    "uni01E5",
}


def between(a, b):
    return round(a + (b - a) * K)


def outline(font, name):
    """What must match for two drawings of a glyph to be interpolated."""
    glyph = font["glyf"][name]
    if glyph.isComposite():
        return tuple(c.glyphName for c in glyph.components)
    if glyph.numberOfContours <= 0:
        return ()
    return (tuple(glyph.endPtsOfContours), bytes(f & 1 for f in glyph.flags))


def follow(points, before, after):
    """Points moved as the nearest point of a second drawing moved."""
    moved = []
    for x, y in points:
        i = min(range(len(before)), key=lambda n: (before[n][0] - x) ** 2 + (before[n][1] - y) ** 2)
        moved.append((x + after[i][0] - before[i][0], y + after[i][1] - before[i][1]))
    return GlyphCoordinates(moved)


def move_layout(a, b, path="GPOS"):
    """Kerning and accent anchors, moved between two like-shaped tables."""
    if type(a) is not type(b):
        raise ValueError(f"{path}: the two weights' tables differ")
    if isinstance(a, list):
        if len(a) != len(b):
            raise ValueError(f"{path}: {len(a)} and {len(b)} entries")
        for i, (x, y) in enumerate(zip(a, b)):
            move_layout(x, y, f"{path}[{i}]")
    elif isinstance(a, dict):
        if a.keys() != b.keys():
            raise ValueError(f"{path}: the two weights' keys differ")
        for key in a:
            if not isinstance(a[key], int):
                move_layout(a[key], b[key], f"{path}[{key}]")
    elif hasattr(a, "__dict__"):
        for table in (a, b):  # fontTools reads a sub-table when it is asked for
            if hasattr(table, "ensureDecompiled"):
                table.ensureDecompiled()
        for field, value in vars(a).items():
            other = getattr(b, field, None)
            if field in ("XAdvance", "YAdvance", "XPlacement", "YPlacement", "XCoordinate", "YCoordinate"):
                setattr(a, field, between(value, other or 0))
            elif isinstance(value, (list, dict)) or hasattr(value, "__dict__"):
                move_layout(value, other, f"{path}.{field}")


def book(regular, medium, gx_book):
    """Regular's font with its stems half way to Medium's."""
    drawn = gx_book.getGlyphSet()
    gx_names = set(gx_book.getGlyphOrder())
    gx_cmap = gx_book.getBestCmap()
    codes = {name: code for code, name in regular.getBestCmap().items()}
    glyf, other = regular["glyf"], medium["glyf"]
    kept = []
    plain_o = list(glyf["o"].coordinates) if "o" in glyf.glyphs else []
    for name in regular.getGlyphOrder():
        glyph, advance = glyf[name], regular["hmtx"][name][0]
        shared = name in other.glyphs  # Medium has no loose horn accent
        if shared:
            advance = between(advance, medium["hmtx"][name][0])
        if shared and outline(regular, name) == outline(medium, name):
            if glyph.isComposite():
                for c, d in zip(glyph.components, other[name].components):
                    c.x, c.y = between(c.x, d.x), between(c.y, d.y)
            elif glyph.numberOfContours > 0:
                glyph.coordinates = GlyphCoordinates(
                    [
                        (between(x, u), between(y, v))
                        for (x, y), (u, v) in zip(glyph.coordinates, other[name].coordinates)
                    ]
                )
        elif name == "ohorn":
            # The two weights draw it with different points: it is the o,
            # whose points do match, with a horn on it.
            heavier = other["o"].coordinates
            book_o = [(between(x, u), between(y, v)) for (x, y), (u, v) in zip(plain_o, heavier)]
            glyph.coordinates = follow(glyph.coordinates, plain_o, book_o)
        elif not glyph.isComposite():  # a composite takes its parts' new weight
            # A tabular figure ("one.tf") is the plain one fitted to its box.
            tabular = name.endswith(".tf")
            plain = name[:-3] if tabular else name
            source = gx_cmap.get(codes.get(name)) or (plain if plain in gx_names else None)
            if source is None:
                kept.append(name)
                continue
            recording = DecomposingRecordingPen(drawn)
            drawn[source].draw(recording)
            pen = TTGlyphPen(None)
            recording.replay(pen)
            new = pen.glyph()
            if tabular:
                new.recalcBounds(None)
                width, wanted = new.xMax - new.xMin, glyph.xMax - glyph.xMin + 5
                scale = min(1, wanted / width)
                old_mid, new_mid = (glyph.xMin + glyph.xMax) / 2, (new.xMin + new.xMax) / 2
                new.coordinates = GlyphCoordinates(
                    [((x - new_mid) * scale + old_mid, y) for x, y in new.coordinates]
                )
                new.coordinates.toInt()
            glyf[name] = new
        glyf[name].recalcBounds(glyf)
        regular["hmtx"][name] = (advance, getattr(glyf[name], "xMin", 0) or 0)
    if "GPOS" in regular:
        move_layout(regular["GPOS"].table, medium["GPOS"].table)
    if not AS_REGULAR.issuperset(kept):
        raise ValueError(f"no heavier drawing for {set(kept) - AS_REGULAR}")


def finish(font, times_from):
    """The changes every weight takes."""
    for table in ("fpgm", "prep", "cvt ", "gasp", "DSIG"):
        if table in font:
            del font[table]
    for name in font.getGlyphOrder():
        glyph = font["glyf"][name]
        if hasattr(glyph, "program"):
            glyph.program.fromBytecode(b"")
    font["head"].unitsPerEm = UNITS_PER_EM
    font["head"].fontRevision = 1.5
    cmap = font.getBestCmap()
    for code in (0x20, 0xA0):
        if code in cmap:
            font["hmtx"][cmap[code]] = (WORD_SPACE, 0)
    if 0xD7 in cmap:
        name = cmap[0xD7]
        # Regular's own sign: at Book's weight the larger drawing read as bold.
        original = times_from.getBestCmap()[0xD7]
        glyph = times_from["glyf"][original]
        if hasattr(glyph, "program"):
            glyph.program.fromBytecode(b"")
        advance = times_from["hmtx"][original][0]
        xs, ys = zip(*glyph.coordinates)
        mid_x, mid_y = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        wide = round(advance * TIMES_ADVANCE)
        glyph.coordinates = GlyphCoordinates(
            [
                (
                    round((x - mid_x) * TIMES_SCALE + wide / 2),
                    round((y - mid_y) * TIMES_SCALE + mid_y + TIMES_LIFT),
                )
                for x, y in glyph.coordinates
            ]
        )
        font["glyf"][name] = glyph
        glyph.recalcBounds(font["glyf"])
        font["hmtx"][name] = (wide, glyph.xMin)
    hhea, os2 = font["hhea"], font["OS/2"]
    hhea.ascent, hhea.descent, hhea.lineGap = ASCENT, DESCENT, 0
    os2.sTypoAscender, os2.sTypoDescender, os2.sTypoLineGap = ASCENT, DESCENT, 0
    os2.usWinAscent = max(os2.usWinAscent, ASCENT)
    os2.usWinDescent = max(os2.usWinDescent, -DESCENT)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    gx_path = Path(sys.argv[1])
    if hashlib.sha256(gx_path.read_bytes()).hexdigest() != GX_SHA256:
        sys.exit("BarlowGX.ttf is not the file these were drawn from; look at the result before you change the hash.")
    gx_book = instantiateVariableFont(TTFont(gx_path), {"wght": BOOK_STEM, "wdth": 500})
    total = 0
    for subset in SUBSETS:
        for weight in WEIGHTS:
            path = SOURCE / f"barlow-{subset}-{weight}-normal.woff2"
            # The save time would change every file on every build.
            font = TTFont(path, recalcTimestamp=False)
            if weight == 400:
                book(font, TTFont(SOURCE / f"barlow-{subset}-500-normal.woff2"), gx_book)
            finish(font, TTFont(path))
            font.flavor = "woff2"
            out = OUT / f"barlow-{subset}-{weight}-normal.woff2"
            font.save(out)
            total += out.stat().st_size
            print(out.name, path.stat().st_size, "->", out.stat().st_size)
    print("total", total)


if __name__ == "__main__":
    main()
