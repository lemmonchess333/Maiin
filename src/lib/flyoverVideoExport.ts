import { burnBasemapCredit } from "@/lib/basemap";
import { frameFor, type FlightFrame } from "@/lib/flyover/framing";
import { LINE } from "@/lib/flyover/light";
import type { FlightCaption } from "@/lib/flyover/moments";
import { MARK_BAR, MARK_STEM } from "@/lib/brandMark";
import { THEME } from "@/lib/theme";
import { pickFlyoverVideoMimeType } from "@/lib/flyoverVideoSupport";
export {
  canRecordFlyoverVideo,
  pickFlyoverVideoMimeType,
  type FlyoverMimeChoice,
} from "@/lib/flyoverVideoSupport";

/** The display figure, as the flight itself draws it (`.ds-display-figure`). */
const figureFont = (px: number) => `700 ${px}px ${TEXT_FACE}`;
const TEXT_FACE = "'Barlow', ui-sans-serif, system-ui, sans-serif";

/** 9:16 portrait export resolution tuned for Stories, Messages, and smooth mobile encoding. */
export const FLYOVER_VIDEO_WIDTH = 720;
export const FLYOVER_VIDEO_HEIGHT = 1280;

/** Build a filesystem-safe download/share filename for an exported flyover clip. */
export function flyoverVideoFilename(
  title: string,
  ext: "mp4" | "webm"
): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug ? `tropos-flyover-${slug}.${ext}` : `tropos-flyover.${ext}`;
}

/** Compute source-image cover-crop rect so any viewport aspect fills 9:16 with zero letterboxing. */
export function computeCoverRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): { sx: number; sy: number; sw: number; sh: number } {
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(0, srcW), sh: Math.max(0, srcH) };
  }
  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;
  if (srcAspect > dstAspect) {
    const sw = srcH * dstAspect;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH };
  }
  const sh = srcW / dstAspect;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
}

/** Where the video's own words are, in its pixels: under its title, and up
 *  from its foot to the top of its figure. */
const WORDS_HEAD = 100;
const WORDS_FOOT = 350;

/** The screen as the camera has to frame it for a video: the 9:16 of it the
 *  video keeps, less what the video's own words stand on. */
export function flyoverVideoFrame(width: number, height: number): FlightFrame {
  const kept = computeCoverRect(
    width,
    height,
    FLYOVER_VIDEO_WIDTH,
    FLYOVER_VIDEO_HEIGHT
  );
  const scale = kept.sw / FLYOVER_VIDEO_WIDTH;
  return frameFor(kept.sw, height, {
    headPx: kept.sy + WORDS_HEAD * scale,
    footPx: height - kept.sy - kept.sh + WORDS_FOOT * scale,
  });
}

export interface FlyoverHudFrame {
  title: string;
  distanceValue: string;
  distanceUnit: string;
  /** `flightFigureScale` of the run's whole distance. */
  figureScale: number;
  /** What is worth saying at this moment (`flight.caption`). */
  caption: FlightCaption | null;
  /** The time, pace and climb, each with what it is. */
  figures: { figure: string; label: string }[];
  progress: number;
  creditText?: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawBrandWatermark(
  ctx: CanvasRenderingContext2D,
  rightX: number,
  topY: number
) {
  ctx.save();
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.font = `800 18px ${TEXT_FACE}`;
  ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
  ctx.fillText("TROPOS", rightX, topY + 13);

  if (typeof Path2D !== "undefined") {
    const wordWidth = ctx.measureText("TROPOS").width;
    const markHeight = 20;
    const scale = markHeight / 518;
    const markX = rightX - wordWidth - 18;
    ctx.translate(markX, topY + 13);
    ctx.scale(scale, scale);
    ctx.translate(-512, -515);
    ctx.fillStyle = THEME.running;
    ctx.fill(new Path2D(MARK_BAR));
    ctx.fill(new Path2D(MARK_STEM));
  }
  ctx.restore();
}

/**
 * Composite one live MapLibre 3D WebGL frame + editorial Tropos HUD + basemap
 * credit onto the offscreen 9:16 export canvas.
 */
export function drawFlyoverExportFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mapCanvas: HTMLCanvasElement | null,
  hud: FlyoverHudFrame
): void {
  // Base backdrop behind map tiles
  ctx.fillStyle = THEME.bg;
  ctx.fillRect(0, 0, width, height);

  // Cover-draw live MapLibre WebGL frame
  if (mapCanvas && mapCanvas.width > 0 && mapCanvas.height > 0) {
    const { sx, sy, sw, sh } = computeCoverRect(
      mapCanvas.width,
      mapCanvas.height,
      width,
      height
    );
    try {
      ctx.drawImage(mapCanvas, sx, sy, sw, sh, 0, 0, width, height);
    } catch {
      // Transient WebGL readback hiccup: keep frame stream uninterrupted.
    }
  }

  // Top & bottom legibility scrims (monochrome black, theme-independent over map)
  const topScrim = ctx.createLinearGradient(0, 0, 0, 240);
  topScrim.addColorStop(0, "rgba(0, 0, 0, 0.78)");
  topScrim.addColorStop(0.6, "rgba(0, 0, 0, 0.36)");
  topScrim.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, width, 240);

  const bottomScrim = ctx.createLinearGradient(0, height - 420, 0, height);
  bottomScrim.addColorStop(0, "rgba(0, 0, 0, 0)");
  bottomScrim.addColorStop(0.45, "rgba(0, 0, 0, 0.56)");
  bottomScrim.addColorStop(1, "rgba(0, 0, 0, 0.88)");
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, height - 420, width, 420);

  const padX = 44;

  // Top header: run title + Tropos watermark
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = `800 32px ${TEXT_FACE}`;
  ctx.fillStyle = THEME.neutral[50];
  const maxTitleWidth = width - padX * 2 - 150;
  ctx.fillText(hud.title, padX, 54, maxTitleWidth);
  ctx.restore();

  drawBrandWatermark(ctx, width - padX, 56);

  // Bottom HUD: hero distance figure + secondary metrics + progress rail
  const barY = height - 86;
  const barW = width - padX * 2;
  const clamped = Math.max(0, Math.min(1, hud.progress));

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = figureFont(Math.round(168 * hud.figureScale));
  ctx.fillStyle = THEME.neutral[50];
  ctx.fillText(hud.distanceValue, padX, barY - 92);

  const figW = ctx.measureText(hud.distanceValue).width;
  ctx.font = `700 36px ${TEXT_FACE}`;
  ctx.fillText(` ${hud.distanceUnit}`, padX + figW + 8, barY - 92);

  if (hud.caption) {
    const { kind, label, figure } = hud.caption;
    ctx.font = `700 40px ${TEXT_FACE}`;
    ctx.fillStyle = kind === "fastest" ? LINE.best : THEME.neutral[50];
    // Over the distance, whatever size that is.
    const above = barY - 92 - Math.round(168 * hud.figureScale * 0.72) - 28;
    ctx.fillText(`${label}  ${figure}`, padX, above);
  }

  let x = padX;
  for (const { figure, label } of hud.figures) {
    ctx.font = `700 28px ${TEXT_FACE}`;
    ctx.fillStyle = THEME.neutral[50];
    ctx.fillText(figure, x, barY - 32);
    x += ctx.measureText(figure).width + 8;
    ctx.font = `500 28px ${TEXT_FACE}`;
    ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
    ctx.fillText(label, x, barY - 32);
    x += ctx.measureText(label).width + 40;
  }

  // Progress rail
  drawRoundedRect(ctx, padX, barY, barW, 8, 4);
  ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
  ctx.fill();

  const fillW = Math.max(8, barW * clamped);
  drawRoundedRect(ctx, padX, barY, fillW, 8, 4);
  const line = ctx.createLinearGradient(padX, 0, padX + fillW, 0);
  line.addColorStop(0, LINE.trail);
  line.addColorStop(1, LINE.tail);
  ctx.fillStyle = line;
  ctx.fill();
  ctx.restore();

  // OpenFreeMap / OpenStreetMap attribution credit
  if (hud.creditText) {
    burnBasemapCredit(ctx, hud.creditText, {
      width,
      height: height - 12,
      scale: 1.5,
      dark: true,
    });
  }
}

