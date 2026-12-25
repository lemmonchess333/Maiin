import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeFilm, FILM_SIZES, type FilmPictures } from "../filmEncoder";

/** What one phone's encoder does. */
const phone = {
  takes: (_width: number) => true,
  /** Frames it is given before it says it cannot go on. */
  failsAfter: Infinity,
  /** It takes frames and never gives any back. */
  stalls: false,
  flushes: true,
};
const made: FakeEncoder[] = [];

class FakeEncoder extends EventTarget {
  static isConfigSupported = async (config: VideoEncoderConfig) => ({
    supported: phone.takes(config.width),
    config,
  });
  state = "unconfigured";
  encodeQueueSize = 0;
  most = 0;
  config: VideoEncoderConfig | null = null;
  frames: { timestamp: number; key: boolean }[] = [];
  private readonly on: VideoEncoderInit;
  constructor(on: VideoEncoderInit) {
    super();
    this.on = on;
    made.push(this);
  }
  configure(config: VideoEncoderConfig) {
    this.state = "configured";
    this.config = config;
  }
  encode(frame: { timestamp: number }, { keyFrame }: { keyFrame: boolean }) {
    this.frames.push({ timestamp: frame.timestamp, key: keyFrame });
    this.most = Math.max(this.most, ++this.encodeQueueSize);
    if (this.frames.length > phone.failsAfter) {
      this.state = "closed";
      return this.on.error(new DOMException("no", "EncodingError"));
    }
    if (phone.stalls) return;
    setTimeout(() => {
      this.encodeQueueSize--;
      const data = new Uint8Array([1, 2, 3]);
      this.on.output(
        {
          byteLength: 3,
          type: keyFrame ? "key" : "delta",
          timestamp: frame.timestamp,
          copyTo: (into: Uint8Array) => into.set(data),
        } as unknown as EncodedVideoChunk,
        { decoderConfig: { codec: "avc1", description: new Uint8Array([9]) } }
      );
      this.dispatchEvent(new Event("dequeue"));
    }, 5);
  }
  flush = () =>
    phone.flushes
      ? new Promise<void>((done) => setTimeout(done, 20))
      : new Promise<void>(() => {});
  close() {
    this.state = "closed";
  }
}

const closed = vi.fn();
class FakeFrame {
  timestamp: number;
  constructor(_canvas: unknown, { timestamp }: { timestamp: number }) {
    this.timestamp = timestamp;
  }
  close = closed;
}

const [LARGE, SMALL] = FILM_SIZES;
/** A film whose every picture takes `ms` to draw, and waits `waitedMs`. */
function film(count: number, ms = 1, waitedMs = 0): FilmPictures {
  return {
    count,
    draw: vi.fn(async () => {
      await new Promise((r) => setTimeout(r, ms + waitedMs));
      return waitedMs;
    }),
    signal: new AbortController().signal,
  };
}
/** Lets a film be made in no time. */
async function until<T>(work: Promise<T>): Promise<T> {
  let over = false;
  void work.finally(() => (over = true));
  while (!over) await vi.advanceTimersByTimeAsync(5);
  return work;
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(phone, {
    takes: () => true,
    failsAfter: Infinity,
    stalls: false,
    flushes: true,
  });
  made.length = 0;
  closed.mockClear();
  vi.stubGlobal("VideoEncoder", FakeEncoder);
  vi.stubGlobal("VideoFrame", FakeFrame);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as never
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a film being encoded", () => {
  it("is every picture at its own time, whatever each took", async () => {
    const pictures = film(70, 30);
    const video = await until(encodeFilm(LARGE, pictures));
    expect(video).toBeInstanceOf(Blob);
    const [encoder] = made;
    expect(encoder.config).toMatchObject({
      width: 1080,
      height: 1920,
      framerate: 30,
      // Baseline: High can stop dead on an iPhone.
      codec: "avc1.42E028",
    });
    expect(encoder.frames).toHaveLength(70);
    expect(encoder.frames[45].timestamp).toBe(1_500_000);
    expect(encoder.frames.flatMap(({ key }, i) => (key ? [i] : []))).toEqual([
      0, 60,
    ]);
    // Each picture is let go of, and few are held at once.
    expect(closed).toHaveBeenCalledTimes(70);
    expect(encoder.most).toBeLessThanOrEqual(3);
    expect(encoder.state).toBe("closed");
  });

  it("says when a phone would take too long over it, early on", async () => {
    // 400 pictures at 0.2 s each is 80 s.
    const pictures = film(400, 200);
    const video = await until(encodeFilm(LARGE, pictures, 45_000));
    expect(video).toBe("late");
    expect(vi.mocked(pictures.draw).mock.calls.length).toBeLessThan(20);
    expect(made[0].state).toBe("closed");
  });

  it("does not take a slow network for a slow phone", async () => {
    // A smaller picture has the same tiles to wait for.
    const video = await until(encodeFilm(LARGE, film(300, 20, 400), 45_000));
    expect(video).toBeInstanceOf(Blob);
  });

  it("is not made where the phone has no such encoder", async () => {
    phone.takes = (width) => width < 1000;
    expect(await until(encodeFilm(LARGE, film(5)))).toBeNull();
    expect(await until(encodeFilm(SMALL, film(5)))).toBeInstanceOf(Blob);
    expect(made).toHaveLength(1);
  });

  it.each([
    ["fails", { failsAfter: 8 }],
    ["takes no more", { stalls: true }],
    ["never gives the last of it back", { flushes: false }],
  ])("is given up on an encoder that %s", async (_, fault) => {
    Object.assign(phone, fault);
    expect(await until(encodeFilm(LARGE, film(30)))).toBeNull();
    expect(made[0].state).toBe("closed");
  });

  it("stops at the picture it is on when nobody wants it", async () => {
    const wanted = new AbortController();
    const pictures = { ...film(300), signal: wanted.signal };
    const work = encodeFilm(LARGE, pictures);
    await vi.advanceTimersByTimeAsync(200);
    wanted.abort();
    const drawn = vi.mocked(pictures.draw).mock.calls.length;
    expect(await until(work)).toBeNull();
    expect(vi.mocked(pictures.draw).mock.calls.length).toBe(drawn);
    expect(made[0].state).toBe("closed");
  });
});
