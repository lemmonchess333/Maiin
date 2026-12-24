/**
 * FoodCameraModal — the analysis-in-flight scan treatment.
 *
 * History, because two real bugs live under this file:
 *
 * 1. The modal is `fixed inset-0` and opaque, and `FoodAnalyzer` only
 *    closes it AFTER `await analyzeFood(...)` — so the modal covers the
 *    screen for the whole Gemini round-trip. For as long as the scan
 *    feature existed, NOTHING rendered during that wait: the user
 *    watched a live camera feed with dead buttons, which reads as a
 *    freeze. (FoodAnalyzer's own spinner sat on the page underneath.)
 * 2. The camera-BLOCKED fallback surface still offers photo-library
 *    upload, and the first fix rendered the overlay only in the main
 *    return — re-creating the freeze for exactly the users most likely
 *    to hit it: anyone who denied camera permission and logs from the
 *    library every time. The overlay is now hoisted into both returns,
 *    and the blocked-branch test here is what keeps it that way.
 *
 * The treatment itself: captured photo as the hero, reticle corners,
 * one thin laser sweep (transform-only, the one ambient loop on the
 * surface — it REPLACED the spinner), and staged copy that advances
 * and HOLDS on the last line rather than wrapping.
 *
 * The camera is stubbed PENDING (never resolves) for main-branch tests
 * so the surface stays on the camera return; the blocked test rejects
 * it instead. Photos are armed through the real library input +
 * FileReader — no camera needed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { restoreRealTimers } from "@/test/fakeTimers";
import {
  render,
  renderHook,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import FoodCameraModal from "../FoodCameraModal";
import {
  useScanStages,
  SCAN_STAGES_FOOD,
  SCAN_STAGES_LABEL,
} from "@/hooks/useScanStages";
import { haptic } from "@/lib/haptic";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/backDismiss", () => ({ useBackDismiss: vi.fn() }));
vi.mock("@/lib/imageEncode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/imageEncode")>()),
  /* jsdom has no canvas: a picked photo's resize (encodeJpeg) is stubbed
     at its own boundary, and what it hands back is a JPEG-typed Blob the
     real reader turns into the data URL. */
  encodeJpeg: vi.fn(async () => ({
    blob: new Blob(["jpeg"], { type: "image/jpeg" }),
    width: 1280,
    height: 960,
  })),
}));

const realMatchMedia = window.matchMedia;

function stubCamera(behaviour: "pending" | "denied") {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia:
        behaviour === "pending"
          ? vi.fn().mockReturnValue(new Promise(() => {}))
          : vi.fn().mockRejectedValue(new Error("denied")),
      enumerateDevices: vi.fn().mockResolvedValue([]),
    },
  });
}

function stubReducedMotion(reduced: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: reduced && q.includes("prefers-reduced-motion"),
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => stubCamera("pending"));

afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.clearAllMocks();
});

const props = {
  open: true,
  onClose: vi.fn(),
  onCaptureBase64: vi.fn().mockResolvedValue(undefined),
  onBarcodeDetected: vi.fn().mockResolvedValue(undefined),
};

/** Arm a captured frame through the real library input + FileReader. */
async function armPhoto() {
  const file = new File(["not-really-a-jpeg"], "meal.jpg", {
    type: "image/jpeg",
  });
  const input = screen.getByLabelText("Upload food photo");
  fireEvent.change(input, { target: { files: [file] } });
  return await screen.findByTestId("scan-frame");
}

