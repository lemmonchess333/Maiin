/**
 * One picture of a run's iPhone Simulator screenshots, each under its
 * name, for `.github/workflows/ios-screens.yml` (and for reading a
 * downloaded artifact locally). The screenshots go in at their file
 * names' order, which the Maestro flows number.
 *
 *   npx tsx scripts/ios/contact-sheet.ts <dir of PNGs> <out.png>
 */
import { readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export interface SheetLayout {
  width: number;
  height: number;
  /** Where each frame and its label go, in order. */
  cells: { left: number; top: number; labelTop: number }[];
}

/** Columns of frames `cellWidth` wide and `cellHeight` tall, each with a
 *  label band above it and `gap` around everything. */
export function sheetLayout(
  count: number,
  opts: {
    columns: number;
    cellWidth: number;
    cellHeight: number;
    label: number;
    gap: number;
  }
): SheetLayout {
  const { columns, cellWidth, cellHeight, label, gap } = opts;
  const cols = Math.max(1, Math.min(columns, count));
  const rows = Math.ceil(count / cols);
  const pitchX = cellWidth + gap;
  const pitchY = label + cellHeight + gap;
  const cells = Array.from({ length: count }, (_, i) => {
    const left = gap + (i % cols) * pitchX;
    const labelTop = gap + Math.floor(i / cols) * pitchY;
    return { left, top: labelTop + label, labelTop };
  });
  return {
    width: gap + cols * pitchX,
    height: gap + Math.max(rows, 1) * pitchY,
    cells,
  };
}

const escapeXml = (s: string) =>
  s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The PNGs in `dir`, by name. */
export function framesIn(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(".png"))
    .sort()
    .map((f) => join(dir, f));
}

export async function makeContactSheet(
  files: string[],
  out: string,
  cellWidth = 300
): Promise<void> {
  if (files.length === 0) throw new Error("no screenshots to put on a sheet");
  const frames = await Promise.all(
    files.map(async (file) => {
      const resized = sharp(file).resize({ width: cellWidth });
      const { data, info } = await resized
        .png()
        .toBuffer({ resolveWithObject: true });
      return { name: basename(file, ".png"), data, height: info.height };
    })
  );
  const cellHeight = Math.max(...frames.map((f) => f.height));
  const label = 34;
  const layout = sheetLayout(frames.length, {
    columns: 4,
    cellWidth,
    cellHeight,
    label,
    gap: 16,
  });
  const labels = frames.map((f, i) => {
    const { left, labelTop } = layout.cells[i];
    return `<text x="${left}" y="${labelTop + label - 10}" font-family="Helvetica, Arial, sans-serif" font-size="18" fill="#f2f2f5">${escapeXml(f.name)}</text>`;
  });
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}">${labels.join("")}</svg>`
  );
  await sharp({
    create: {
      width: layout.width,
      height: layout.height,
      channels: 3,
      background: "#1b1b20",
    },
  })
    .composite([
      ...frames.map((f, i) => ({
        input: f.data,
        left: layout.cells[i].left,
        top: layout.cells[i].top,
      })),
      { input: svg, left: 0, top: 0 },
    ])
    .png()
    .toFile(out);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out) {
    console.error("usage: tsx scripts/ios/contact-sheet.ts <dir> <out.png>");
    process.exit(2);
  }
  const files = framesIn(dir);
  await makeContactSheet(files, out);
  console.log(`Put ${files.length} screenshots on ${out}`);
}
