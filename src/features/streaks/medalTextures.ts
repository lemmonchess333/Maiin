import "@fontsource-variable/archivo/wght.css";
import "@/styles/archivo-cover.css";
import { isMileage, mileageRenderer } from "@/features/challenges/mileageArt";
import { MARK_BAR, MARK_STEM } from "@/lib/brandMark";
import { THEME } from "@/lib/theme";
import type { BadgeTier } from "./badges";
import { TIER_PALETTES, type Palette } from "./tierPalettes";
export { formatEarnedDate } from "./medalDate";

const ARCHIVO = "'Archivo Variable', ui-sans-serif, system-ui, sans-serif";
const TEXT_FACE = "'Barlow', ui-sans-serif, system-ui, sans-serif";

export type MedalShape = "hex" | "round";

export interface MedalFaceSpec {
  shape: MedalShape;
  tier: BadgeTier;
  /** Primary engraved achievement name (e.g. "30 days in a row"). */
  title: string;
  /** Secondary engraved stat or description (e.g. "52.4 km" or "30-day streak"). */
  subtitle?: string;
  /** Engraved date or edition line (e.g. "Earned 7 Dec 2026" or "1–30 November 2026"). */
  earnedLabel?: string;
  /** Optional big front-face metric figure for round challenge medals (e.g. "50"). */
  figure?: string;
  /** Optional unit under the front-face figure (e.g. "km", "5K"). */
  unit?: string;
  /** Optional short edition stamp for round challenge medals (e.g. "NOV 2026"). */
  edition?: string;
  /** Optional sport accent colour for the edition scroll (THEME token). */
  accentColor?: string;
  /** Optional pre-rendered WebP artwork drawn onto the front face. */
  imageSrc?: string;
}

/** Word-wrap engraved copy cleanly into at most `maxLines` centred lines. */
export function wrapTextLines(
  text: string,
  maxCharsPerLine: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
      continue;
    }
    if (current.length + 1 + word.length <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) break;
      current = word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    const joined = lines.join(" ");
    if (joined.length < text.trim().length) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] =
        last.length > maxCharsPerLine - 1
          ? `${last.slice(0, Math.max(1, maxCharsPerLine - 1))}…`
          : `${last}…`;
    }
  }
  return lines;
}

/** Pointy-top hexagon path matching BadgeHex's silhouette. */
function traceHexPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    // Pointy-top: start at -90deg (12 o'clock)
    const angle = -Math.PI / 2 + (i * Math.PI) / 3;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function traceFacePath(
  ctx: CanvasRenderingContext2D,
  shape: MedalShape,
  cx: number,
  cy: number,
  radius: number
) {
  if (shape === "hex") {
    traceHexPath(ctx, cx, cy, radius);
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.closePath();
  }
}

/** Paint a brushed radial tier-metal medallion background. */
function paintBrushedMetal(
  ctx: CanvasRenderingContext2D,
  size: number,
  palette: Palette
) {
  const half = size / 2;
  const grad = ctx.createRadialGradient(
    size * 0.34,
    size * 0.28,
    size * 0.04,
    half,
    half,
    size * 0.62
  );
  grad.addColorStop(0, palette.highlight);
  grad.addColorStop(0.52, palette.base);
  grad.addColorStop(1, palette.edge);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine concentric lathe rings for authentic milled metal sheen.
  ctx.save();
  ctx.lineWidth = 1;
  for (let r = size * 0.08; r < size * 0.56; r += size * 0.018) {
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.strokeStyle =
      Math.round(r) % 2 === 0
        ? "rgba(255, 255, 255, 0.09)"
        : "rgba(0, 0, 0, 0.06)";
    ctx.stroke();
  }
  ctx.restore();
}