describe("FoodCameraModal — analysis in flight", () => {
  it("always says SOMETHING while loading, even with no captured frame", () => {
    // Barcode lookups reach this overlay with no photo — the fallback
    // is the plain labelled row, never a reticle over nothing.
    render(<FoodCameraModal {...props} loading />);
    // The persistent sr-only status region carries the announcement
    // (a region inserted WITH its label announces nothing on most
    // SR/browser pairs — so the region is always mounted and its
    // content change is the announcement).
    expect(screen.getByTestId("scan-live-status").textContent).toBe(
      "Analysing food"
    );
    expect(screen.getByText(/fetching nutrition/i)).toBeTruthy();
    expect(screen.queryByTestId("scan-frame")).toBeNull();
  });

  it("is silent when idle — the overlay is not always-on", () => {
    render(<FoodCameraModal {...props} loading={false} />);
    // The persistent live regions stay mounted (that is what makes
    // them announce) but hold NO text when idle.
    expect(screen.getByTestId("scan-live-status").textContent).toBe("");
    expect(screen.getByTestId("scan-live-alert").textContent).toBe("");
    expect(screen.queryAllByTestId("scan-corner").length).toBe(0);
  });

  it("scans the captured photo: frame, four corners, one laser, staged copy", async () => {
    render(<FoodCameraModal {...props} loading />);
    await armPhoto();
    expect(screen.getAllByTestId("scan-corner").length).toBe(4);
    expect(screen.getByTestId("scan-laser")).toBeTruthy();
    expect(screen.getByText(SCAN_STAGES_FOOD[0])).toBeTruthy();
    // The laser replaced the spinner — one motion on the surface.
    expect(screen.queryByText(/fetching nutrition/i)).toBeNull();
  });

  it("label mode gets label copy — a nutrition label is not a plate", async () => {
    // Tab is chosen BEFORE the shutter in the real flow — and the
    // chrome is inert under the overlay, so it must be here too.
    const { rerender } = render(<FoodCameraModal {...props} loading={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Label" }));
    rerender(<FoodCameraModal {...props} loading />);
    await armPhoto();
    expect(screen.getByText(SCAN_STAGES_LABEL[0])).toBeTruthy();
  });

  it("reduced motion keeps the frame and copy but drops the laser", async () => {
    stubReducedMotion(true);
    render(<FoodCameraModal {...props} loading />);
    await armPhoto();
    expect(screen.getAllByTestId("scan-corner").length).toBe(4);
    expect(screen.queryByTestId("scan-laser")).toBeNull();
    expect(screen.getByText(SCAN_STAGES_FOOD[0])).toBeTruthy();
  });

  it("camera-BLOCKED users get the same treatment from library upload", async () => {
    // The second freeze-bug: the blocked fallback offers library upload
    // but only the main return carried the overlay. This is the pin
    // that keeps the overlay in both.
    stubCamera("denied");
    render(<FoodCameraModal {...props} loading />);
    await screen.findByText(/camera access needed|camera unavailable/i);
    await armPhoto();
    expect(screen.getAllByTestId("scan-corner").length).toBe(4);
  });

  it("the photo floods the room — ambient backdrop behind the frame", async () => {
    // A blurred copy of the user's own photo sits behind the scan frame
    // so the wait is lit by the meal, not parked on flat black. STATIC
    // blur is the sanctioned recipe (BodyMapGlow: a blurred layer may
    // exist, a filter must never animate) — the pin asserts the filter
    // is present as an inline STYLE, i.e. set once, not driven.
    render(<FoodCameraModal {...props} loading />);
    await armPhoto();
    const backdrop = screen.getByTestId("scan-backdrop");
    const img = backdrop.querySelector("img");
    expect(img).toBeTruthy();
    expect(img!.style.filter).toContain("blur(");
  });

  it("no photo, no backdrop — nothing to flood the room with", () => {
    // The barcode/no-frame fallback keeps the plain dark surface. A
    // backdrop rendered unconditionally would flash a STALE previous
    // meal behind barcode lookups.
    render(<FoodCameraModal {...props} loading />);
    expect(screen.queryByTestId("scan-backdrop")).toBeNull();
  });

  it("the library button taps back like every other control here", () => {
    // It was the one silent button in the capture row — shutter, flip,
    // and tabs all haptic.
    render(<FoodCameraModal {...props} loading={false} />);
    fireEvent.click(screen.getByLabelText("Photo library"));
    expect(vi.mocked(haptic)).toHaveBeenCalledWith("light");
  });
});

describe("useScanStages", () => {
  it("advances through the stages and HOLDS on the last", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useScanStages(true, SCAN_STAGES_FOOD));
    expect(result.current).toBe(SCAN_STAGES_FOOD[0]);
    act(() => vi.advanceTimersByTime(1300));
    expect(result.current).toBe(SCAN_STAGES_FOOD[1]);
    // Nine more intervals = 10 total. A wrap-around implementation
    // lands at 10 % 4 = index 2, NOT the last line — so this assertion
    // is what makes "holds, never wraps" a real claim.
    act(() => vi.advanceTimersByTime(1300 * 9));
    expect(result.current).toBe(SCAN_STAGES_FOOD[SCAN_STAGES_FOOD.length - 1]);
  });

  it("restarts from the first line when a new analysis begins", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ active }) => useScanStages(active, SCAN_STAGES_FOOD),
      { initialProps: { active: true } }
    );
    act(() => vi.advanceTimersByTime(1300 * 2));
    expect(result.current).toBe(SCAN_STAGES_FOOD[2]);
    rerender({ active: false });
    rerender({ active: true });
    expect(result.current).toBe(SCAN_STAGES_FOOD[0]);
    // ...and the clock restarted too, not just the label.
    act(() => vi.advanceTimersByTime(1300));
    expect(result.current).toBe(SCAN_STAGES_FOOD[1]);
  });
});

