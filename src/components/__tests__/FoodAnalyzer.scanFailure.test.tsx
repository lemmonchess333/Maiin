/**
 * FoodAnalyzer — the scan outcome state machine.
 *
 * The routing under test exists because of a silent-failure bug:
 * `useFoodAnalysis.analyzeFood` NEVER throws — it catches internally
 * and returns null — so the old try/catch + toast around it was dead
 * code, and `setCameraOpen(false)` ran unconditionally. Every failure
 * (request error AND "photographed the dog") therefore closed the
 * modal silently mid-sweep. The machine now resolves every outcome
 * visibly:
 *
 *   usable result → close to the result card (locked beat when motion)
 *   request null  → failure "error", modal STAYS open
 *   nothing identifiable → failure "no-food", modal stays open
 *   offline       → failure "offline" BEFORE any request is made
 *
 * The camera modal is stubbed to a prop probe: this suite is about
 * what the parent decides, not what the modal draws (the modal has
 * its own suite).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  act,
} from "@testing-library/react";

const analyzeFoodMock = vi.fn();
/* The modal's barcode handler, as the analyzer last passed it, so a test
   can read what a lookup answers. */
const probe = vi.hoisted(() => ({
  lookUp: null as null | ((raw: string) => Promise<unknown>),
}));

vi.mock("@/hooks/useFoodAnalysis", () => ({
  useFoodAnalysis: () => ({
    analyzeFood: analyzeFoodMock,
    analyzeFoodText: vi.fn(),
    loading: false,
    error: null,
    result: null,
    reset: vi.fn(),
  }),
}));

vi.mock("@/components/FoodCameraModal", () => ({
  default: (props: {
    open: boolean;
    loading: boolean;
    failure?: string | null;
    failureDetail?: string | null;
    onCaptureBase64: (b64: string, mode: string) => Promise<void>;
    onBarcodeDetected: (raw: string) => Promise<unknown>;
    onScanRetry?: () => void;
    onClose: () => void;
  }) => {
    probe.lookUp = props.onBarcodeDetected;
    return (
      <div
        data-testid="stub-modal"
        data-open={String(props.open)}
        data-failure={props.failure ?? ""}
        data-detail={props.failureDetail ?? ""}
      >
        <button onClick={() => void props.onCaptureBase64("QUJD", "food")}>
          stub-capture
        </button>
        <button onClick={() => void props.onBarcodeDetected("5000112637922")}>
          stub-barcode
        </button>
        <button onClick={() => props.onScanRetry?.()}>stub-retry</button>
        <button onClick={() => props.onClose()}>stub-close</button>
      </div>
    );
  },
}));

/* Reduced motion TRUE: the success path's 420ms locked beat is
   skipped, so "usable → camera closes" needs no timer choreography.
   The beat itself is pinned in the modal's own suite. */
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => true,
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/firestoreWrite", () => ({ setDocGuarded: vi.fn() }));
vi.mock("@/lib/foodPhotoStore", () => ({
  saveFoodPhoto: vi.fn(async () => true),
}));
vi.mock("@/hooks/useFoodPhotoUrls", () => ({
  invalidateFoodPhotoCache: vi.fn(),
  useFoodPhotoUrls: () => ({}),
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "u-scan" }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock("@/lib/sharePhoto", () => ({
  isPhotoShareSupported: () => false,
  sharePhotoToLibrary: vi.fn(),
}));
vi.mock("@/hooks/useFoodFavourites", () => ({
  useFoodFavourites: () => ({ addFavourite: vi.fn() }),
}));

import FoodAnalyzer from "../FoodAnalyzer";
import { AI_ALLOWED } from "@/test/aiConsentFixtures";

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => value,
  });
}

const modal = () => screen.getByTestId("stub-modal");

async function openAndCapture() {
  render(<FoodAnalyzer date="2026-08-18" aiConsent={AI_ALLOWED} />);
  // The analyzer auto-opens the camera after a 150ms mount delay.
  await waitFor(() => expect(modal().dataset.open).toBe("true"));
  fireEvent.click(screen.getByText("stub-capture"));
}

beforeEach(() => setOnline(true));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  setOnline(true);
});

