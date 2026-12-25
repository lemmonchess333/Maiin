import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canRecordFlyoverVideo,
  computeCoverRect,
  createFlyoverVideoRecorder,
  drawFlyoverExportFrame,
  FLYOVER_VIDEO_HEIGHT,
  FLYOVER_VIDEO_WIDTH,
  flyoverVideoFilename,
  flyoverVideoFrame,
  pickFlyoverVideoMimeType,
} from "../flyoverVideoExport";

function makeMockCtx() {
  const fillTexts: string[] = [];
  const drawImages: unknown[] = [];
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
    roundRect: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    fillText: vi.fn((text: string) => fillTexts.push(text)),
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    fillTexts,
    drawImages,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the frame the video is filmed for", () => {
  it("is the 9:16 of the screen it keeps, less its own words", () => {
    // A phone is taller than the video: it loses its top and its foot.
    const kept = computeCoverRect(393, 852, 720, 1280);
    const frame = flyoverVideoFrame(393, 852);
    expect(frame.width).toBe(393);
    expect(frame.height).toBe(852);
    expect(frame.top).toBeGreaterThan(kept.sy + 40);
    expect(frame.bottom).toBeGreaterThan(852 - kept.sy - kept.sh + 100);
    // What it looks at is in the picture's own middle, clear of both.
    expect(frame.anchor).toBeGreaterThan(kept.sy + 0.35 * kept.sh);
    expect(frame.anchor).toBeLessThan(kept.sy + 0.7 * kept.sh);
  });

  it("is only as wide as the video on a wide screen", () => {
    const frame = flyoverVideoFrame(1024, 768);
    expect(frame.width).toBeCloseTo(768 * (9 / 16), 6);
    expect(frame.height).toBe(768);
  });
});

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

  it("builds safe filenames from run titles", () => {
    expect(flyoverVideoFilename("Morning 10K · River Loop!", "mp4")).toBe(
      "tropos-flyover-morning-10k-river-loop.mp4"
    );
    expect(flyoverVideoFilename("   ", "webm")).toBe("tropos-flyover.webm");
  });

  it("cover-crops wider and taller viewports to 9:16 without distortion", () => {
    // 16:9 desktop canvas cropped to 9:16 portrait
    const wide = computeCoverRect(1600, 900, 720, 1280);
    expect(wide.sy).toBe(0);
    expect(wide.sh).toBe(900);
    expect(wide.sw).toBeCloseTo(506.25, 2);
    expect(wide.sx).toBeCloseTo((1600 - 506.25) / 2, 2);

    // Tall phone canvas cropped vertically to 9:16
    const tall = computeCoverRect(390, 844, 720, 1280);
    expect(tall.sx).toBe(0);
    expect(tall.sw).toBe(390);
    expect(tall.sh).toBeCloseTo(693.33, 1);
  });

  it("composites the live MapLibre canvas, Tropos HUD, caption, and basemap credit", () => {
    const { ctx, fillTexts, drawImages } = makeMockCtx();
    const fakeMapCanvas = { width: 1200, height: 800 } as HTMLCanvasElement;

    drawFlyoverExportFrame(
      ctx,
      FLYOVER_VIDEO_WIDTH,
      FLYOVER_VIDEO_HEIGHT,
      fakeMapCanvas,
      {
        title: "Tempo 8K",
        distanceValue: "5.00",
        distanceUnit: "km",
        figureScale: 1,
        caption: { kind: "fastest", label: "Fastest km", figure: "4:11" },
        figures: [
          { figure: "22:15", label: "time" },
          { figure: "4:27", label: "/km" },
        ],
        progress: 0.62,
        creditText: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
      }
    );

    expect(drawImages).toHaveLength(1);
    expect(fillTexts).toContain("Tempo 8K");
    expect(fillTexts).toContain("TROPOS");
    expect(fillTexts).toContain("Fastest km  4:11");
    expect(fillTexts).toContain("5.00");
    expect(fillTexts).toEqual(
      expect.arrayContaining(["22:15", "time", "4:27", "/km"])
    );
    expect(fillTexts).toContain(
      "OpenFreeMap © OpenMapTiles Data from OpenStreetMap"
    );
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

    recorder!.drawFrame(null, {
      title: "Evening 5K",
      distanceValue: "2.50",
      distanceUnit: "km",
      figureScale: 1,
      caption: null,
      figures: [{ figure: "12:00", label: "time" }],
      progress: 0.5,
    });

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
