/**
 * The Pro page's figures against the app they are about, and its two
 * settings: nothing about cards until the owner's switches are on.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";

import { PRO_JOB_LINES } from "@/components/paywall/proIncludesCopy";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { isRangeOpen } from "@/lib/historyAccess";
import { isProRaceDistance } from "@/lib/racePlanAccess";
import { readinessFor } from "@/lib/readiness";
import {
  CARBS_BY_DAY,
  SQUAT_HISTORY,
  TARGET_LINE,
  TRIAL_WEEK,
} from "@/website/data/pro";
import { renderPage } from "@/website/prerender";
import Differences from "@/website/pro/Differences";
import {
  READINESS_MORNING,
  READINESS_SAID,
} from "@/website/pro/readinessExample";

afterEach(cleanup);

const textOf = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("one switch, six differences", () => {
  it("has a tile for each of Pro's jobs", () => {
    render(<Differences />);
    expect(screen.getAllByRole("article")).toHaveLength(
      Object.keys(PRO_JOB_LINES).length
    );
  });

  it("arrives on Pro, and says once which side it shows", () => {
    render(<Differences />);
    const free = screen.getByRole("radio", { name: "Free" });
    expect(screen.getByRole("radio", { name: "Pro" })).toBeChecked();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(free);
    expect(free).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent("Showing Free.");
  });

  it("holds both versions of every line, so nothing moves", () => {
    render(<Differences />);
    for (const tile of screen.getAllByRole("article")) {
      const [says] = tile.querySelectorAll(".pro-swap");
      expect(says.querySelector('[data-on="free"]')).not.toBeEmptyDOMElement();
      expect(says.querySelector('[data-on="pro"]')).not.toBeEmptyDOMElement();
    }
    expect(
      screen.getByText(new RegExp(`${String(DAILY_AI_LIMITS.pro)} reads a day`))
    ).toBeInTheDocument();
  });

  it("reads the morning as the app would", () => {
    const free = readinessFor({ ...READINESS_MORNING, body: null });
    const pro = readinessFor(READINESS_MORNING);
    expect({ word: free.word, line: free.line }).toEqual(READINESS_SAID.free);
    expect({ word: pro.word, line: pro.line }).toEqual(READINESS_SAID.pro);
  });

  it("draws what the app does on each side", () => {
    // The target holds until the app has 14 days to work from.
    expect(TARGET_LINE.weeks.slice(0, 2).every((w) => w.pro === w.free)).toBe(
      true
    );
    // The same calories, moved: more carbs on the hardest days, and a rest
    // day is Free's own.
    for (const day of CARBS_BY_DAY)
      expect(day.carbs).toBeGreaterThanOrEqual(day.freeCarbs);
    expect(isRangeOpen("3M", false)).toBe(true);
    expect(isRangeOpen("6M", false)).toBe(false);
    expect(SQUAT_HISTORY.points[0].date < SQUAT_HISTORY.freeFrom).toBe(true);
    expect(isProRaceDistance("half")).toBe(true);
    expect(isProRaceDistance("10k")).toBe(false);
  });
});

describe("the page as the build writes it", () => {
  it("draws the free days where the reminder puts them", async () => {
    const html = await renderPage("/pro");
    const week = html.split('id="free-week"')[1].split("</section>")[0];
    const days = [...week.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(
      ([, li]) => textOf(li)
    );
    expect(days).toHaveLength(TRIAL_WEEK.days + 1);
    const of = (name: string) => days.find((d) => d.includes(name));
    expect(of(TRIAL_WEEK.email.name)).toMatch(/email[\s\S]*10:00/);
    expect(of(TRIAL_WEEK.cancelBy.name)).toMatch(/Last day to cancel/);
    expect(days[7]).toMatch(/£39\.99 a year begins/);
  });

  it("has every line of both, in a table with its heads", async () => {
    const host = document.createElement("div");
    host.innerHTML = await renderPage("/pro");
    const table = within(host).getByRole("table", { hidden: true });
    expect(table.querySelectorAll('th[scope="col"]')).toHaveLength(2);
    for (const row of table.querySelectorAll("tbody tr:not(.free-pro-group)")) {
      expect(row.querySelectorAll('th[scope="row"]')).toHaveLength(1);
      // A word in every cell, never a tick alone.
      for (const cell of row.querySelectorAll("td"))
        expect(cell.textContent).not.toBe("");
    }
  });

  it("says nothing about cards while nothing sells here", async () => {
    expect(textOf(await renderPage("/pro"))).not.toMatch(
      /by card|troposfit\.com\/account|14 days to change/
    );
  });

  it("keeps card sales off before release even with payment settings", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_BEFORE_RELEASE", "on");
    vi.stubEnv("VITE_WEB_ACCOUNT", "on");
    vi.stubEnv("VITE_REVENUECAT_WEB_PURCHASE_TOKEN", "tok_test");
    try {
      const { renderPage: preview } = await import("@/website/prerender");
      const html = await preview("/pro");
      expect(html).toContain("Not on the App Store yet");
      expect(html).not.toContain('href="/pro/buy"');
      expect(textOf(html)).not.toContain("buy a year by card");
      const checkout = textOf(await preview("/pro/buy"));
      expect(checkout).toContain("Pro isn’t on sale here right now");
      expect(checkout).not.toContain("You can get it in the iPhone app");
      expect(checkout).toContain("Your subscription");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("with the owner's switches on after release, says how a card differs", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_BEFORE_RELEASE", "");
    vi.stubEnv("VITE_WEB_ACCOUNT", "on");
    vi.stubEnv("VITE_REVENUECAT_WEB_PURCHASE_TOKEN", "test");
    try {
      const { renderPage: renderSelling } = await import("@/website/prerender");
      const html = await renderSelling("/pro");
      const text = textOf(html);
      expect(html).toContain('href="/pro/buy"');
      expect(html).toContain('href="/account"');
      expect(text).toContain("No free days this way");
      expect(text).toContain(
        "email support@troposfit.com within 14 days of paying"
      );
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
