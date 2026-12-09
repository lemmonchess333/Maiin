export interface FlyoverMimeChoice {
  mimeType: string;
  ext: "mp4" | "webm";
}

const MIME_CANDIDATES: readonly FlyoverMimeChoice[] = [
  { mimeType: "video/mp4;codecs=avc1.42E01E", ext: "mp4" },
  { mimeType: "video/mp4", ext: "mp4" },
  { mimeType: "video/webm;codecs=vp9", ext: "webm" },
  { mimeType: "video/webm;codecs=vp8", ext: "webm" },
  { mimeType: "video/webm", ext: "webm" },
];

/** Pick the highest-compatibility MediaRecorder MIME type supported by this browser/WebView. */
export function pickFlyoverVideoMimeType(): FlyoverMimeChoice | null {
  if (typeof MediaRecorder === "undefined") return null;
  if (typeof MediaRecorder.isTypeSupported !== "function") {
    return MIME_CANDIDATES[MIME_CANDIDATES.length - 1];
  }
  for (const candidate of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      // Ignore malformed MIME probes on older WebViews.
    }
  }
  return null;
}

/** Whether this runtime can capture and encode a 3D flyover video locally. */
export function canRecordFlyoverVideo(): boolean {
  if (
    typeof window === "undefined" ||
    typeof HTMLCanvasElement === "undefined" ||
    typeof HTMLCanvasElement.prototype.captureStream !== "function"
  ) {
    return false;
  }
  return pickFlyoverVideoMimeType() !== null;
}
