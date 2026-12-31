import { MARK_BAR, MARK_STEM } from "@/lib/brandMark";
import type { MedalTier } from "./medals";

/**
 * The Mileage illustration, adapted from Tropos 44, source/mint.js.
 * Drawing coordinates are on a 400 x 500 artboard. The 400-square face
 * starts at y=100 so it can turn while the straps stay pinned. These are
 * fixed material colours, like the pixels in a photo, in both app themes.
 */
interface Artwork {
  tier: MedalTier;
  width: number;
  figure: string;
  unit: string;
  /** Omit the inscription for the compact and profile drawings. */
  edition?: string;
  displayFont: string;
}

type Paint = string | CanvasGradient;
type Stops = Array<string | [number, string]>;
const metalIndex = { bronze: 0, silver: 1, gold: 2 } as const;

// Keep repeated thumbnails cheap without retaining an entire trophy case.
// The cap includes the large share and 3D textures (~12 MiB of RGBA).
const cache = new Map<string, HTMLCanvasElement>();
const maxPixels = 3_000_000;
let cachePixels = 0;

export function mintMileage(options: Artwork, layer: "face" | "ribbon") {
  const { tier, width, figure, unit, edition, displayFont } = options;
  const key = JSON.stringify(
    layer === "ribbon"
      ? [tier, width]
      : [tier, width, figure, unit, edition, displayFont]
  );
  const cached = cache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = layer === "ribbon" ? Math.round(width * 0.36) : width;
  paint(canvas, options, layer === "ribbon");
  const pixels = canvas.width * canvas.height;
  for (const [id, previous] of cache) {
    if (cachePixels + pixels <= maxPixels) break;
    cache.delete(id);
    cachePixels -= previous.width * previous.height;
  }
  if (pixels <= maxPixels) {
    cache.set(key, canvas);
    cachePixels += pixels;
  }
  return canvas;
}