describe("FoodCameraModal — the completion beat", () => {
  it("locked resolves the scan: overlay stays, laser stops, Done shows", async () => {
    // The parent holds `locked` for ~420ms after a usable result so the
    // scan visibly resolves instead of hard-cutting to the result card.
    // Loading is FALSE by then — the overlay must stay up on `locked`
    // alone, or the beat renders nothing at all.
    render(<FoodCameraModal {...props} loading={false} locked />);
    await armPhoto();
    expect(screen.getAllByTestId("scan-corner").length).toBe(4);
    expect(screen.queryByTestId("scan-laser")).toBeNull();
    // "Done" also lives in the sr-only status region, so scope the
    // visible assertion to the scan surface.
    expect(screen.getAllByText("Done").length).toBeGreaterThan(0);
    expect(screen.getByTestId("scan-live-status").textContent).toBe("Done");
    // The check is DRAWN (motion.path), not a static glyph — the pin is
    // on the svg path so swapping back to the lucide icon fails here.
    expect(screen.getByTestId("scan-check")).toBeTruthy();
  });

  it("never claims Done while still analysing", async () => {
    render(<FoodCameraModal {...props} loading />);
    await armPhoto();
    expect(screen.queryByText("Done")).toBeNull();
    expect(screen.queryByTestId("scan-check")).toBeNull();
    expect(screen.getByTestId("scan-laser")).toBeTruthy();
  });

  it("the laser carries the reading-mesh window", async () => {
    render(<FoodCameraModal {...props} loading />);
    await armPhoto();
    expect(
      screen
        .getByTestId("scan-laser")
        .innerHTML.includes("repeating-linear-gradient")
    ).toBe(true);
  });
});