describe("FoodAnalyzer — scan outcome routing", () => {
  it("request failure → failure beat 'error', modal stays open", async () => {
    analyzeFoodMock.mockResolvedValue({
      data: null,
      errorMessage:
        "Rate limit reached. Wait a few minutes before analysing more food.",
    });
    await openAndCapture();
    await waitFor(() => expect(modal().dataset.failure).toBe("error"));
    expect(modal().dataset.open).toBe("true");
    // The SPECIFIC reason travels with the failure — a rate-limited
    // user must read "wait a moment", never a generic "try again"
    // pointed at a closed window.
    expect(modal().dataset.detail).toBe(
      "Rate limit reached. Wait a few minutes before analysing more food."
    );
  });

  it("the day's reads used → failure beat 'limit', with when they come back", async () => {
    analyzeFoodMock.mockResolvedValue({
      data: null,
      errorMessage: `You’ve used today’s ${DAILY_AI_LIMITS.pro} AI reads. They come back at 01:00.`,
      limitReached: true,
    });
    await openAndCapture();
    await waitFor(() => expect(modal().dataset.failure).toBe("limit"));
    expect(modal().dataset.detail).toBe(
      `You’ve used today’s ${DAILY_AI_LIMITS.pro} AI reads. They come back at 01:00.`
    );
  });

  it("a no-food verdict carries no error detail — the copy is the verdict", async () => {
    analyzeFoodMock.mockResolvedValue({
      data: {
        foodName: "No food detected",
        items: [],
        totalCalories: 0,
        totalProtein: 0,
        totalCarbs: 0,
        totalFat: 0,
        confidence: "high",
      },
      errorMessage: null,
    });
    await openAndCapture();
    await waitFor(() => expect(modal().dataset.failure).toBe("no-food"));
    expect(modal().dataset.detail).toBe("");
  });

  it("barcode lookup offline pre-empts with honest copy, no raw 'Failed to fetch'", async () => {
    setOnline(false);
    const { toast } = await import("@/lib/toast");
    render(<FoodAnalyzer date="2026-08-18" aiConsent={AI_ALLOWED} />);
    await waitFor(() => expect(modal().dataset.open).toBe("true"));
    fireEvent.click(screen.getByText("stub-barcode"));
    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
        "You’re offline. Barcode lookup needs a connection.",
        expect.anything()
      )
    );
  });

  it("nothing identifiable → failure beat 'no-food', modal stays open", async () => {
    // The "photographed my parents" case: the AI answers, but every
    // item is a generic fallback the name filter drops.
    analyzeFoodMock.mockResolvedValue({
      data: {
        foodName: "No food detected",
        items: [
          {
            name: "Unidentifiable",
            portionSize: "",
            calories: 0,
            protein: 0,
            carbs: 0,
            fat: 0,
          },
        ],
        totalCalories: 0,
        totalProtein: 0,
        totalCarbs: 0,
        totalFat: 0,
        confidence: "high",
      },
      errorMessage: null,
    });
    await openAndCapture();
    await waitFor(() => expect(modal().dataset.failure).toBe("no-food"));
    expect(modal().dataset.open).toBe("true");
  });

  it("usable result → modal closes, no failure", async () => {
    analyzeFoodMock.mockResolvedValue({
      data: {
        foodName: "Chicken and rice",
        items: [
          {
            name: "Chicken breast",
            portionSize: "150g",
            calories: 240,
            protein: 45,
            carbs: 0,
            fat: 5,
          },
        ],
        totalCalories: 240,
        totalProtein: 45,
        totalCarbs: 0,
        totalFat: 5,
        confidence: "high",
      },
      errorMessage: null,
    });
    await openAndCapture();
    await waitFor(() => expect(modal().dataset.open).toBe("false"));
    expect(modal().dataset.failure).toBe("");
  });

  it("offline → failure 'offline' and the request is never made", async () => {
    setOnline(false);
    analyzeFoodMock.mockResolvedValue({
      data: null,
      errorMessage:
        "Rate limit reached. Wait a few minutes before analysing more food.",
    });
    await openAndCapture();
    await waitFor(() => expect(modal().dataset.failure).toBe("offline"));
    expect(modal().dataset.open).toBe("true");
    // The pre-empt is the point: an instant honest answer instead of
    // burning the sweep on a fetch that must fail.
    expect(analyzeFoodMock).not.toHaveBeenCalled();
  });

  it("retake clears the failure and keeps the modal open for another go", async () => {
    analyzeFoodMock.mockResolvedValue({
      data: null,
      errorMessage:
        "Rate limit reached. Wait a few minutes before analysing more food.",
    });
    await openAndCapture();
    await waitFor(() => expect(modal().dataset.failure).toBe("error"));
    fireEvent.click(screen.getByText("stub-retry"));
    await waitFor(() => expect(modal().dataset.failure).toBe(""));
    expect(modal().dataset.open).toBe("true");
  });

  it("closing the modal clears the failure — a reopen never shows a stale verdict", async () => {
    analyzeFoodMock.mockResolvedValue({
      data: null,
      errorMessage:
        "Rate limit reached. Wait a few minutes before analysing more food.",
    });
    await openAndCapture();
    await waitFor(() => expect(modal().dataset.failure).toBe("error"));
    fireEvent.click(screen.getByText("stub-close"));
    await waitFor(() => expect(modal().dataset.open).toBe("false"));
    expect(modal().dataset.failure).toBe("");
  });

  it("a failure landing AFTER the user closed the modal is discarded", async () => {
    // The escape hatch exists for slow scans, which makes this
    // ordering ordinary: X-out mid-flight, THEN the request fails.
    // Without the open-guard, the late setScanFailure parks a verdict
    // on the closed modal and the NEXT scan session opens onto it.
    // Anchor note (the waitFor-tautology rule): the discard path
    // changes nothing observable, so the anchor is `act` awaiting the
    // resolved promise chain — with the guard deleted, this same
    // flush lands failure="error" and the assertion fails.
    let resolveAnalyze!: (v: { data: null; errorMessage: string }) => void;
    analyzeFoodMock.mockReturnValue(
      new Promise<{ data: null; errorMessage: string }>((r) => {
        resolveAnalyze = r;
      })
    );
    await openAndCapture();
    await waitFor(() => expect(analyzeFoodMock).toHaveBeenCalled());
    fireEvent.click(screen.getByText("stub-close"));
    await waitFor(() => expect(modal().dataset.open).toBe("false"));
    await act(async () => {
      resolveAnalyze({ data: null, errorMessage: "late failure" });
    });
    expect(modal().dataset.failure).toBe("");
    expect(modal().dataset.open).toBe("false");
  });
});

