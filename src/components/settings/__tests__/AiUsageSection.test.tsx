/**
 * F1b lock pin #6 — Settings daily-usage pill tests.
 *
 * Pinned behaviours:
 *   1. Free user — no counters (no AI on the free plan, #1102); says AI
 *      food logging is part of Pro.
 *   2. Free user — whole row is a button; tap routes to /upgrade.
 *   3. Pro user — shows both counters; no upgrade CTA.
 *   4. Pro user — row is non-interactive (no button role).
 *   5. Trial user — same as Pro (isUnlimited is true).
 *   6. While the counts are read, a Pro row is the row it will be with
 *      the two counts held; a free row, which shows no count, is drawn
 *      at once.
 *   7. Counters render with tabular-nums for alignment.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// Hook mock — varies per test via the shared ref pattern.
const useScanUsageMock = vi.fn<
  (action?: "text_ai" | "image_ai") => {
    used: number;
    limit: number;
    remaining: number;
    loading: boolean;
    resetDate: Date;
    isUnlimited: boolean;
    action: "text_ai" | "image_ai";
  }
>();

vi.mock("@/hooks/useScanUsage", () => ({
  useScanUsage: (action?: "text_ai" | "image_ai") =>
    useScanUsageMock(action ?? "image_ai"),
}));

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return { ...actual, useNavigate: () => navigateMock };
});

import AiUsageSection from "../AiUsageSection";

function renderSection() {
  return render(
    <MemoryRouter>
      <AiUsageSection />
    </MemoryRouter>
  );
}

/** The Pro row's counts line, read whole: its figures sit in their own
 *  spans, so no one text node holds "Text: 12 / 100". */
function countsLine(): HTMLElement {
  return screen.getByText(
    (_, el) => el?.tagName === "P" && /^Text:/.test(el.textContent ?? "")
  );
}

function makeUsage(
  overrides: Partial<{
    used: number;
    limit: number;
    isUnlimited: boolean;
    loading: boolean;
  }> = {},
  action: "text_ai" | "image_ai" = "image_ai"
) {
  const used = overrides.used ?? 0;
  const limit = overrides.limit ?? 0;
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    loading: overrides.loading ?? false,
    resetDate: new Date("2026-05-26T00:00:00Z"),
    isUnlimited: overrides.isUnlimited ?? false,
    action,
  };
}

beforeEach(() => {
  useScanUsageMock.mockReset();
  navigateMock.mockReset();
});

afterEach(cleanup);

