/**
 * Physics-based Apple Liquid Glass refraction engine.
 *
 * Computes Snell–Descartes refraction vectors across a convex-squircle bezel
 * (`y = (1 - (1 - x)^4)^(1/4)`, refractive index n = 1.5) and encodes them
 * into 8-bit RG displacement maps for SVG `<feDisplacementMap>`.
 *
 * Browser reality (2026):
 * - Chromium (Chrome, Edge, Arc, Brave on desktop/Android) supports
 *   `backdrop-filter: url(#svg-filter)` and renders real-time optical
 *   refraction + micro-prism chromatic dispersion of live scrolling DOM.
 * - WebKit / Safari / iOS WKWebView ignores `url(#...)` in `backdrop-filter`
 *   (and drops the whole declaration if combined). `supportsBackdropSvgFilter()`
 *   gates SVG backdrop attachment strictly to Chromium so WebKit always keeps
 *   its full multi-layer optical crystal glass (`blur + saturate + Fresnel rims`).
 */

export interface GlassRefractionMap {
  /** PNG data URL encoding normalized (dx, dy) displacement in R & G channels. */
  dataUrl: string;
  /** Maximum displacement in pixels — passed directly as `<feDisplacementMap scale>`. */
  scale: number;
  width: number;
  height: number;
}

export interface RefractionMapOptions {
  width: number;
  height: number;
  /** Corner radius in px (defaults to full pill `Math.min(width, height) / 2`). */
  radius?: number;
  /** Bezel width in px where the surface curves from edge to flat interior. */
  bezelPx?: number;
  /** Glass refractive index (default 1.5 = optical crown glass). */
  ior?: number;
  /** Virtual glass thickness in px controlling displacement magnitude. */
  thickness?: number;
  /** Optional subtle central convex magnification (0 for capsule, ~0.07 for active lens). */
  lensZoom?: number;
}

/** Detect Chromium engines that reliably support `backdrop-filter: url(#id)`.
 *  Excludes Safari, iOS WKWebView (including CriOS/FxiOS), Firefox, and jsdom. */
export function supportsBackdropSvgFilter(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent;
  // iOS Chrome uses `CriOS/` on WebKit (no SVG backdrop-filter); desktop/Android
  // Chromium includes `Chrome/`, `Chromium/`, or `Edg/`.
  const isChromium = /Chrome\/|Chromium\/|Edg\//.test(ua);
  if (!isChromium) return false;
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") {
    return false;
  }
  return CSS.supports("backdrop-filter", "url(#x)");
}

/** Signed distance to a rounded rectangle centered at (0, 0).
 *  Negative inside, 0 on boundary, positive outside. */
export function roundedBoxSdf(
  x: number,
  y: number,
  halfW: number,
  halfH: number,
  radius: number
): number {
  const r = Math.min(radius, halfW, halfH);
  const qx = Math.abs(x) - (halfW - r);
  const qy = Math.abs(y) - (halfH - r);
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - r;
}

/** Apple's Convex Squircle bezel profile: `f(t) = (1 - (1 - t)^4)^(1/4)`.
 *  Produces a smooth curvature transition from edge (`t=0`) to flat core (`t=1`)
 *  with no harsh refraction seam. */
export function convexSquircleRefraction(
  t: number,
  ior = 1.5,
  thickness = 16
): number {
  if (t >= 1) return 0;
  const safeT = Math.max(0.02, Math.min(0.999, t));
  const u = 1 - safeT;
  const u3 = u * u * u;
  const inner = Math.max(1e-5, 1 - u3 * u);
  // Analytical derivative f'(t) = (1 - t)^3 / (1 - (1 - t)^4)^(3/4)
  const slope = u3 / Math.pow(inner, 0.75);
  const theta1 = Math.atan(slope);
  const sinTheta2 = Math.min(0.999, Math.sin(theta1) / ior);
  const theta2 = Math.asin(sinTheta2);
  // Ray displacement along inward normal
  return thickness * Math.tan(Math.max(0, theta1 - theta2));
}

/** Compute raw normalized displacement field `(dx, dy)` in px for every pixel of
 *  a rounded capsule/lens. Exported for pure unit testing without canvas. */
