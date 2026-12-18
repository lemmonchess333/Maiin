/**
 * Native iOS barcode scanning bridge (`ios/App/App/TroposBarcodeScannerPlugin.swift`).
 *
 * On iPhone (iOS 16+ Neural Engine hardware), live barcode scanning runs through
 * Apple VisionKit (`DataScannerViewController`) and picked-photo barcode decoding
 * runs through Apple Vision (`VNDetectBarcodesRequest`) — skipping the 425 kB
 * JavaScript `@zxing/browser` chunk completely.
 *
 * On web builds, iOS Simulator, iOS < 16, or an older native shell that does not
 * ship this plugin, calls resolve gracefully as unsupported/missing so
 * `FoodCameraModal` falls back to `@zxing/browser` without interruption.
 */
import { registerPlugin } from "@capacitor/core";
import { isNativePlatform } from "./platform";

/** The app camera's modes, as Apple's scanner screen offers them. */
export type NativeScanMode = "food" | "barcode" | "label";

export type NativeBarcodeScanResult =
  /** A code read, or typed with Type the number (`symbology: "typed"`,
   *  checked on the phone by `barcodeNumber.ts`'s rules). */
  | { status: "scanned"; barcode: string; symbology?: string }
  /** The person chose another mode on the screen's switch. */
  | { status: "switch"; mode: Exclude<NativeScanMode, "barcode"> }
  | { status: "cancelled" }
  | { status: "denied" }
  | { status: "unsupported" }
  | { status: "unavailable"; reason?: string };

export interface NativeBarcodeSupport {
  supported: boolean;
  imageDetectionSupported: boolean;
}

export interface TroposBarcodeScannerPlugin {
  isSupported(): Promise<NativeBarcodeSupport>;
  scan(options: { modes: NativeScanMode[] }): Promise<NativeBarcodeScanResult>;
  detectInImage(options: {
    base64: string;
  }): Promise<{ barcode: string | null }>;
}

let registered: TroposBarcodeScannerPlugin | null = null;
let missing = false;
let cachedSupport: NativeBarcodeSupport | null = null;

function nativePlugin(): TroposBarcodeScannerPlugin | null {
  if (missing || !isNativePlatform()) return null;
  registered ??= registerPlugin<TroposBarcodeScannerPlugin>(
    "TroposBarcodeScanner"
  );
  return registered;
}

function isUnimplementedError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  const msg = (err as { message?: string } | null)?.message ?? "";
  return code === "UNIMPLEMENTED" || /not implemented/i.test(msg);
}

/**
 * Checks whether native VisionKit live scanning and/or Vision still-image
 * barcode detection are available on this device. Cached per session.
 */
export async function getNativeBarcodeSupport(): Promise<NativeBarcodeSupport> {
  if (!isNativePlatform() || missing) {
    return { supported: false, imageDetectionSupported: false };
  }
  if (cachedSupport) return cachedSupport;
  const plugin = nativePlugin();
  if (!plugin) {
    return { supported: false, imageDetectionSupported: false };
  }
  try {
    const res = await plugin.isSupported();
    cachedSupport = {
      supported: Boolean(res?.supported),
      imageDetectionSupported: Boolean(res?.imageDetectionSupported),
    };
    return cachedSupport;
  } catch (err) {
    if (isUnimplementedError(err)) {
      missing = true;
    }
    return { supported: false, imageDetectionSupported: false };
  }
}

/** Convenience helper for live VisionKit barcode scanning support. */
export async function isNativeBarcodeScannerSupported(): Promise<boolean> {
  const support = await getNativeBarcodeSupport();
  return support.supported;
}

/**
 * Launches Apple VisionKit's native live barcode scanner sheet.
 * Returns `{ status: "unsupported" }` on web or older shells.
 *
 * `modes` are the camera's modes when the account has more than Barcode:
 * the screen shows them as the camera's own switch, and choosing another
 * answers `{ status: "switch", mode }`. A shell from before the switch
 * ignores them and shows Barcode alone.
 */
export async function scanBarcodeNative(
  options: { modes?: readonly NativeScanMode[] } = {}
): Promise<NativeBarcodeScanResult> {
  const plugin = nativePlugin();
  if (!plugin) return { status: "unsupported" };
  try {
    const res = await plugin.scan({ modes: [...(options.modes ?? [])] });
    if (!res || typeof res.status !== "string") {
      return { status: "unavailable" };
    }
    if (res.status === "scanned") {
      const code = String(res.barcode ?? "").trim();
      return code
        ? { status: "scanned", barcode: code, symbology: res.symbology }
        : { status: "cancelled" };
    }
    if (res.status === "switch") {
      /* Only a mode this camera has: anything else is read as Close. */
      return res.mode === "food" || res.mode === "label"
        ? { status: "switch", mode: res.mode }
        : { status: "cancelled" };
    }
    return res;
  } catch (err) {
    if (isUnimplementedError(err)) {
      missing = true;
      return { status: "unsupported" };
    }
    return {
      status: "unavailable",
      reason: err instanceof Error ? err.message : undefined,
    };
  }
}

/**
 * Decodes a barcode from a data URL or raw base64 string using Apple Vision.
 * Returns:
 * - `string`    when a barcode was decoded natively
 * - `null`      when Vision ran cleanly and found no barcode in the image
 * - `undefined` when native image detection is unavailable (caller should fall
 *               back to `@zxing/browser`)
 */
export async function detectBarcodeInImageNative(
  dataUrlOrBase64: string
): Promise<string | null | undefined> {
  const support = await getNativeBarcodeSupport();
  if (!support.imageDetectionSupported) return undefined;
  const plugin = nativePlugin();
  if (!plugin) return undefined;
  try {
    const res = await plugin.detectInImage({ base64: dataUrlOrBase64 });
    const code = typeof res?.barcode === "string" ? res.barcode.trim() : "";
    return code || null;
  } catch (err) {
    if (isUnimplementedError(err)) {
      missing = true;
    }
    return undefined;
  }
}

/** Test-only reset for cached plugin/support state. */
export function _resetNativeBarcodeScannerForTest(): void {
  registered = null;
  missing = false;
  cachedSupport = null;
}
