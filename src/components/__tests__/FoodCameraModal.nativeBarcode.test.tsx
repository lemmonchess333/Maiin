/**
 * FoodCameraModal — native iOS VisionKit live barcode scanning & Vision photo decoding.
 *
 * Verifies that on a supported iPhone:
 * - Opening on Barcode uses Apple VisionKit directly without starting getUserMedia
 *   or importing `@zxing/browser`.
 * - A native scan feeds straight into `onBarcodeDetected`.
 * - Camera denial surfaces the existing Settings fallback.
 * - Cancelling VisionKit closes a barcode-only session or returns to the previous tab.
 * - Picking a barcode photo from the library uses Apple Vision without loading ZXing.
 * - Unsupported devices (Simulator / iOS 15) fall back cleanly to web ZXing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import FoodCameraModal from "../FoodCameraModal";

const {
  isNativeMock,
  isSupportedMock,
  scanNativeMock,
  detectImageNativeMock,
  zxingDecodeVideoMock,
  zxingDecodeImageMock,
} = vi.hoisted(() => ({
  isNativeMock: vi.fn(() => true),
  isSupportedMock: vi.fn(),
  scanNativeMock: vi.fn(),
  detectImageNativeMock: vi.fn(),
  zxingDecodeVideoMock: vi.fn((..._args: unknown[]) => new Promise(() => {})),
  zxingDecodeImageMock: vi.fn((..._args: unknown[]) => Promise.resolve(null)),
}));

vi.mock("@/lib/platform", () => ({
  isNativePlatform: isNativeMock,
}));

vi.mock("@/lib/nativeBarcodeScanner", () => ({
  isNativeBarcodeScannerSupported: isSupportedMock,
  scanBarcodeNative: scanNativeMock,
  detectBarcodeInImageNative: detectImageNativeMock,
}));

vi.mock("@zxing/browser", () => ({
  BrowserMultiFormatReader: class {
    decodeFromVideoElement(...args: unknown[]) {
      return zxingDecodeVideoMock(...args);
    }
    decodeFromImageUrl(...args: unknown[]) {
      return zxingDecodeImageMock(...args);
    }
  },
}));

vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/backDismiss", () => ({ useBackDismiss: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: { hasUsedTrial: false } }),
}));
vi.mock("@/lib/imageEncode", () => ({
  blobToDataUrl: vi.fn().mockResolvedValue("data:image/jpeg;base64,BARCODE"),
  encodeJpeg: vi.fn(),
}));

const stream = { getTracks: () => [{ stop: vi.fn() }] };

beforeEach(() => {
  isNativeMock.mockReturnValue(true);
  isSupportedMock.mockReset();
  scanNativeMock.mockReset();
  detectImageNativeMock.mockReset();
  zxingDecodeVideoMock.mockClear();
  zxingDecodeImageMock.mockClear();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue(stream),
      enumerateDevices: vi.fn().mockResolvedValue([]),
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const baseProps = () => ({
  open: true,
  onClose: vi.fn(),
  onCaptureBase64: vi.fn().mockResolvedValue(undefined),
  onBarcodeDetected: vi.fn().mockResolvedValue(undefined),
  loading: false,
  onRequestTypedInput: vi.fn(),
});

describe("FoodCameraModal — native iOS VisionKit barcode scanner", () => {
  it("runs native VisionKit without starting getUserMedia or loading ZXing when opened on Barcode", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock.mockResolvedValue({
      status: "scanned",
      barcode: "5000159459228",
    });

    const p = baseProps();
    render(<FoodCameraModal {...p} initialTab="barcode" />);

    await waitFor(() =>
      expect(p.onBarcodeDetected).toHaveBeenCalledWith("5000159459228")
    );
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(zxingDecodeVideoMock).not.toHaveBeenCalled();
  });

  it("shows the denied-camera fallback when native VisionKit reports permission denied", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock.mockResolvedValue({ status: "denied" });

    render(<FoodCameraModal {...baseProps()} initialTab="barcode" />);

    expect(await screen.findByText("Camera access needed")).toBeInTheDocument();
    expect(
      screen.getByText(/allow the camera for Tropos in Settings/i)
    ).toBeInTheDocument();
  });

  it("closes the modal when cancelling VisionKit in a barcode-first session", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock.mockResolvedValue({ status: "cancelled" });

    const p = baseProps();
    render(<FoodCameraModal {...p} initialTab="barcode" />);

    await waitFor(() => expect(p.onClose).toHaveBeenCalledTimes(1));
  });

  it("falls back to web getUserMedia + ZXing on unsupported iOS hardware (Simulator / iOS 15)", async () => {
    isSupportedMock.mockResolvedValue(false);

    render(<FoodCameraModal {...baseProps()} initialTab="barcode" />);

    await waitFor(() => expect(zxingDecodeVideoMock).toHaveBeenCalledTimes(1));
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
    expect(scanNativeMock).not.toHaveBeenCalled();
  });

  it("uses native Apple Vision for uploaded barcode photos without touching ZXing", async () => {
    isSupportedMock.mockResolvedValue(false);
    detectImageNativeMock.mockResolvedValue("0049000042566");

    const p = baseProps();
    render(<FoodCameraModal {...p} initialTab="barcode" />);

    const input = screen.getByLabelText("Upload food photo");
    const file = new File(["img"], "pack.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(p.onBarcodeDetected).toHaveBeenCalledWith("0049000042566")
    );
    expect(detectImageNativeMock).toHaveBeenCalledWith(
      "data:image/jpeg;base64,BARCODE"
    );
    expect(zxingDecodeImageMock).not.toHaveBeenCalled();
  });
});
