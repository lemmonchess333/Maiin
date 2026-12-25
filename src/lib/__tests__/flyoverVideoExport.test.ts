import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canMakeFlyoverVideo,
  canRecordFlyoverVideo,
  createFlyoverVideoRecorder,
  drawFlyoverExportFrame,
  FLYOVER_VIDEO_HEIGHT,
  FLYOVER_VIDEO_WIDTH,
  flyoverVideoFilename,
  pickFlyoverVideoMimeType,
} from "../flyoverVideoExport";
import type { FilmWords } from "../flyover/filmWords";

function makeMockCtx() {
  const fillTexts: string[] = [];
  const drawImages: unknown[] = [];
  const scales: unknown[] = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline,
    fillRect: vi.fn(),
    drawImage: vi.fn((...args: unknown[]) => drawImages.push(args)),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    clip: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn((...by: unknown[]) => scales.push(by)),
    getTransform: () => ({ a: 2 }),
    measureText: vi.fn((text: string) => ({ width: text.length * 4 })),
    fillText: vi.fn((text: string) => fillTexts.push(text)),
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    fillTexts,
    drawImages,
    scales,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const WORDS: FilmWords = {
  title: "Tempo 8K",
  day: "20 December",
  distanceValue: "5.00",
  distanceUnit: "km",
  figureScale: 1,
  caption: { kind: "fastest", label: "Fastest km", figure: "4:11" },
  captionStrength: 1,
  counting: 1,
  figures: [
    { figure: "22:15", label: "time", strength: 1 },
    { figure: "4:27", label: "/km", strength: 1 },
  ],
  progress: 0.62,
  shape: { kind: "rail", heights: Array(121).fill(0.5) },
  parts: [],
  creditText: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
};

describe("flyoverVideoExport — MIME detection, layout & compositing", () => {
  it("prefers MP4 when supported and falls back cleanly to WebM or null", () => {
    vi.stubGlobal("MediaRecorder", {
      isTypeSupported: (mime: string) => mime === "video/mp4",
    });
    expect(pickFlyoverVideoMimeType()).toEqual({
      mimeType: "video/mp4",
      ext: "mp4",
    });

    vi.stubGlobal("MediaRecorder", {
      isTypeSupported: (mime: string) => mime === "video/webm;codecs=vp9",
    });
    expect(pickFlyoverVideoMimeType()).toEqual({
      mimeType: "video/webm;codecs=vp9",
      ext: "webm",
    });

    vi.stubGlobal("MediaRecorder", {
      isTypeSupported: () => false,
    });
    expect(pickFlyoverVideoMimeType()).toBeNull();

    vi.stubGlobal("MediaRecorder", undefined);
    expect(pickFlyoverVideoMimeType()).toBeNull();
  });

  it("gates canRecordFlyoverVideo on both captureStream and MediaRecorder", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("MediaRecorder", {
      isTypeSupported: () => true,
    });
    vi.stubGlobal("HTMLCanvasElement", { prototype: {} });
    expect(canRecordFlyoverVideo()).toBe(false);

    vi.stubGlobal("HTMLCanvasElement", {
      prototype: { captureStream: vi.fn() },
    });
    expect(canRecordFlyoverVideo()).toBe(true);
  });

  it("offers a video to a phone with either way of making one", () => {
    vi.stubGlobal("MediaRecorder", undefined);
    expect(canMakeFlyoverVideo()).toBe(false);
    vi.stubGlobal("VideoEncoder", class {});
    expect(canMakeFlyoverVideo()).toBe(false);
    vi.stubGlobal("VideoFrame", class {});
    expect(canMakeFlyoverVideo()).toBe(true);
  });

  it("builds safe filenames from run titles", () => {
    expect(flyoverVideoFilename("Morning 10K · River Loop!", "mp4")).toBe(
      "tropos-flyover-morning-10k-river-loop.mp4"
    );
    expect(flyoverVideoFilename("   ", "webm")).toBe("tropos-flyover.webm");
  });

  it("puts the map in the picture whole, with its words and its credit over it", () => {
    const { ctx, fillTexts, drawImages, scales } = makeMockCtx();
    // Lent to a video the map is the video's own shape: nothing is cut off.
    const map = { width: 1080, height: 1920 } as HTMLCanvasElement;
    drawFlyoverExportFrame(ctx, 1080, 1920, map, WORDS);
    expect(drawImages).toEqual([[map, 0, 0, 1080, 1920]]);
    expect(scales[0]).toEqual([3, 3]);
    for (const text of ["Tempo 8K", "TROPOS", WORDS.creditText])
      expect(fillTexts).toContain(text);

    const small = makeMockCtx();
    drawFlyoverExportFrame(
      small.ctx,
      FLYOVER_VIDEO_WIDTH,
      FLYOVER_VIDEO_HEIGHT,
      map,
      WORDS
    );
    expect(small.scales[0]).toEqual([2, 2]);
  });

  it("keeps its words where a picture of the map could not be had", () => {
    const { ctx, fillTexts, drawImages } = makeMockCtx();
    drawFlyoverExportFrame(ctx, 720, 1280, null, WORDS);
    expect(drawImages).toEqual([]);
    expect(fillTexts).toContain("Tempo 8K");
  });

  it("records frames into a shareable File and cleans up stream tracks on stop and cancel", async () => {
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;

    const { ctx } = makeMockCtx();
    vi.stubGlobal("document", {
      createElement: (tag: string) =>
        tag === "canvas"
          ? ({
              width: 0,
              height: 0,
              getContext: () => ctx,
              captureStream: () => fakeStream,
            } as unknown as HTMLCanvasElement)
          : {},
    });

    class FakeMediaRecorder {
      static isTypeSupported = (m: string) => m === "video/mp4";
      state: "inactive" | "recording" = "inactive";
      ondataavailable: ((e: BlobEvent) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        if (this.state === "inactive") return;
        this.state = "inactive";
        this.ondataavailable?.({
          data: new Blob(["frame-bytes"], { type: "video/mp4" }),
        } as BlobEvent);
        this.onstop?.();
      }
    }
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);

    const recorder = createFlyoverVideoRecorder("Evening 5K");
    expect(recorder).not.toBeNull();
    expect(recorder!.ext).toBe("mp4");

    recorder!.drawFrame(null, WORDS);

    const file = await recorder!.stop();
    expect(file).toBeInstanceOf(File);
    expect(file!.name).toBe("tropos-flyover-evening-5k.mp4");
    expect(file!.type).toBe("video/mp4");
    expect(stopTrack).toHaveBeenCalledTimes(1);

    // Cancel path yields null and still stops stream tracks
    stopTrack.mockClear();
    const cancelledRecorder = createFlyoverVideoRecorder("Cancelled Run");
    cancelledRecorder!.cancel();
    expect(await cancelledRecorder!.stop()).toBeNull();
    expect(stopTrack).toHaveBeenCalled();
  });
});