describe("FoodCameraModal — the failure beat", () => {
  /* Pre-beat, every failure closed the modal silently mid-sweep:
     the hook returns null instead of throwing, `usable` came back
     false, and the close ran unconditionally — so the scan
     evaporated and the user was dumped on a page-level card. These
     pins keep every failure resolving IN PLACE, where the user is
     already looking, with the next move one tap away. */

  it("no-food resolves the scan in place: honest copy, actions, no laser, neutral corners", async () => {
    render(
      <FoodCameraModal
        {...props}
        loading={false}
        failure="no-food"
        onScanRetry={vi.fn()}
        onRequestTypedInput={vi.fn()}
      />
    );
    await armPhoto();
    // `loading` is FALSE — the overlay must stand on `failure` alone.
    expect(screen.getByTestId("scan-failure").textContent).toContain(
      "No food detected"
    );
    expect(screen.getByText("Retake photo")).toBeTruthy();
    expect(screen.getByText("Type it instead")).toBeTruthy();
    // The scan has ENDED: no sweep…
    expect(screen.queryByTestId("scan-laser")).toBeNull();
    // …and the corners settle to neutral — orange is the "reading"
    // register and must not hold over a failure verdict.
    const corners = screen.getAllByTestId("scan-corner");
    expect(corners.length).toBe(4);
    for (const c of corners) expect(c.style.borderColor).toBe("");
    // Announced via the persistent alert region — its content
    // CHANGING is the announcement contract that works.
    expect(screen.getByTestId("scan-live-alert").textContent).toContain(
      "No food detected"
    );
  });

  it("error and offline get their own honest lines", async () => {
    // Scoped to the visible failure block: the sr-only alert region
    // carries the same words (deliberately — that IS the screen-reader
    // announcement), so an unscoped text query matches twice.
    const failureText = () =>
      screen.getByTestId("scan-failure").textContent ?? "";
    const { unmount } = render(
      <FoodCameraModal {...props} loading={false} failure="error" />
    );
    expect(failureText()).toContain("Couldn’t read this one");
    unmount();
    render(<FoodCameraModal {...props} loading={false} failure="offline" />);
    expect(failureText()).toContain("You’re offline");
    expect(failureText()).toContain("Scanning needs a connection");
  });

  it("offline leads with Type it instead — retaking can't fix no connection", async () => {
    // The primary slot goes to the action that can actually succeed:
    // typing works fully offline (local NL parser + queue-routed
    // write); retaking lands on the same pre-empt again.
    render(
      <FoodCameraModal
        {...props}
        loading={false}
        failure="offline"
        onRequestTypedInput={vi.fn()}
      />
    );
    const buttons = screen
      .getByTestId("scan-failure")
      .querySelectorAll("button");
    expect(buttons[0].textContent).toContain("Type it instead");
    expect(buttons[1].textContent).toContain("Retake photo");
    // …while every other failure keeps Retake primary.
    cleanup();
    render(
      <FoodCameraModal
        {...props}
        loading={false}
        failure="no-food"
        onRequestTypedInput={vi.fn()}
      />
    );
    const noFoodButtons = screen
      .getByTestId("scan-failure")
      .querySelectorAll("button");
    expect(noFoodButtons[0].textContent).toContain("Retake photo");
  });

  it("label mode fails in label words — a nutrition panel is not a plate", async () => {
    render(<FoodCameraModal {...props} loading={false} failure="no-food" />);
    fireEvent.click(screen.getByRole("button", { name: "Label" }));
    const failureText = screen.getByTestId("scan-failure").textContent ?? "";
    expect(failureText).toContain("Couldn’t read the label");
    expect(failureText).not.toContain("No food detected");
  });

  it("failure with no held frame still offers the full recovery, never the spinner row", () => {
    // Defensive branch: recovery must not depend on which branch the
    // user came in through.
    render(<FoodCameraModal {...props} loading={false} failure="error" />);
    expect(screen.getByTestId("scan-failure").textContent).toContain(
      "Couldn’t read this one"
    );
    expect(screen.getByText("Retake photo")).toBeTruthy();
    expect(screen.queryByText(/fetching nutrition/i)).toBeNull();
  });

  it("Retake drops the held frame and hands control back to the parent", async () => {
    const onScanRetry = vi.fn();
    render(
      <FoodCameraModal
        {...props}
        loading={false}
        failure="no-food"
        onScanRetry={onScanRetry}
      />
    );
    await armPhoto();
    fireEvent.click(screen.getByText("Retake photo"));
    expect(onScanRetry).toHaveBeenCalledTimes(1);
    // The frame is gone — the surface is ready for another go the
    // moment the parent clears `failure`.
    expect(screen.queryByTestId("scan-frame")).toBeNull();
  });

  it("Type it instead fires the typed-input handoff", async () => {
    const onRequestTypedInput = vi.fn();
    render(
      <FoodCameraModal
        {...props}
        loading={false}
        failure="no-food"
        onRequestTypedInput={onRequestTypedInput}
      />
    );
    await armPhoto();
    fireEvent.click(screen.getByText("Type it instead"));
    expect(onRequestTypedInput).toHaveBeenCalledTimes(1);
  });

  it("no typed-input handler, no dangling button", async () => {
    render(<FoodCameraModal {...props} loading={false} failure="no-food" />);
    await armPhoto();
    expect(screen.getByText("Retake photo")).toBeTruthy();
    expect(screen.queryByText("Type it instead")).toBeNull();
  });

  it("an error failure shows the SPECIFIC reason, not a generic connection line", () => {
    // A rate-limited user told to "try again" is told to retry a
    // window that is still closed. The server's own copy wins.
    render(
      <FoodCameraModal
        {...props}
        loading={false}
        failure="error"
        failureDetail="Rate limit reached. Wait a few minutes before analysing more food."
      />
    );
    const failureText = screen.getByTestId("scan-failure").textContent ?? "";
    expect(failureText).toContain(
      "Rate limit reached. Wait a few minutes before analysing more food."
    );
    expect(failureText).not.toContain("Might be the connection");
  });

  it("with the day's reads used, says so and offers typing first", async () => {
    // Another photo cannot work until the reads come back, so Retake is
    // not the button to lead with. Nothing here offers Pro: a Pro account
    // is the only one that can run out.
    render(
      <FoodCameraModal
        {...props}
        loading={false}
        failure="limit"
        failureDetail={`You’ve used today’s ${DAILY_AI_LIMITS.pro} AI reads. They come back at 01:00.`}
        onRequestTypedInput={vi.fn()}
      />
    );
    await armPhoto();
    const beat = screen.getByTestId("scan-failure");
    expect(beat).toHaveTextContent(
      `You’ve used today’s ${DAILY_AI_LIMITS.pro} AI reads. They come back at 01:00. Typing it in still works.`
    );
    expect(beat).not.toHaveTextContent(/upgrade|pro\b/i);
    expect(beat.querySelectorAll("button")[0]).toHaveTextContent(
      "Type it instead"
    );
  });

  it("falls back to the generic line when no reason came back", () => {
    render(<FoodCameraModal {...props} loading={false} failure="error" />);
    expect(screen.getByTestId("scan-failure").textContent).toContain(
      "Might be the connection"
    );
  });

  it("the recovery buttons clear AA contrast — the way out must be readable", async () => {
    // #D9884E under white is ~2.8:1. The AA fill step (bg-nutrition-fill,
    // #B45309, 5.02:1) exists precisely because the identity orange keeps
    // leaking under white text, and this is the one surface where reading
    // the button IS the way out.
    render(
      <FoodCameraModal
        {...props}
        loading={false}
        failure="no-food"
        onRequestTypedInput={vi.fn()}
      />
    );
    await armPhoto();
    const primary = screen
      .getByTestId("scan-failure")
      .querySelectorAll("button")[0];
    expect(primary.className).toContain("bg-nutrition-fill");
    // …and never the raw identity orange as an inline style.
    expect(primary.getAttribute("style")).toBeNull();
  });
});