/** Draw the authentic Tropos BrandMark (MARK_BAR + MARK_STEM) centred at (cx, cy). */
function drawEngravedBrandMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  height: number,
  fill: string,
  debossed: boolean
) {
  if (typeof Path2D === "undefined") return;
  const bar = new Path2D(MARK_BAR);
  const stem = new Path2D(MARK_STEM);
  // BrandMark viewBox is x=250..774 (w=524), y=256..774 (h=518)
  const scale = height / 518;

  const paintAt = (dx: number, dy: number, color: string) => {
    ctx.save();
    ctx.translate(cx + dx, cy + dy);
    ctx.scale(scale, scale);
    ctx.translate(-512, -515);
    ctx.fillStyle = color;
    ctx.fill(bar);
    ctx.fill(stem);
    ctx.restore();
  };

  if (debossed) {
    paintAt(-1.2, -1.2, "rgba(0, 0, 0, 0.42)");
    paintAt(1.4, 1.4, "rgba(255, 255, 255, 0.45)");
  }
  paintAt(0, 0, fill);
}

/** Paint engraved text with subtle top-left inner shadow + lower-right catch light. */
function drawEngravedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string
) {
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.36)";
  ctx.fillText(text, x + 1, y + 1.5);
  ctx.fillStyle = "rgba(0, 0, 0, 0.32)";
  ctx.fillText(text, x - 0.8, y - 0.8);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * Draw the front face of a 3D badge or challenge medal onto a square canvas.
 * Renders bespoke WebP artwork when loaded, or a crisp brushed metallic emblem
 * immediately so the 3D coin looks complete on frame 1. For Mileage,
 * return the pending enamel repaint so Three can refresh its texture.
 */
