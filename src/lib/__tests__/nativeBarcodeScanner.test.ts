import { describe, it, expect, vi, beforeEach } from "vitest";

const { registerPluginMock, isNativeMock } = vi.hoisted(() => ({
  registerPluginMock: vi.fn(),
  isNativeMock: vi.fn(() => false),
}));

vi.mock("@capacitor/core", () => ({
  registerPlugin: registerPluginMock,
}));

vi.mock("../platform", () => ({
  isNativePlatform: isNativeMock,
}));

import {
  _resetNativeBarcodeScannerForTest,
  detectBarcodeInImageNative,
  getNativeBarcodeSupport,
  isNativeBarcodeScannerSupported,
  scanBarcodeNative,
} from "../nativeBarcodeScanner";

describe("nativeBarcodeScanner", () => {
  beforeEach(() => {
    _resetNativeBarcodeScannerForTest();
    registerPluginMock.mockReset();
    isNativeMock.mockReset();
    isNativeMock.mockReturnValue(false);
  });

  it("reports unsupported on web without touching Capacitor", async () => {
    expect(await getNativeBarcodeSupport()).toEqual({
      supported: false,
      imageDetectionSupported: false,
    });
    expect(await isNativeBarcodeScannerSupported()).toBe(false);
    expect(await scanBarcodeNative()).toEqual({ status: "unsupported" });
    expect(
      await detectBarcodeInImageNative("data:image/jpeg;base64,abc")
    ).toBeUndefined();
    expect(registerPluginMock).not.toHaveBeenCalled();
  });

  it("caches native VisionKit support and delegates live scans on iPhone", async () => {
    isNativeMock.mockReturnValue(true);
    const plugin = {
      isSupported: vi.fn().mockResolvedValue({
        supported: true,
        imageDetectionSupported: true,
      }),
      scan: vi.fn().mockResolvedValue({
        status: "scanned",
        barcode: " 5000159459228 ",
        symbology: "VNBarcodeSymbologyEAN13",
      }),
      detectInImage: vi.fn().mockResolvedValue({ barcode: "5000159459228" }),
    };
    registerPluginMock.mockReturnValue(plugin);

    expect(await isNativeBarcodeScannerSupported()).toBe(true);
    expect(await isNativeBarcodeScannerSupported()).toBe(true);
    expect(plugin.isSupported).toHaveBeenCalledTimes(1);

    expect(await scanBarcodeNative()).toEqual({
      status: "scanned",
      barcode: "5000159459228",
      symbology: "VNBarcodeSymbologyEAN13",
    });

    expect(await detectBarcodeInImageNative("data:image/jpeg;base64,AAA")).toBe(
      "5000159459228"
    );
  });

  it("returns null from detectBarcodeInImageNative when Vision finds no barcode", async () => {
    isNativeMock.mockReturnValue(true);
    registerPluginMock.mockReturnValue({
      isSupported: vi.fn().mockResolvedValue({
        supported: false,
        imageDetectionSupported: true,
      }),
      scan: vi.fn(),
      detectInImage: vi.fn().mockResolvedValue({ barcode: null }),
    });

    expect(
      await detectBarcodeInImageNative("data:image/jpeg;base64,AAA")
    ).toBeNull();
  });

  it("remembers UNIMPLEMENTED on older native shells and falls back cleanly", async () => {
    isNativeMock.mockReturnValue(true);
    const unimplemented = Object.assign(new Error("Not implemented"), {
      code: "UNIMPLEMENTED",
    });
    const plugin = {
      isSupported: vi.fn().mockRejectedValue(unimplemented),
      scan: vi.fn().mockRejectedValue(unimplemented),
      detectInImage: vi.fn().mockRejectedValue(unimplemented),
    };
    registerPluginMock.mockReturnValue(plugin);

    expect(await isNativeBarcodeScannerSupported()).toBe(false);
    // Once marked missing, subsequent calls short-circuit without calling native.
    expect(await scanBarcodeNative()).toEqual({ status: "unsupported" });
    expect(plugin.scan).not.toHaveBeenCalled();
  });

  it("hands Apple's screen the camera's modes, and reads its switch to another", async () => {
    isNativeMock.mockReturnValue(true);
    const plugin = {
      isSupported: vi.fn(),
      scan: vi.fn().mockResolvedValue({ status: "switch", mode: "label" }),
      detectInImage: vi.fn(),
    };
    registerPluginMock.mockReturnValue(plugin);

    expect(
      await scanBarcodeNative({ modes: ["food", "barcode", "label"] })
    ).toEqual({ status: "switch", mode: "label" });
    expect(plugin.scan).toHaveBeenLastCalledWith({
      modes: ["food", "barcode", "label"],
    });

    // Barcode alone: no switch to show.
    await scanBarcodeNative();
    expect(plugin.scan).toHaveBeenLastCalledWith({ modes: [] });

    // A mode this camera does not have is read as Close.
    plugin.scan.mockResolvedValue({ status: "switch", mode: "video" });
    expect(await scanBarcodeNative()).toEqual({ status: "cancelled" });
  });

  it("takes a typed number as a read one", async () => {
    isNativeMock.mockReturnValue(true);
    registerPluginMock.mockReturnValue({
      isSupported: vi.fn(),
      scan: vi.fn().mockResolvedValue({
        status: "scanned",
        barcode: "0036000291452",
        symbology: "typed",
      }),
      detectInImage: vi.fn(),
    });

    expect(await scanBarcodeNative()).toEqual({
      status: "scanned",
      barcode: "0036000291452",
      symbology: "typed",
    });
  });
});