/* The scanner passes over a code the database does not have, and tries
   again one whose lookup could not reach it, so the lookup has to say
   which of the two it was. */
describe("FoodAnalyzer — how a barcode lookup failed", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function lookUp(response: () => Promise<unknown>) {
    vi.stubGlobal("fetch", vi.fn(response));
    render(<FoodAnalyzer date="2026-08-18" aiConsent={AI_ALLOWED} />);
    await waitFor(() => expect(modal().dataset.open).toBe("true"));
    let answer: unknown;
    await act(async () => {
      answer = await probe.lookUp!("5000112637922");
    });
    cleanup();
    return answer;
  }

  it("a product the database does not have is not found", async () => {
    expect(
      await lookUp(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ status: 0 }),
      }))
    ).toBe("not-found");
    // An unknown code can also come back as a 404.
    expect(
      await lookUp(async () => ({
        ok: false,
        status: 404,
        json: async () => ({ status: 0 }),
      }))
    ).toBe("not-found");
  });

  it("a lookup that could not reach the database is unreachable", async () => {
    const { toast } = await import("@/lib/toast");
    expect(
      await lookUp(async () => {
        throw new TypeError("Failed to fetch");
      })
    ).toBe("unreachable");
    // The scanner tries it again, so the toast is one that updates in
    // place rather than a new one per try.
    expect(vi.mocked(toast.error)).toHaveBeenLastCalledWith(
      "Couldn’t reach the barcode database. Check your connection.",
      expect.objectContaining({ id: expect.any(String) })
    );
    expect(
      await lookUp(async () => ({
        ok: false,
        status: 503,
        json: async () => ({}),
      }))
    ).toBe("unreachable");
    setOnline(false);
    expect(
      await lookUp(async () => {
        throw new Error("offline lookups are never sent");
      })
    ).toBe("unreachable");
  });
});