export function drawMedalFrontCanvas(
  canvas: HTMLCanvasElement,
  spec: MedalFaceSpec,
  artImage?: HTMLImageElement | null
): Promise<void> | void {
  const size = canvas.width || 512;
  if (canvas.width !== size) canvas.width = size;
  if (canvas.height !== size) canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const half = size / 2;
  const palette = TIER_PALETTES[spec.tier];

  ctx.clearRect(0, 0, size, size);
  paintBrushedMetal(ctx, size, palette);

  // Outer engraved rim ring
  ctx.save();
  traceFacePath(ctx, spec.shape, half, half, size * 0.455);
  ctx.strokeStyle = palette.edge;
  ctx.lineWidth = size * 0.016;
  ctx.stroke();

  traceFacePath(ctx, spec.shape, half, half, size * 0.43);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
  ctx.lineWidth = size * 0.006;
  ctx.stroke();
  ctx.restore();

  if (artImage && artImage.naturalWidth > 0 && artImage.naturalHeight > 0) {
    // Deep enamel inner well framing the bespoke relief art
    ctx.save();
    traceFacePath(ctx, spec.shape, half, half, size * 0.435);
    ctx.clip();
    ctx.fillStyle = THEME.bg;
    ctx.fillRect(0, 0, size, size);

    // Draw art slightly oversized so its own coin/hex border meets our 3D bevel
    const artSpan = size * (spec.shape === "hex" ? 0.96 : 0.94);
    const aspect = artImage.naturalWidth / artImage.naturalHeight;
    const drawW = aspect >= 1 ? artSpan : artSpan * aspect;
    const drawH = aspect >= 1 ? artSpan / aspect : artSpan;
    ctx.drawImage(artImage, half - drawW / 2, half - drawH / 2, drawW, drawH);

    // Subtle upper specular sweep
    const sheen = ctx.createLinearGradient(0, size * 0.08, 0, size * 0.56);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.2)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, size, size * 0.56);
    ctx.restore();

    // Round challenge medals strike their goal figure on the lower enamel
    if (spec.shape === "round" && spec.figure) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const figureFontSize =
        spec.figure.length <= 3 ? size * 0.12 : size * 0.095;
      ctx.font = `800 ${Math.round(figureFontSize)}px ${ARCHIVO}`;
      ctx.lineWidth = size * 0.012;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.65)";
      const label = spec.unit ? `${spec.figure} ${spec.unit}` : spec.figure;
      ctx.strokeText(label, half, size * 0.65);
      ctx.fillStyle = palette.highlight;
      ctx.fillText(label, half, size * 0.65);
      ctx.restore();
    }
  } else {
    // Immediate procedural brushed-metal emblem (before image loads or for drawn medals)
    ctx.save();
    traceFacePath(ctx, spec.shape, half, half, size * 0.39);
    ctx.strokeStyle = palette.edge;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = size * 0.009;
    ctx.setLineDash(spec.shape === "round" ? [size * 0.012, size * 0.014] : []);
    ctx.stroke();
    ctx.restore();

    // Upper coin sheen
    ctx.save();
    traceFacePath(ctx, spec.shape, half, half, size * 0.42);
    ctx.clip();
    const sheen = ctx.createLinearGradient(0, size * 0.06, 0, size * 0.52);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.45)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, size, size * 0.52);
    ctx.restore();

    if (spec.figure) {
      drawEngravedBrandMark(
        ctx,
        half,
        size * 0.3,
        size * 0.13,
        palette.icon,
        true
      );
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const fontSize = spec.figure.length <= 3 ? size * 0.18 : size * 0.14;
      ctx.font = `800 ${Math.round(fontSize)}px ${ARCHIVO}`;
      drawEngravedText(ctx, spec.figure, half, size * 0.53, palette.icon);
      if (spec.unit) {
        ctx.font = `700 ${Math.round(size * 0.068)}px ${TEXT_FACE}`;
        drawEngravedText(ctx, spec.unit, half, size * 0.65, palette.icon);
      }
      ctx.restore();
    } else {
      drawEngravedBrandMark(
        ctx,
        half,
        size * 0.38,
        size * 0.22,
        palette.icon,
        true
      );
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `800 ${Math.round(size * 0.066)}px ${TEXT_FACE}`;
      const lines = wrapTextLines(spec.title, 15, 2);
      const startY = lines.length > 1 ? size * 0.62 : size * 0.66;
      lines.forEach((line, idx) => {
        drawEngravedText(
          ctx,
          line,
          half,
          startY + idx * size * 0.075,
          palette.icon
        );
      });
      ctx.restore();
    }
  }

  // Edition scroll strip on round challenge medals
  if (spec.shape === "round" && spec.edition) {
    const stripW = size * 0.54;
    const stripH = size * 0.088;
    const stripX = half - stripW / 2;
    const stripY = size * 0.74;

    ctx.save();
    ctx.fillStyle = spec.accentColor ?? THEME.brand;
    ctx.beginPath();
    ctx.roundRect?.(stripX, stripY, stripW, stripH, stripH / 2);
    if (!ctx.roundRect) {
      ctx.rect(stripX, stripY, stripW, stripH);
    }
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.32)";
    ctx.lineWidth = size * 0.005;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = THEME.neutral[50];
    ctx.font = `800 ${Math.round(size * 0.044)}px ${TEXT_FACE}`;
    ctx.fillText(spec.edition.toUpperCase(), half, stripY + stripH / 2 + 1);
    ctx.restore();
  }

  const { tier, figure, unit, edition } = spec;
  if (spec.shape === "round" && figure && unit && isMileage(tier, unit)) {
    const displayFont = "'Archivo Cover'";
    return mileageRenderer(displayFont).then((mint) => {
      const coin = mint(
        { tier, figure, unit, edition, displayFont, width: size },
        "face"
      );
      // On the flat drawing the rim ends at radius 189 of 200. Crop
      // that margin so it meets the 3D plate's own bevel.
      const span = size * (200 / 188);
      ctx.drawImage(coin, (size - span) / 2, (size - span) / 2, span, span);
    });
  }
}

/**
 * Draw the engraved metallic back face of a 3D badge or medal:
 * authentic Tropos chevron mark, tier hallmark, wrapped achievement title,
 * key figure/description, and earned date or edition span.
 */