describe("FoodCameraModal — the chrome underneath", () => {
  it("camera controls go inert while the overlay is up — no blind capture", async () => {
    // The overlay is visually opaque but the chrome under it stayed
    // focusable: a keyboard/SR user could Tab onto an invisible
    // shutter and fire a blind capture, or flip the tab and change
    // the failure copy mid-verdict.
    render(<FoodCameraModal {...props} loading={false} failure="no-food" />);
    await armPhoto();
    expect(screen.getByTestId("camera-chrome").hasAttribute("inert")).toBe(
      true
    );
  });

  it("…and is live again once the scan surface is gone", () => {
    render(<FoodCameraModal {...props} loading={false} />);
    expect(screen.getByTestId("camera-chrome").hasAttribute("inert")).toBe(
      false
    );
  });

  it("the blocked branch's own recovery buttons go inert too", async () => {
    // This is the branch where library upload actually happens, so
    // it is the one most likely to have controls exposed under a
    // live overlay.
    stubCamera("denied");
    render(<FoodCameraModal {...props} loading />);
    await screen.findByText(/camera access needed|camera unavailable/i);
    expect(screen.getByTestId("blocked-chrome").hasAttribute("inert")).toBe(
      true
    );
  });

  it("the shutter waits for a LIVE stream — no black-frame scans", () => {
    // cameraState stays `idle` while getUserMedia is pending (stubbed
    // never-resolving here, which is also the real permission-prompt
    // case). drawImage of a stream-less video yields a black JPEG that
    // burns a real scan on a guaranteed "No food detected".
    render(<FoodCameraModal {...props} loading={false} />);
    expect(screen.getByLabelText("Capture")).toBeDisabled();
  });
});

describe("FoodCameraModal — the escape hatch", () => {
  it("Close stays live during analysis", async () => {
    // iOS has no hardware back and no Escape key — the X is the only
    // way out of a slow scan. This is the behavioural half of the
    // guard: the button must never be disabled while loading.
    const onClose = vi.fn();
    render(<FoodCameraModal {...props} onClose={onClose} loading />);
    await armPhoto();
    fireEvent.click(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the top bar rides ABOVE the analysis overlay (z-30 over z-20)", async () => {
    // The structural half. jsdom cannot hit-test stacking contexts,
    // so this pins the class relationship the fix consists of: the
    // close control's bar must carry a HIGHER z-class than the
    // overlay, or on real devices the overlay swallows every tap.
    // Pre-fix the bar sat at z-10 under the z-20 overlay.
    render(<FoodCameraModal {...props} loading />);
    await armPhoto();
    const bar = screen.getByLabelText("Close").closest(".z-30");
    expect(bar).not.toBeNull();
  });
});