export function computeRefractionField(options: RefractionMapOptions): {
  width: number;
  height: number;
  dx: Float32Array;
  dy: Float32Array;
  maxDisplacement: number;
} {
  const width = Math.max(8, Math.round(options.width));
  const height = Math.max(8, Math.round(options.height));
  const halfW = width / 2;
  const halfH = height / 2;
  const radius = options.radius ?? Math.min(halfW, halfH);
  const bezelPx =
    options.bezelPx ?? Math.min(18, Math.min(halfW, halfH) * 0.52);
  const ior = options.ior ?? 1.5;
  const thickness = options.thickness ?? 16;
  const lensZoom = options.lensZoom ?? 0;

  // Pre-compute 1D radial lookup table along the bezel for O(1) pixel lookup
  const LUT_SIZE = 128;
  const lut = new Float32Array(LUT_SIZE);
  for (let i = 0; i < LUT_SIZE; i++) {
    lut[i] = convexSquircleRefraction(i / (LUT_SIZE - 1), ior, thickness);
  }

  const total = width * height;
  const dx = new Float32Array(total);
  const dy = new Float32Array(total);
  let maxDisp = 0;

  const eps = 0.75;
  for (let py = 0; py < height; py++) {
    const cy = py + 0.5 - halfH;
    for (let px = 0; px < width; px++) {
      const cx = px + 0.5 - halfW;
      const sdf = roundedBoxSdf(cx, cy, halfW, halfH, radius);
      if (sdf >= 0) continue;

      const distIn = -sdf;
      let vx = 0;
      let vy = 0;

      if (distIn < bezelPx) {
        // Inward unit normal via central difference of SDF
        const gx =
          roundedBoxSdf(cx + eps, cy, halfW, halfH, radius) -
          roundedBoxSdf(cx - eps, cy, halfW, halfH, radius);
        const gy =
          roundedBoxSdf(cx, cy + eps, halfW, halfH, radius) -
          roundedBoxSdf(cx, cy - eps, halfW, halfH, radius);
        const gLen = Math.hypot(gx, gy) || 1;
        // Negative gradient points inward into the glass
        const nx = -gx / gLen;
        const ny = -gy / gLen;

        const t = distIn / bezelPx;
        const lutIdx = Math.min(LUT_SIZE - 1, Math.round(t * (LUT_SIZE - 1)));
        const mag = lut[lutIdx];
        vx += nx * mag;
        vy += ny * mag;
      }

      if (lensZoom > 0) {
        // Gentle central magnifying dome pulls background samples toward center
        vx -= cx * lensZoom;
        vy -= cy * lensZoom;
      }

      const idx = py * width + px;
      dx[idx] = vx;
      dy[idx] = vy;
      const absMax = Math.max(Math.abs(vx), Math.abs(vy));
      if (absMax > maxDisp) maxDisp = absMax;
    }
  }

  return { width, height, dx, dy, maxDisplacement: maxDisp };
}

const mapCache = new Map<string, GlassRefractionMap>();

/** Render a cached PNG displacement map on an offscreen canvas.
 *  Returns `null` when canvas 2D is unavailable (SSR/jsdom). */
export function buildGlassRefractionMap(
  options: RefractionMapOptions
): GlassRefractionMap | null {
  if (typeof document === "undefined") return null;

  // Quantize to 4px grid so resize jitter hits the cache instead of regenerating
  const qW = Math.max(16, Math.round(options.width / 4) * 4);
  const qH = Math.max(16, Math.round(options.height / 4) * 4);
  const key = [
    qW,
    qH,
    Math.round(options.bezelPx ?? 0),
    options.ior ?? 1.5,
    options.thickness ?? 16,
    options.lensZoom ?? 0,
  ].join(":");

  const cached = mapCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = qW;
  canvas.height = qH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const field = computeRefractionField({
    ...options,
    width: qW,
    height: qH,
  });
  const maxDisp = Math.max(0.001, field.maxDisplacement);
  const img = ctx.createImageData(qW, qH);
  const data = img.data;

  for (let i = 0; i < field.dx.length; i++) {
    const p = i * 4;
    const nx = Math.max(-1, Math.min(1, field.dx[i] / maxDisp));
    const ny = Math.max(-1, Math.min(1, field.dy[i] / maxDisp));
    data[p] = Math.round(128 + nx * 127); // R = X displacement
    data[p + 1] = Math.round(128 + ny * 127); // G = Y displacement
    data[p + 2] = 128; // B unused
    data[p + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  const result: GlassRefractionMap = {
    dataUrl: canvas.toDataURL("image/png"),
    scale: Number(maxDisp.toFixed(2)),
    width: qW,
    height: qH,
  };

  // Cap cache size to prevent unbounded growth across arbitrary window resizes
  if (mapCache.size > 16) {
    const oldest = mapCache.keys().next().value;
    if (oldest) mapCache.delete(oldest);
  }
  mapCache.set(key, result);
  return result;
}
