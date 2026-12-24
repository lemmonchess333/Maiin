/**
 * F1b lock pin #6 — Settings daily-usage pill tests.
 *
 * Pinned behaviours:
 *   1. Free user — no counter (no AI on the free plan, #1102); says AI
 *      food logging is part of Pro.
 *   2. Free user — whole row is a button; tap routes to /upgrade.
 *   3. Pro user — shows the one count; no upgrade CTA.
 *   4. Pro user — row is non-interactive (no button role).
 *   5. While the count is read, a Pro row is the row it will be with the
 *      count held; a free row, which shows no count, is drawn at once.
 *   6. The count renders with tabular-nums for alignment.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// Hook mock — varies per test via the shared ref pattern.
const useScanUsageMock = vi.fn<() => ScanUsage>();

vi.mock("@/hooks/useScanUsage", () => ({
  useScanUsage: () => useScanUsageMock(),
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
import type { ScanUsage } from "@/hooks/useScanUsage";

function renderSection() {
  return render(
    <MemoryRouter>
      <AiUsageSection />
    </MemoryRouter>
  );
}

/** The Pro row's count, read whole: its figures sit in their own span, so
 *  no one text node holds "AI reads: 7 / 15". */
function countLine(): HTMLElement {
  return screen.getByText(
    (_, el) => el?.tagName === "P" && /^AI reads:/.test(el.textContent ?? "")
  );
}

function usage(
  over: Partial<Pick<ScanUsage, "used" | "limit" | "isPro" | "loading">> = {}
) {
  const used = over.used ?? 0;
  const limit = over.limit ?? 0;
  useScanUsageMock.mockReturnValue({
    used,
    limit,
    remaining: Math.max(0, limit - used),
    loading: over.loading ?? false,
    resetDate: new Date("2026-05-26T00:00:00Z"),
    isPro: over.isPro ?? false,
  });
}

beforeEach(() => {
  useScanUsageMock.mockReset();
  navigateMock.mockReset();
});

afterEach(cleanup);

describe("AiUsageSection — Sub1a F1b lock pin #6", () => {
  it("free: says AI food logging is part of Pro, with no counter", () => {
    usage();
    renderSection();
    expect(screen.getByText("AI food logging")).toBeTruthy();
    expect(screen.getByText(/is part of Pro/)).toBeTruthy();
    expect(screen.queryByText(/AI reads/)).toBeNull();
    expect(screen.queryByText(/ \/ 0/)).toBeNull();
  });

  it("free: the whole row is a button to the offer page, tagged as Settings", () => {
    usage();
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: /AI food logging/ }));
    expect(navigateMock).toHaveBeenCalledWith("/upgrade?from=settings");
  });

  it("Pro: one count for photos, labels and typed meals, and nothing to buy", () => {
    usage({ used: 7, limit: DAILY_AI_LIMITS.pro, isPro: true });
    renderSection();
    expect(countLine()).toHaveTextContent(
      new RegExp(`^AI reads: 7 / ${DAILY_AI_LIMITS.pro}$`)
    );
    expect(screen.queryByText(/Image:|Text:/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/upgrade|part of Pro/i)).toBeNull();
    expect(screen.getByRole("group", { name: "AI usage" })).toBeTruthy();
  });

  it("Pro: names the time the count starts again", () => {
    // The count is for the UTC day, which starts at 00:00 UTC: a local
    // time of day for most people, so the row names that time.
    usage({ used: 7, limit: DAILY_AI_LIMITS.pro, isPro: true });
    renderSection();
    const resetsAt = new Date("2026-05-26T00:00:00Z");
    const hh = String(resetsAt.getHours()).padStart(2, "0");
    const mm = String(resetsAt.getMinutes()).padStart(2, "0");
    expect(screen.getByText(`${hh}:${mm}`).parentElement).toHaveTextContent(
      `Resets at ${hh}:${mm}`
    );
    expect(screen.queryByText(/today/i)).toBeNull();
  });

  /* The loading row was one bar, 52 px, for a row of 84: Account's rows
     under it dropped 32 px when the count arrived. */
  it("Pro: holds the count's place while it is read", () => {
    usage({ loading: true, limit: DAILY_AI_LIMITS.pro, isPro: true });
    const loading = renderSection();
    const lines = (root: HTMLElement) =>
      Array.from(root.querySelectorAll("p")).map((p) => p.className);
    const whileLoading = lines(loading.container);
    const row = loading.container.querySelector("[aria-busy='true']");
    expect(row).toBeTruthy();
    // The limit and the reset time are known; the count is not, so it is
    // held, unseen and unread.
    expect(row!.textContent).toContain(`/ ${DAILY_AI_LIMITS.pro}`);
    expect(screen.getByText(/Resets at/)).toBeTruthy();
    const held = loading.container.querySelectorAll(".ds-skeleton");
    expect(held).toHaveLength(1);
    expect(held[0].getAttribute("aria-hidden")).toBe("true");
    loading.unmount();

    usage({ limit: DAILY_AI_LIMITS.pro, isPro: true });
    const loaded = renderSection();
    // The same three lines, so the row is the height it will be.
    expect(lines(loaded.container)).toEqual(whileLoading);
    expect(loaded.container.querySelector("[aria-busy]")).toBeNull();
    expect(loaded.container.querySelector(".ds-skeleton")).toBeNull();
  });

  it("free: drawn at once, since nothing in it waits on the count", () => {
    usage({ loading: true });
    const { container } = renderSection();
    expect(
      screen.getByRole("button", { name: /AI food logging is part of Pro/ })
    ).toBeTruthy();
    expect(container.querySelector("[aria-busy]")).toBeNull();
    expect(container.querySelector(".ds-skeleton")).toBeNull();
  });

  it("the figures align, and the words beside them stay in the text face", () => {
    usage({ used: 3, limit: DAILY_AI_LIMITS.pro, isPro: true });
    renderSection();
    expect(screen.getByText(`3 / ${DAILY_AI_LIMITS.pro}`).className).toMatch(
      /tabular-nums/
    );
    expect(countLine().className).not.toMatch(/font-mono/);
  });
});
