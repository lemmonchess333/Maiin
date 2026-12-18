/**
 * FoodCameraModal — native iOS VisionKit live barcode scanning & Vision photo decoding.
 *
 * Verifies that on a supported iPhone:
 * - Opening on Barcode uses Apple VisionKit directly without starting getUserMedia
 *   or importing `@zxing/browser`.
 * - A native scan feeds straight into `onBarcodeDetected`.
 * - Camera denial surfaces the existing Settings fallback.
 * - Cancelling VisionKit closes a barcode-only session or returns to the previous tab.
 * - Under VisionKit this sheet draws none of its own barcode screen (frame, hint,
 *   moving line, library, flip; a locked account's tabs), and its answer is
 *   never dropped or asked for twice when the sheet re-renders under it.
 * - A camera VisionKit cannot have closes the scanner with a reason, rather than
 *   falling back to the web reader's screen.
 * - Picking a barcode photo from the library uses Apple Vision without loading ZXing.
 * - Unsupported devices (Simulator / iOS 15) fall back cleanly to web ZXing.
 * - Apple's screen carries the camera's mode switch (not for a locked
 *   account), and a mode chosen there is the one the sheet moves to.
 * - The web reader's Type the number looks a checked number up as a scan.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  act,
} from "@testing-library/react";
import FoodCameraModal from "../FoodCameraModal";
import { toast } from "@/lib/toast";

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

  it("draws none of its own barcode screen under Apple's scanner", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock.mockImplementation(() => new Promise(() => {}));

    render(
      <FoodCameraModal {...baseProps()} photoLock={{ onUpgrade: vi.fn() }} />
    );

    await waitFor(() => expect(scanNativeMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("scan-frame-live")).not.toBeInTheDocument();
    expect(screen.queryByTestId("scan-hint")).not.toBeInTheDocument();
    expect(screen.queryByTestId("barcode-scan-line")).not.toBeInTheDocument();
    expect(screen.queryByTestId("camera-scrim")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Photo library")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Flip camera")).not.toBeInTheDocument();
    // A locked account has only Barcode: no tabs carrying locks.
    expect(
      screen.queryByRole("group", { name: "Scan mode" })
    ).not.toBeInTheDocument();
    // Nor the stage itself. Apple's screen has its own close; this
    // sheet's dark stage and X showed for a moment as Apple's slid away
    // (TestFlight build 33), so it opens over Food and closes back to it.
    expect(
      document.querySelector('[role="dialog"][aria-label="Food camera"]')
    ).not.toBeVisible();
  });

  it("stays out of sight while a code is looked up, and comes forward with an answer", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock
      .mockResolvedValueOnce({ status: "scanned", barcode: "5000159459228" })
      .mockImplementation(() => new Promise(() => {}));
    let answerLookup: (v: "unreachable" | undefined) => void = () => {};
    const p = baseProps();
    p.onBarcodeDetected.mockImplementation(
      () => new Promise((r) => (answerLookup = r))
    );
    const { rerender } = render(
      <FoodCameraModal {...p} initialTab="barcode" />
    );

    // The Food page says "Fetching nutrition…" under it meanwhile.
    await waitFor(() => expect(p.onBarcodeDetected).toHaveBeenCalledTimes(1));
    const stage = () =>
      document.querySelector('[role="dialog"][aria-label="Food camera"]');
    rerender(<FoodCameraModal {...p} initialTab="barcode" loading />);
    expect(stage()).not.toBeVisible();

    // No such product: the choice of Describe it or Type details.
    rerender(
      <FoodCameraModal
        {...p}
        initialTab="barcode"
        failure="barcode-not-found"
      />
    );
    expect(stage()).toBeVisible();

    // Can't reach the database: Scan again.
    rerender(<FoodCameraModal {...p} initialTab="barcode" />);
    expect(stage()).not.toBeVisible();
    await act(async () => answerLookup("unreachable"));
    expect(await screen.findByTestId("native-barcode-retry")).toBeVisible();
  });

  it("acts on Apple's answer once, however often the sheet re-renders under it", async () => {
    isSupportedMock.mockResolvedValue(true);
    let answer!: (v: unknown) => void;
    scanNativeMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );

    const p = baseProps();
    const { rerender } = render(
      <FoodCameraModal {...p} initialTab="barcode" />
    );
    await waitFor(() => expect(scanNativeMock).toHaveBeenCalledTimes(1));

    // Re-runs of the reader under the sheet (here the completion beat
    // coming and going) used to drop the answer and ask for a second
    // sheet, which iOS refuses: the old screen was left showing.
    rerender(<FoodCameraModal {...p} initialTab="barcode" locked />);
    rerender(<FoodCameraModal {...p} initialTab="barcode" />);
    await act(async () => {
      answer({ status: "cancelled" });
    });

    expect(scanNativeMock).toHaveBeenCalledTimes(1);
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });

  it("closes with a reason when the camera can't be had, instead of the web reader", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock.mockResolvedValue({
      status: "unavailable",
      reason: "scanner-unavailable",
    });

    const p = baseProps();
    render(<FoodCameraModal {...p} photoLock={{ onUpgrade: vi.fn() }} />);

    await waitFor(() => expect(p.onClose).toHaveBeenCalledTimes(1));
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t open the camera. Try again.",
      expect.anything()
    );
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(zxingDecodeVideoMock).not.toHaveBeenCalled();
  });

  it("goes back to the photo mode the person left when Apple's scanner closes", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock.mockResolvedValue({ status: "cancelled" });

    const p = baseProps();
    render(<FoodCameraModal {...p} initialTab="food" />);

    fireEvent.click(await screen.findByRole("button", { name: "Label" }));
    fireEvent.click(screen.getByRole("button", { name: "Barcode" }));

    await waitFor(() => expect(scanNativeMock).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Label" })).toHaveAttribute(
        "aria-pressed",
        "true"
      )
    );
    expect(p.onClose).not.toHaveBeenCalled();
  });

  it("offers Scan again, centred, when the lookup can't reach the database", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock
      .mockResolvedValueOnce({ status: "scanned", barcode: "5000159459228" })
      .mockImplementation(() => new Promise(() => {}));

    const p = baseProps();
    p.onBarcodeDetected.mockResolvedValue("unreachable");
    render(<FoodCameraModal {...p} initialTab="barcode" />);

    const retry = await screen.findByTestId("native-barcode-retry");
    expect(retry).toHaveTextContent("Couldn’t look up that barcode");
    expect(screen.queryByTestId("scan-frame-live")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Scan again" }));
    await waitFor(() => expect(scanNativeMock).toHaveBeenCalledTimes(2));
  });

  it("gives Apple's screen the camera's mode switch, except for a locked account", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock.mockImplementation(() => new Promise(() => {}));

    render(<FoodCameraModal {...baseProps()} initialTab="barcode" />);
    await waitFor(() =>
      expect(scanNativeMock).toHaveBeenCalledWith({
        modes: ["food", "barcode", "label"],
      })
    );
    cleanup();
    scanNativeMock.mockClear();

    render(
      <FoodCameraModal {...baseProps()} photoLock={{ onUpgrade: vi.fn() }} />
    );
    await waitFor(() => expect(scanNativeMock).toHaveBeenCalledWith({}));
  });

  it("moves to the mode chosen on Apple's switch, without closing", async () => {
    isSupportedMock.mockResolvedValue(true);
    scanNativeMock.mockResolvedValue({ status: "switch", mode: "label" });

    const p = baseProps();
    render(<FoodCameraModal {...p} initialTab="barcode" />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Label" })).toHaveAttribute(
        "aria-pressed",
        "true"
      )
    );
    expect(scanNativeMock).toHaveBeenCalledTimes(1);
    expect(p.onClose).not.toHaveBeenCalled();
  });
});

describe("FoodCameraModal — Type the number on the web reader", () => {
  beforeEach(() => {
    isNativeMock.mockReturnValue(false);
  });

  it("looks up a typed number as a read one, in the form a scan reads it", async () => {
    const p = baseProps();
    render(<FoodCameraModal {...p} initialTab="barcode" />);
    await waitFor(() => expect(zxingDecodeVideoMock).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Type the number" }));
    const field = await screen.findByRole("textbox", {
      name: "Barcode number",
    });
    expect(field).toHaveFocus();

    // One digit wrong: refused, with the reason, and nothing looked up.
    fireEvent.change(field, { target: { value: "036000291453" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    expect(field).toHaveAccessibleDescription(
      "That number doesn’t match a barcode. Check the digits."
    );
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(p.onBarcodeDetected).not.toHaveBeenCalled();

    // A UPC-A as printed: looked up as the EAN-13 a scan reads.
    fireEvent.change(field, { target: { value: "0 36000 29145 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    await waitFor(() =>
      expect(p.onBarcodeDetected).toHaveBeenCalledWith("0036000291452")
    );
    expect(
      screen.queryByTestId("barcode-number-entry")
    ).not.toBeInTheDocument();
  });

  it("pauses the reader under the box, and Cancel or Escape closes only the box", async () => {
    const p = baseProps();
    render(<FoodCameraModal {...p} initialTab="barcode" />);
    await waitFor(() => expect(zxingDecodeVideoMock).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Type the number" }));
    await screen.findByTestId("barcode-number-entry");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByTestId("barcode-number-entry")
    ).not.toBeInTheDocument();
    // The reader starts again once the box is gone.
    await waitFor(() => expect(zxingDecodeVideoMock).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole("button", { name: "Type the number" }));
    await screen.findByTestId("barcode-number-entry");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByTestId("barcode-number-entry")
      ).not.toBeInTheDocument()
    );
    expect(p.onClose).not.toHaveBeenCalled();
  });

  it("offers it only in Barcode mode", async () => {
    render(<FoodCameraModal {...baseProps()} initialTab="food" />);
    await screen.findByRole("button", { name: "Capture" });
    expect(
      screen.queryByRole("button", { name: "Type the number" })
    ).not.toBeInTheDocument();
  });
});