export function drawMedalBackCanvas(
  canvas: HTMLCanvasElement,
  spec: MedalFaceSpec
): void {
  const size = canvas.width || 512;
  if (canvas.width !== size) canvas.width = size;
  if (canvas.height !== size) canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const half = size / 2;
  const palette = TIER_PALETTES[spec.tier];
  const ink = palette.icon;

  ctx.clearRect(0, 0, size, size);
  paintBrushedMetal(ctx, size, palette);

  // Outer milled rim + recessed engraved inner frame
  ctx.save();
  traceFacePath(ctx, spec.shape, half, half, size * 0.45);
  ctx.strokeStyle = palette.edge;
  ctx.lineWidth = size * 0.018;
  ctx.stroke();

  traceFacePath(ctx, spec.shape, half, half, size * 0.415);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.22)";
  ctx.lineWidth = size * 0.007;
  ctx.setLineDash([size * 0.01, size * 0.012]);
  ctx.stroke();
  ctx.setLineDash([]);

  traceFacePath(ctx, spec.shape, half, half, size * 0.388);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = size * 0.005;
  ctx.stroke();
  ctx.restore();

  // Top engraved Tropos BrandMark
  drawEngravedBrandMark(ctx, half, size * 0.24, size * 0.115, ink, true);

  // Tier hallmark flanked by engraved hairlines
  const tierWord = spec.tier.toUpperCase();
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${Math.round(size * 0.04)}px ${TEXT_FACE}`;
  drawEngravedText(ctx, tierWord, half, size * 0.365, ink);

  ctx.strokeStyle = palette.edge;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = size * 0.004;
  ctx.beginPath();
  ctx.moveTo(size * 0.22, size * 0.365);
  ctx.lineTo(size * 0.35, size * 0.365);
  ctx.moveTo(size * 0.65, size * 0.365);
  ctx.lineTo(size * 0.78, size * 0.365);
  ctx.stroke();
  ctx.restore();

  // Engraved achievement title (auto-wrapped cleanly to 1–2 lines)
  const titleLines = wrapTextLines(spec.title, 18, 2);
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${Math.round(size * 0.06)}px ${TEXT_FACE}`;
  const titleStartY = titleLines.length > 1 ? size * 0.455 : size * 0.485;
  titleLines.forEach((line, index) => {
    drawEngravedText(ctx, line, half, titleStartY + index * size * 0.072, ink);
  });

  // Engraved stat / subtitle
  if (spec.subtitle) {
    const subLines = wrapTextLines(spec.subtitle, 24, 2);
    ctx.font = `700 ${Math.round(size * 0.048)}px ${ARCHIVO}`;
    const subStartY = titleLines.length > 1 ? size * 0.61 : size * 0.585;
    subLines.forEach((line, index) => {
      drawEngravedText(ctx, line, half, subStartY + index * size * 0.056, ink);
    });
  }

  // Engraved hairline separator + earned date / edition
  if (spec.earnedLabel) {
    ctx.save();
    ctx.strokeStyle = palette.edge;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = size * 0.004;
    ctx.beginPath();
    ctx.moveTo(size * 0.3, size * 0.715);
    ctx.lineTo(size * 0.7, size * 0.715);
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 ${Math.round(size * 0.036)}px ${TEXT_FACE}`;
    const dateLine = wrapTextLines(spec.earnedLabel.toUpperCase(), 24, 1)[0];
    if (dateLine) {
      drawEngravedText(ctx, dateLine, half, size * 0.765, ink);
    }
  }

  // Lower rim hallmark
  ctx.font = `800 ${Math.round(size * 0.03)}px ${TEXT_FACE}`;
  ctx.globalAlpha = 0.75;
  drawEngravedText(ctx, "TROPOS", half, size * 0.845, ink);
  ctx.restore();
}

/**
 * Draw a procedural grayscale brushed-metal roughness map so studio lights
 * glide smoothly across the bevelled edge and engraved rings. Uses pure
 * black + alpha-white compositing so grayscale luminance maps cleanly to
 * roughness [0..1] without introducing off-palette colours.
 */
export function drawMedalRoughnessCanvas(
  canvas: HTMLCanvasElement,
  shape: MedalShape
): void {
  const size = canvas.width || 256;
  if (canvas.width !== size) canvas.width = size;
  if (canvas.height !== size) canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const half = size / 2;
  // Base black ground + satin brushed luminance (~0.34 roughness)
  ctx.fillStyle = "rgba(0, 0, 0, 1)";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
  ctx.fillRect(0, 0, size, size);

  // Subtle radial brushed lathe variation
  for (let r = 8; r < half; r += 3) {
    const alpha = (0.04 + ((r * 7) % 10) * 0.01).toFixed(2);
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.strokeStyle =
      r % 6 === 0 ? `rgba(255, 255, 255, ${alpha})` : `rgba(0, 0, 0, ${alpha})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Polished mirror-like outer rim (darker = lower roughness = shinier)
  ctx.save();
  traceFacePath(ctx, shape, half, half, size * 0.455);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
  ctx.lineWidth = size * 0.04;
  ctx.stroke();
  ctx.restore();
}