/** The figure's face, ready to draw: a canvas draws what is loaded, and
 *  falls back without a word. */
export async function loadFlyoverVideoFonts(): Promise<void> {
  await document.fonts?.load(figureFont(100), "0123456789.").catch(() => []);
}

export interface FlyoverVideoRecorder {
  readonly mimeType: string;
  readonly ext: "mp4" | "webm";
  drawFrame(mapCanvas: HTMLCanvasElement | null, hud: FlyoverHudFrame): void;
  stop(): Promise<File | null>;
  cancel(): void;
}

/**
 * Create an offscreen 9:16 MediaRecorder pipeline that composites each flyover
 * frame and resolves with a shareable File (MP4 on Safari/WKWebView, WebM on
 * Chrome/Firefox).
 */
export function createFlyoverVideoRecorder(
  title: string,
  fps = 30
): FlyoverVideoRecorder | null {
  const mime = pickFlyoverVideoMimeType();
  if (!mime || typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  canvas.width = FLYOVER_VIDEO_WIDTH;
  canvas.height = FLYOVER_VIDEO_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof canvas.captureStream !== "function") return null;

  let stream: MediaStream;
  let recorder: MediaRecorder;
  try {
    stream = canvas.captureStream(fps);
    try {
      recorder = new MediaRecorder(stream, {
        mimeType: mime.mimeType,
        videoBitsPerSecond: 4_000_000,
      });
    } catch {
      recorder = new MediaRecorder(stream, { mimeType: mime.mimeType });
    }
  } catch {
    return null;
  }

  const chunks: Blob[] = [];
  let cancelled = false;
  let stopped = false;

  const cleanupTracks = () => {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore already-stopped tracks.
      }
    });
  };

  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  const stopPromise = new Promise<File | null>((resolve) => {
    recorder.onstop = () => {
      cleanupTracks();
      if (cancelled || chunks.length === 0) {
        resolve(null);
        return;
      }
      const blob = new Blob(chunks, { type: mime.mimeType });
      if (blob.size === 0) {
        resolve(null);
        return;
      }
      resolve(
        new File([blob], flyoverVideoFilename(title, mime.ext), {
          type: mime.mimeType,
        })
      );
    };
    recorder.onerror = () => {
      cleanupTracks();
      resolve(null);
    };
  });

  try {
    recorder.start(250);
  } catch {
    cleanupTracks();
    return null;
  }

  return {
    mimeType: mime.mimeType,
    ext: mime.ext,
    drawFrame(mapCanvas, hud) {
      if (cancelled || stopped) return;
      drawFlyoverExportFrame(
        ctx,
        FLYOVER_VIDEO_WIDTH,
        FLYOVER_VIDEO_HEIGHT,
        mapCanvas,
        hud
      );
    },
    async stop() {
      if (stopped) return stopPromise;
      stopped = true;
      try {
        if (recorder.state !== "inactive") {
          recorder.stop();
        } else {
          cleanupTracks();
          return null;
        }
      } catch {
        cleanupTracks();
        return null;
      }
      return stopPromise;
    },
    cancel() {
      cancelled = true;
      stopped = true;
      try {
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      } catch {
        // Ignore stop errors during cancel.
      }
      cleanupTracks();
    },
  };
}
