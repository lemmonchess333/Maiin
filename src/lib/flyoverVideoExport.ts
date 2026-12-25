/**
 * The video's pictures, and the way of making one that every phone with a
 * MediaRecorder has: a canvas recorded as it is drawn on. Newer phones have
 * each picture encoded at its own time instead (`flyover/film.ts`).
 */
import {
  drawFilmWords,
  FILM_BOX,
  type FilmWords,
} from "@/lib/flyover/filmWords";
import { pickFlyoverVideoMimeType } from "@/lib/flyoverVideoSupport";
import { THEME } from "@/lib/theme";
export {
  canMakeFlyoverVideo,
  canRecordFlyoverVideo,
  pickFlyoverVideoMimeType,
  type FlyoverMimeChoice,
} from "@/lib/flyoverVideoSupport";

/** What is recorded as it plays: a size a phone from before 2023 keeps up
 *  with. */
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

/** A picture the next one is dissolved out of, and how much of it is left,
 *  0 to 1. */
export interface PictureOver {
  picture: HTMLCanvasElement | null;
  strength: number;
}

/** One picture of the video: the map, which is drawn in the video's own
 *  shape, under its words, and what is left of the picture before a cut over
 *  both. */
export function drawFlyoverExportFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mapCanvas: HTMLCanvasElement | null,
  words: FilmWords,
  over?: PictureOver
): void {
  ctx.fillStyle = THEME.bg;
  ctx.fillRect(0, 0, width, height);
  if (mapCanvas && mapCanvas.width > 0 && mapCanvas.height > 0) {
    try {
      ctx.drawImage(mapCanvas, 0, 0, width, height);
    } catch {
      // Transient WebGL readback hiccup: keep frame stream uninterrupted.
    }
  }
  ctx.save();
  ctx.scale(width / FILM_BOX.width, height / FILM_BOX.height);
  drawFilmWords(ctx, words);
  ctx.restore();
  if (!over?.picture || over.strength <= 0) return;
  ctx.globalAlpha = over.strength;
  ctx.drawImage(over.picture, 0, 0, width, height);
  ctx.globalAlpha = 1;
}

export interface FlyoverVideoRecorder {
  readonly mimeType: string;
  readonly ext: "mp4" | "webm";
  drawFrame(
    mapCanvas: HTMLCanvasElement | null,
    words: FilmWords,
    over?: PictureOver
  ): void;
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
    drawFrame(mapCanvas, words, over) {
      if (cancelled || stopped) return;
      drawFlyoverExportFrame(
        ctx,
        FLYOVER_VIDEO_WIDTH,
        FLYOVER_VIDEO_HEIGHT,
        mapCanvas,
        words,
        over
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
