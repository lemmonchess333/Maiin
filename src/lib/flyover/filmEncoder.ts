/**
 * The film encoded picture by picture: each is drawn at its own time,
 * waited for, and given to the phone's encoder with that time on it. A slow
 * phone takes longer over it and loses nothing, where recording the screen
 * lost every frame it was late for.
 */
import { mp4Of, type FilmSample } from "./mp4";

export interface FilmSize {
  width: number;
  height: number;
  /** H.264's Baseline profile: with High an iPhone's encoder can stop dead
   *  and say nothing. The rest is the level the size needs. */
  codec: string;
  bitrate: number;
}

export const FILM_FPS = 30;
/** What a story shows, and what a phone too slow or too old for it makes. */
export const FILM_SIZES: readonly [FilmSize, FilmSize] = [
  { width: 1080, height: 1920, codec: "avc1.42E028", bitrate: 10_000_000 },
  { width: 720, height: 1280, codec: "avc1.42E01F", bitrate: 5_000_000 },
];

export interface FilmPictures {
  count: number;
  /** Puts picture `i` on the canvas, and says how much of that time it
   *  stood waiting for the map to load, ms. */
  draw: (i: number, onto: CanvasRenderingContext2D) => Promise<number>;
  signal: AbortSignal;
}

/** Pictures between two that need none before them. */
const KEY_EVERY = 2 * FILM_FPS;
/** Pictures given to the encoder and not taken yet: each is 8 MB. */
const QUEUE = 2;
/** Pictures that say how long the rest will take. */
const FORECAST_FROM = 15;
/** An encoder that has done nothing for this long has stopped, ms. */
const STALLED_MS = 5_000;
const LOOK_AGAIN_MS = 50;

const middle = (times: readonly number[]) =>
  [...times].sort((a, b) => a - b)[times.length >> 1];

/** The rest of the page has its turn, so Cancel can be tapped. A timer
 *  waits longer each time than there is need to. */
const breathe = () =>
  new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(null);
  });

export const canEncodeFilm = () =>
  typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";

/** The film as an MP4. `late` is a phone that would be longer than `mostMs`
 *  over it at this size; null is one that cannot make it so, or a film
 *  nobody wants any more. */
export async function encodeFilm(
  { width, height, codec, bitrate }: FilmSize,
  { count, draw, signal }: FilmPictures,
  mostMs = Infinity
): Promise<Blob | "late" | null> {
  const config: VideoEncoderConfig = {
    codec,
    width,
    height,
    bitrate,
    framerate: FILM_FPS,
    latencyMode: "quality",
    avc: { format: "avc" },
  };
  if (!(await takes(config))) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;

  const samples: FilmSample[] = [];
  let start: Uint8Array | null = null;
  let colour: VideoColorSpaceInit | null = null;
  let failed = false;
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === "key", atUs: chunk.timestamp });
      const said = meta?.decoderConfig;
      if (!start && said?.description) {
        start = bytesOf(said.description);
        colour = said.colorSpace ?? null;
      }
    },
    error() {
      failed = true;
    },
  });
  const over = () => failed || signal.aborted;

  try {
    encoder.configure(config);
    const took: number[] = [];
    for (let i = 0; i < count; i++) {
      const from = performance.now();
      const waited = await draw(i, ctx);
      if (over()) return null;
      const picture = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / FILM_FPS),
        duration: Math.round(1e6 / FILM_FPS),
        alpha: "discard",
      });
      encoder.encode(picture, { keyFrame: i % KEY_EVERY === 0 });
      picture.close();
      if (!(await hasRoom(encoder, over))) return null;
      took.push(performance.now() - from - waited);
      if (took.length === FORECAST_FROM && middle(took) * count > mostMs)
        return "late";
    }
    const all = await Promise.race([
      encoder.flush().then(() => true),
      new Promise<false>((r) => setTimeout(() => r(false), STALLED_MS)),
    ]);
    if (!all || over() || !start || samples.length < count) return null;
    const fps = FILM_FPS;
    return mp4Of({ width, height, fps, config: start, colour, samples });
  } catch {
    // It said it could and then would not: a recorder still might.
    return null;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}

async function takes(config: VideoEncoderConfig): Promise<boolean> {
  if (!canEncodeFilm()) return false;
  try {
    return (await VideoEncoder.isConfigSupported(config)).supported === true;
  } catch {
    return false;
  }
}

/** Waits until the encoder has room for another picture. False when it is
 *  not going to. */
async function hasRoom(
  encoder: VideoEncoder,
  over: () => boolean
): Promise<boolean> {
  await breathe();
  const from = performance.now();
  while (encoder.encodeQueueSize > QUEUE) {
    if (over() || performance.now() - from > STALLED_MS) return false;
    await new Promise<void>((done) => {
      // Not every phone says when it has taken one.
      const again = setTimeout(done, LOOK_AGAIN_MS);
      encoder.addEventListener(
        "dequeue",
        () => {
          clearTimeout(again);
          done();
        },
        { once: true }
      );
    });
  }
  return !over();
}

const bytesOf = (from: AllowSharedBufferSource) =>
  (ArrayBuffer.isView(from)
    ? new Uint8Array(from.buffer, from.byteOffset, from.byteLength)
    : new Uint8Array(from)
  ).slice();