describe("AiUsageSection — Sub1a F1b lock pin #6", () => {
  it("Cycle 1: free user sees that AI food logging is part of Pro, with no counters", () => {
    useScanUsageMock.mockImplementation((action) =>
      makeUsage({ used: 0, limit: 0 }, action)
    );
    renderSection();
    expect(screen.getByText("AI food logging")).toBeTruthy();
    expect(screen.getByText(/is part of Pro/)).toBeTruthy();
    expect(screen.queryByText(/Text:/)).toBeNull();
    expect(screen.queryByText(/ \/ 0/)).toBeNull();
  });

  it("Cycle 2: free user — whole row is a button; tap navigates to the offer page, tagged as Settings", () => {
    useScanUsageMock.mockImplementation((action) =>
      makeUsage({ used: 0, limit: 0 }, action)
    );
    renderSection();
    const row = screen.getByRole("button", { name: /AI food logging/ });
    fireEvent.click(row);
    expect(navigateMock).toHaveBeenCalledWith("/upgrade?from=settings");
  });

  it("Cycle 3: pro user shows both counters; no upgrade CTA", () => {
    useScanUsageMock.mockImplementation((action) =>
      makeUsage(
        action === "text_ai"
          ? { used: 12, limit: 100, isUnlimited: true }
          : { used: 4, limit: 100, isUnlimited: true },
        action
      )
    );
    renderSection();
    expect(countsLine()).toHaveTextContent(/Text: 12 \/ 100/);
    expect(countsLine()).toHaveTextContent(/Image: 4 \/ 100/);
  });

  it("Cycle 3b: pro user is told when the counts start again, not that they are today's", () => {
    // The counts are for the UTC day, which starts at 00:00 UTC: a local
    // time of day for most people, so the row names that time.
    useScanUsageMock.mockImplementation((action) =>
      makeUsage({ used: 12, limit: 100, isUnlimited: true }, action)
    );
    renderSection();
    const resetsAt = new Date("2026-05-26T00:00:00Z");
    const hh = String(resetsAt.getHours()).padStart(2, "0");
    const mm = String(resetsAt.getMinutes()).padStart(2, "0");
    expect(screen.getByText(`${hh}:${mm}`).parentElement).toHaveTextContent(
      `Resets at ${hh}:${mm}`
    );
    expect(screen.queryByText(/today/i)).toBeNull();
  });

  it("Cycle 4: pro user — row is non-interactive (no button role)", () => {
    useScanUsageMock.mockImplementation((action) =>
      makeUsage({ used: 0, limit: 100, isUnlimited: true }, action)
    );
    renderSection();
    expect(screen.queryByRole("button")).toBeNull();
    // Group landmark for screen readers — the row groups text + image
    // counters together so a screen reader announces them as one unit.
    expect(screen.getByRole("group", { name: "AI usage" })).toBeTruthy();
  });

  it("Cycle 5: trial user (isUnlimited=true from hook) sees the Pro view", () => {
    // Trial bypass goes through useScanUsage's isUnlimited = isPro || isInTrial.
    // We assert by hook output (isUnlimited=true) so the trial mapping is
    // pinned at the hook layer where it belongs, not duplicated here.
    useScanUsageMock.mockImplementation((action) =>
      makeUsage({ used: 0, limit: 100, isUnlimited: true }, action)
    );
    renderSection();
    expect(screen.queryByRole("button")).toBeNull();
    expect(countsLine()).toHaveTextContent(/Image: 0 \/ 100/);
  });

  /* The loading row was one bar, 52 px, for a row of 84: Account's rows
     under it dropped 32 px when the counts arrived. */
  it("Cycle 6: a Pro row holds its counts' places while they are read", () => {
    useScanUsageMock.mockImplementation((action) =>
      makeUsage({ loading: true, limit: 100, isUnlimited: true }, action)
    );
    const loading = renderSection();
    const lines = (root: HTMLElement) =>
      Array.from(root.querySelectorAll("p")).map((p) => p.className);
    const whileLoading = lines(loading.container);
    const row = loading.container.querySelector("[aria-busy='true']");
    expect(row).toBeTruthy();
    // The limits and the reset time are known; the counts are not, so
    // neither is said: each is held, unseen and unread.
    expect(row!.textContent).toContain("/ 100");
    expect(screen.getByText(/Resets at/)).toBeTruthy();
    const held = loading.container.querySelectorAll(".ds-skeleton");
    expect(held).toHaveLength(2);
    for (const count of held) {
      expect(count.getAttribute("aria-hidden")).toBe("true");
    }
    loading.unmount();

    useScanUsageMock.mockImplementation((action) =>
      makeUsage({ limit: 100, isUnlimited: true }, action)
    );
    const loaded = renderSection();
    // The same three lines, so the row is the height it will be.
    expect(lines(loaded.container)).toEqual(whileLoading);
    expect(loaded.container.querySelector("[aria-busy]")).toBeNull();
    expect(loaded.container.querySelector(".ds-skeleton")).toBeNull();
  });

  it("Cycle 6b: a free row is drawn at once, since nothing in it waits on the counts", () => {
    useScanUsageMock.mockImplementation((action) =>
      makeUsage({ loading: true }, action)
    );
    const { container } = renderSection();
    expect(
      screen.getByRole("button", { name: /AI food logging is part of Pro/ })
    ).toBeTruthy();
    expect(container.querySelector("[aria-busy]")).toBeNull();
    expect(container.querySelector(".ds-skeleton")).toBeNull();
  });

  it("Cycle 7: counter text uses tabular-nums for alignment", () => {
    useScanUsageMock.mockImplementation((action) =>
      makeUsage(
        action === "text_ai"
          ? { used: 3, limit: 100, isUnlimited: true }
          : { used: 0, limit: 100, isUnlimited: true },
        action
      )
    );
    renderSection();
    expect(countsLine()).toHaveTextContent(/Text: 3 \/ 100/);
    // The figures align; the words beside them stay in the text face.
    expect(screen.getByText("3 / 100").className).toMatch(/tabular-nums/);
    expect(countsLine().className).not.toMatch(/font-mono/);
  });
});