function paint(
  canvas: HTMLCanvasElement,
  { tier: metal, width, figure, unit, edition, displayFont }: Artwork,
  ribbon: boolean
) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable");
  const c = context;
  const scale = width / 400;
  const tier = metalIndex[metal];
  const compact = !edition;
  c.scale(scale, scale);
  if (!ribbon) c.translate(0, -100);
  const tau = 2 * Math.PI,
    cos = Math.cos,
    sin = Math.sin;
  let rand = 1159;
  const random = () =>
    (rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0) / 4294967296;
  const [ab, black, deep, lo, mid, hi, max, glint] = [
    [
      "#190b09",
      "#34150e",
      "#622e1b",
      "#a15735",
      "#ce7950",
      "#f4ad78",
      "#ffdab0",
      "#fff4da",
    ],
    [
      "#0e121d",
      "#1f2737",
      "#3b465b",
      "#667592",
      "#939fb2",
      "#c6d0df",
      "#e7f0ff",
      "#ffffff",
    ],
    [
      "#241006",
      "#432408",
      "#754013",
      "#ae6916",
      "#d79623",
      "#ffcb51",
      "#ffeb9a",
      "#fffce2",
    ],
  ][tier];
  const stops = (g: CanvasGradient, a: Stops) => {
    a.forEach((e, i) =>
      Array.isArray(e)
        ? g.addColorStop(e[0], e[1])
        : g.addColorStop(i / (a.length - 1), e)
    );
    return g;
  };
  const lg = (x: number, y: number, a: number, b: number, col: Stops) =>
    stops(c.createLinearGradient(x, y, a, b), col);
  const rg = (x: number, y: number, r: number, col: Stops) =>
    stops(c.createRadialGradient(x, y, 0, x, y, r), col);
  const cg = (a: number, col: Stops) =>
    stops(c.createConicGradient(a, 0, 0), col);
  const vert = (y: number, h: number, ...co: Stops) => lg(0, y, 0, y + h, co);
  const rect = (
    x: number,
    y: number,
    w: number,
    h: number,
    color: Paint,
    r = 0
  ) => {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  };
  const disc = (r: number, color: Paint, x = 0, y = 0) => {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.fill();
  };
  const ring = (r: number, w: number, color: Paint, x = 0, y = 0) => {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.stroke();
  };
  const path = (s: string, color: Paint) => {
    c.fillStyle = color;
    c.fill(new Path2D(s), "evenodd");
  };
  const line = (s: string, w: number, color: Paint) => {
    c.lineWidth = w;
    c.strokeStyle = color;
    c.stroke(new Path2D(s));
  };
  const shade = (blur = 0, off = 0, color = "#000000a6") => {
    c.shadowColor = color;
    c.shadowOffsetY = off * scale;
    c.shadowBlur = blur * scale;
  };
  const wipe = () => shade(0, 0, "transparent");
  const goldStrap = lg(117, 0, 283, 0, [lo, hi, glint, mid, deep, max, hi]);
  function strap(back: boolean) {
    c.save();
    c.beginPath();
    c.roundRect(35, 4, 330, 169, 3);
    c.clip();
    const dir = back ? -1 : 1;
    c.transform(dir, 0, dir * 0.46, 1, back ? 265 : 135, 0);
    rect(-46, -8, 92, 137, back ? "#581c2b" : "#a52240");
    const cloth = lg(
      -45,
      0,
      45,
      0,
      back
        ? ["#ad4756", "#ae314d", "#731932", "#9c253b", "#7c162b"]
        : ["#f77582", "#ff6277", "#d9365b", "#ed4767", "#bc2448"]
    );
    rect(-44, -6, 88, 138, cloth);
    for (const k of [-39, 39]) {
      rect(k - 1.3, -5, 2.6, 138, back ? "#f8919466" : "#ffadb5aa");
      rect(k + 1.5, -5, 1, 138, "#4f0d1d66");
    }
    const stripe = [
      ["#8d142d", "#ffb2a0", "#f68b77"],
      ["#bb243e", "#f6e9e7", "#ffd8e3"],
      ["#9b2830", "#ffe6aa", "#ffd780"],
    ][tier];
    const n = 1 + tier,
      stride = 12;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * stride;
      rect(x - 3.8, -5, 7.6, 139, stripe[0]);
      rect(
        x - 3.5,
        -5,
        6.8,
        139,
        lg(x - 4, 0, x + 4, 0, [stripe[1], stripe[2], stripe[1]])
      );
    }
    // Twill with alternating weft, selvedge and end fold
    for (let y = 4; y < 128; y += 1.8) {
      line("M-45 " + y + "h90", 0.52, "#37031359");
      line("M-45 " + (y + 0.76) + "h90", 0.38, "#ffffff4b");
    }
    for (let x = -44; x < 45; x += 1.4) {
      line("M" + x + " 3v130", 0.42, x % 3 > 0 ? "#ffffff29" : "#25031444");
    }
    for (const x of [-42.6, 42.6])
      for (let y = 6; y < 123; y += 4.5)
        rect(x - 0.6, y, 1.2, 2.3, "#ffc6c667", 0.45);
    rect(
      -46,
      4,
      92,
      125,
      lg(-22, 4, 20, 116, [
        [0, "#fff9f300"],
        [0.26, "#fff9ed19"],
        [0.62, "#52001206"],
        [0.8, "#52001218"],
        [1, "#3c001492"],
      ])
    );
    if (back)
      rect(
        -46,
        4,
        92,
        125,
        lg(-14, 20, 22, 86, ["#2e081214", "#3605106a", "#1a030ae8"])
      );
    rect(-46, 4, 92, 1, "#ffffff66");
    c.restore();
  }
  if (ribbon) {
    strap(true);
    strap(false);
    // Flat folded end around the clasp
    path(
      "M145 105L167 81H236L254 105L244 126H153Z",
      vert(83, 46, "#bb3450", "#ee5060", "#881536", "#38091a")
    );
    for (let i = 0; i < 10; i++)
      line("M158 " + (104 + 2 * i) + "h84", 0.75, "#ffffff38");
    shade(4, 3);
    rect(146, 96, 108, 40, black, 10);
    wipe();
    rect(147, 94, 106, 38, goldStrap, 9);
    rect(150, 96.5, 100, 32, vert(96, 32, glint, mid, lo, hi), 7);
    rect(
      152,
      98,
      96,
      29,
      lg(151, 98, 247, 118, [deep, hi, max, lo, deep, hi]),
      5
    );
    rect(156, 102, 88, 22, "#360d18", 4);
    rect(
      157,
      104,
      86,
      18,
      lg(157, 103, 242, 117, ["#85152c", "#ee5064", "#b41839", "#580c20"]),
      3
    );
    for (let k = 0; k <= tier; k++) {
      const x = 200 + 12 * (k - tier / 2);
      rect(
        x - 3,
        104,
        6,
        15,
        tier === 2 ? "#ffcc80" : tier === 1 ? "#ffdbdd" : "#ff9789"
      );
    }
    return;
  }
  c.save();
  c.translate(200, 299);
  const chrome = (angle: number) =>
    cg(angle, [
      [0, hi],
      [0.035, max],
      [0.058, glint],
      [0.116, hi],
      [0.16, lo],
      [0.216, deep],
      [0.242, lo],
      [0.29, max],
      [0.319, glint],
      [0.34, hi],
      [0.397, mid],
      [0.432, lo],
      [0.45, deep],
      [0.51, mid],
      [0.562, glint],
      [0.59, max],
      [0.664, lo],
      [0.7, black],
      [0.73, lo],
      [0.805, mid],
      [0.87, max],
      [0.897, glint],
      [0.92, hi],
      [0.963, lo],
      [1, hi],
    ]);
  const rim = chrome(3.59),
    counter = chrome(1.43);
  // Layered side wall, reed cuts, rim chamfer and recessed chapter ring
  disc(188, black, 0, 6);
  disc(
    188,
    lg(-185, 0, 185, 0, [
      black,
      lo,
      deep,
      mid,
      lo,
      deep,
      black,
      mid,
      hi,
      deep,
      black,
    ]),
    0,
    4.8
  );
  for (let x = -182; x <= 182; x += 2.9) {
    const y = Math.sqrt(188 * 188 - x * x);
    rect(x, y - 3, 1, 8.4, "#0000005e");
  }
  disc(189, lg(-111, -165, 60, 200, [max, lo, glint, mid, lo, black]));
  disc(187.6, rim);
  ring(185.8, 1.1, "#fff9eab0");
  disc(182, counter);
  disc(179.4, lg(-115, -170, 90, 155, [glint, hi, mid, deep, max, lo]));
  disc(177.6, lg(-72, -165, 86, 155, [deep, lo, black, ab, deep]));
  ring(176, 1.2, hi);
  disc(
    174.2,
    lg(-111, -130, 66, 165, ["#0b0d10", "#2b2730", "#09090c", "#1b191c"])
  );
  const sector = (
    a: number,
    r1: number,
    r2: number,
    w1: number,
    w2: number,
    col: Paint
  ) => {
    const pt = (r: number, k: number) => r * cos(a + k) + " " + r * sin(a + k);
    path(
      "M" +
        pt(r1, -w1) +
        "L" +
        pt(r1, w1) +
        "L" +
        pt(r2, w2) +
        "L" +
        pt(r2, -w2) +
        "Z",
      col
    );
  };
  const division = compact ? 60 : 112;
  for (let j = 0; j < division; j++) {
    const a = (tau * j) / division,
      delta = Math.acos(cos(a - Math.PI * 0.5));
    if (!compact && delta < 0.65) continue;
    const major = j % (compact ? 5 : 7) === 0;
    const w = (major ? 1.65 : 1.12) / division;
    sector(a, major ? 152 : 158, 172, w, w, major ? rim : counter);
    sector(
      a + w * 0.7,
      major ? 152 : 158,
      172,
      w * 0.29,
      w * 0.29,
      "#ffffff6b"
    );
  }
  if (edition) {
    // The month follows the curve, without a strip over the face.
    c.save();
    c.font = "700 19px Barlow";
    c.fillStyle = max;
    c.textAlign = "center";
    const lab = edition.toUpperCase(),
      spread = Math.min(0.138, 1.12 / lab.length);
    for (let j = 0; j < lab.length; j++) {
      c.save();
      c.rotate(-(j - (lab.length - 1) / 2) * spread);
      c.fillText(lab[j], 0, 169);
      c.restore();
    }
    for (const i of [-1, 1])
      disc(2.4, max, Math.sin(0.608 * i) * 162, Math.cos(0.608) * 162);
    c.restore();
  }
  disc(151.8, rim);
  disc(148.4, counter);
  disc(145.7, vert(-148, 296, ab, lo, max, hi));
  disc(143, ab);
  disc(
    141,
    rg(-66, -110, 276, ["#35363b", "#242329", "#0c0d11", "#17171b", "#090a0e"])
  );
  c.save();
  c.beginPath();
  c.arc(0, 0, 141, 0, tau);
  c.clip();
  c.globalAlpha = 0.21;
  disc(
    142,
    cg(-1.42, [
      black,
      max,
      mid,
      lo,
      black,
      lo,
      hi,
      glint,
      lo,
      black,
      deep,
      black,
    ])
  );
  c.globalAlpha = 1;
  // Fine circular machining marks on the enamel and the inner ring.
  for (let j = 15; j < 141; j += 1.4)
    ring(j, 0.34, random() > 0.5 ? "#ffffff0c" : "#00000031");
  // Recessed lanes join the finish mark
  c.lineCap = "round";
  for (const s of [1, -1]) {
    c.save();
    c.scale(s, 1);
    for (let j = 0; j < 3; j++) {
      const start = 41 + 6 * j,
        y = -89 + j * 10,
        end = -26 + 14 * j;
      const d = `M${start} ${y} Q104 ${y} 151 ${end}`;
      line(d, 4.6, "#09070888");
      line(d, 2.45, lg(35, y, 137, end, [hi, mid, lo, deep]));
    }
    for (let j = 0; j < 3; j++) {
      const y = 70 + 9 * j,
        d = `M47 ${y} Q113 ${y} 151 ${y - 68}`;
      line(d, 4.2, "#09070899");
      line(d, 2.5, lg(36, y, 136, y - 58, [lo, max, mid, deep]));
    }
    c.restore();
  }
  c.restore();
  // Raised metal pin, with the T cut through the centre
  c.save();
  c.translate(0, -88);
  const pin = "M0 42C-8 32 -33 5 -33 -9A33 33 0 1 1 33 -9C33 5 8 32 0 42Z";
  shade(7, 4, "#000000ed");
  path(pin, black);
  wipe();
  line(pin, 2.7, vert(-44, 87, glint, mid, deep, lo));
  path(pin, lg(-24, -38, 21, 19, [glint, hi, mid, lo, max]));
  line(pin, 1.1, lg(-24, -34, 23, 31, [glint, max, lo, black, mid]));
  disc(22.2, vert(-31, 45, ab, lo, glint), 0, -9);
  disc(20.2, "#141318", 0, -9);
  const mark = vert(-22, 26, glint, max, hi);
  c.translate(0, -9);
  c.scale(0.05, 0.05);
  c.translate(-512, -515);
  path(MARK_BAR, mark);
  path(MARK_STEM, mark);
  c.restore();
  // Raised numerals with an enamel shadow and a double bevel.
  function stamp(
    str: string,
    size: number,
    y: number,
    w: number,
    face: string,
    spacing: number,
    thickness: number
  ) {
    c.save();
    c.font =
      face +
      " " +
      size +
      "px " +
      (face.includes("italic") ? displayFont : "Barlow");
    c.letterSpacing = spacing + "px";
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.lineJoin = "round";
    const m = c.measureText(str),
      sx = w / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
    c.scale(sx, 1);
    const x = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) * 0.5,
      h = m.actualBoundingBoxAscent,
      top = y - h;
    const edge = lg(-w * 0.4, top, w * 0.35, y, [
      glint,
      lo,
      mid,
      max,
      black,
      mid,
      deep,
    ]);
    shade(thickness * 1.8, thickness * 1.5, "#000000e8");
    c.fillStyle = ab;
    c.fillText(str, x, y + thickness);
    wipe();
    c.lineWidth = thickness * 0.95;
    c.strokeStyle = black;
    c.strokeText(str, x, y + thickness);
    c.strokeStyle = edge;
    c.strokeText(str, x, y + thickness * 0.51);
    c.lineWidth = thickness * 0.72;
    c.strokeStyle = vert(top, h, glint, max, hi, deep);
    c.strokeText(str, x, y);
    c.fillStyle = lg(-50, top - 12, 30, y + 20, [
      hi,
      glint,
      max,
      hi,
      mid,
      hi,
      max,
    ]);
    c.fillText(str, x, y);
    c.restore();
  }
  stamp(
    figure,
    figure.length === 2 ? 128 : 106,
    46,
    figure.length === 1 ? 110 : 209,
    "italic 900",
    -5,
    4
  );
  stamp(
    unit.toUpperCase(),
    33,
    86,
    unit.length === 1 ? 36 : 62,
    "700",
    3,
    1.65
  );
  // A tactile star for every tier
  for (let j = 0; j <= tier; j++) {
    c.save();
    c.translate(30 * (j - tier / 2), 112 - (j - tier / 2) ** 2 * 3);
    const star =
      Array.from(
        { length: 10 },
        (_, i) =>
          (i ? "L" : "M") +
          (i % 2 ? 5.2 : 11.7) * sin((i * tau) / 10) +
          " " +
          -(i % 2 ? 5.2 : 11.7) * cos((i * tau) / 10)
      ).join("") + "Z";
    shade(2, 1);
    path(star, ab);
    wipe();
    path(star, lg(-6, -10, 4, 9, [glint, max, hi, lo]));
    line(star, 0.8, hi);
    c.restore();
  }
  c.restore();
  // The grain is only visible above thumbnail size. Small coins avoid
  // pixel readback altogether on the board and in lists.
  if (width < 400) return;
  // Light grain breaks up the flat digital gradients on the stamp.
  const data = c.getImageData(0, 0, canvas.width, canvas.height),
    d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const t = (random() + random() - 1) * 10;
    d[i] += t;
    d[i + 1] += t;
    d[i + 2] += t;
  }
  c.putImageData(data, 0, 0);
}
