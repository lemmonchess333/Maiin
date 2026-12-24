/**
 * FoodCameraModal — the day's AI reads are used. A photo taken then was
 * refused after the wait, so the scanner opens on Barcode, which needs no
 * read, and the photo tabs say why there is no shutter. Same harness as the
 * AI-off suite.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import FoodCameraModal from "../FoodCameraModal";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/backDismiss", () => ({ useBackDismiss: vi.fn() }));
vi.mock("@zxing/browser", () => ({
  BrowserMultiFormatReader: class {
    decodeFromVideoElement() {
      return new Promise(() => {});
    }
  },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: { hasUsedTrial: true } }),
}));

const props = {
  open: true,
  onClose: vi.fn(),
  onCaptureBase64: vi.fn().mockResolvedValue(undefined),
  onBarcodeDetected: vi.fn().mockResolvedValue(undefined),
  loading: false,
  onRequestTypedInput: vi.fn(),
};
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockReturnValue(new Promise(() => {})),
      enumerateDevices: vi.fn().mockResolvedValue([]),
    },
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("opens on Barcode", () => {
  render(<FoodCameraModal {...props} noReadsLeft />);
  expect(button("Barcode")).toHaveAttribute("aria-pressed", "true");
});

it.each(["Meal", "Label"])(
  "the %s tab says so, with no shutter and no photo library",
  async (name) => {
    render(<FoodCameraModal {...props} noReadsLeft />);
    fireEvent.click(button(name));
    expect(await screen.findByText("No AI reads left today")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Capture" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Photo library" })).toBeNull();
    fireEvent.click(button("Type it instead"));
    expect(props.onRequestTypedInput).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Scan a barcode"));
    await waitFor(() =>
      expect(button("Barcode")).toHaveAttribute("aria-pressed", "true")
    );
  }
);

it("a refused photo offers the barcode, not another photo", async () => {
  const onScanRetry = vi.fn();
  render(
    <FoodCameraModal {...props} failure="limit" onScanRetry={onScanRetry} />
  );
  expect(screen.queryByRole("button", { name: "Retake photo" })).toBeNull();
  fireEvent.click(button("Scan a barcode"));
  expect(onScanRetry).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(button("Barcode")).toHaveAttribute("aria-pressed", "true")
  );
});
