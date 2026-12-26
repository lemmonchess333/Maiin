/**
 * The streak sheet (Mob1 call 4): a month of logged and covered days,
 * each with its own words for a screen reader, the reassurance after a
 * covered day, and the way to the badges. Streak1's register: no
 * freezes, shields or tokens, and no streak at risk.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({
  streak: 12,
  longest: 21,
  earned: ["first_step", "three_day", "week_warrior"] as string[],
  loading: false,
  loadFailed: false,
  active: new Set<string>(),
  bridged: [] as string[],
  rested: [] as string[],
  held: [] as string[],
  plan: false,
  today: "2026-10-27",
}));
vi.mock("../useStreaks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../useStreaks")>()),
  useStreaks: () => ({
    currentStreak: h.streak,
    longestStreak: h.longest,
    allBadges: h.earned.map((id) => ({ id, earnedAt: "2026-10-01" })),
    loading: h.loading,
    loadFailed: h.loadFailed,
    activeDates: h.active,
    bridgedDates: h.bridged,
    restDates: h.rested,
    heldDates: h.held,
    coversRestDays: h.plan,
  }),
}));
vi.mock("@/hooks/useLocalDateKey", () => ({
  useLocalDateKey: () => h.today,
}));

import StreakSheet from "../StreakSheet";

function open() {
  return render(
    <MemoryRouter>
      <StreakSheet open onOpenChange={vi.fn()} badgesTo="/user/me?badges=all" />
    </MemoryRouter>
  );
}

beforeEach(() => {
  h.streak = 12;
  h.longest = 21;
  h.earned = ["first_step", "three_day", "week_warrior"];
  h.loading = false;
  h.loadFailed = false;
  // 16 to 27 October, with the 26th covered.
  h.active = new Set(
    Array.from({ length: 12 }, (_, i) => `2026-10-${String(16 + i)}`).filter(
      (d) => d !== "2026-10-26"
    )
  );
  h.bridged = ["2026-10-26"];
  h.rested = [];
  h.held = [];
  h.plan = false;
  h.today = "2026-10-27";
});
afterEach(cleanup);

describe("StreakSheet", () => {
  it("is named by the streak, and says yesterday's rest day is covered", () => {
    open();
    const sheet = screen.getByRole("dialog", { name: "12-day streak" });
    expect(
      within(sheet).getByText(
        "Yesterday’s rest day is covered. Still on a 12-day streak."
      )
    ).toBeInTheDocument();
  });

  it("with no streak, is the way to start one, once the record says so", () => {
    h.streak = 0;
    h.longest = 0;
    h.earned = [];
    h.active = new Set();
    h.bridged = [];
    const { unmount } = open();
    const sheet = screen.getByRole("dialog", { name: "Start a streak" });
    expect(
      within(sheet).getByText("First streak badge at 3 days")
    ).toBeInTheDocument();
    expect(sheet.textContent).not.toMatch(/0-day/);
    unmount();
    // Still reading: 0 is not this person's streak.
    h.loading = true;
    open();
    expect(
      screen.getByRole("dialog", { name: "Your streak" })
    ).toBeInTheDocument();
  });

  it("gives every day words: logged, covered or nothing logged", () => {
    open();
    const month = screen.getByRole("list", { name: "October 2026" });
    expect(within(month).getAllByRole("listitem")).toHaveLength(31);
    expect(
      within(month).getByText("Sunday 25 October, logged")
    ).toBeInTheDocument();
    expect(
      within(month).getByText("Monday 26 October, covered")
    ).toBeInTheDocument();
    expect(
      within(month).getByText("Thursday 15 October, nothing logged")
    ).toBeInTheDocument();
    expect(
      within(month).getByText("Tuesday 27 October, today, logged")
    ).toBeInTheDocument();
    // A day ahead is only its date.
    expect(within(month).getByText("Wednesday 28 October")).toBeInTheDocument();
  });

  it("goes back as far as the streak reads, and no further", () => {
    open();
    const back = screen.getByRole("button", { name: "Previous month" });
    const forward = screen.getByRole("button", { name: "Next month" });
    expect(forward).toBeDisabled();
    for (const title of ["September 2026", "August 2026", "July 2026"]) {
      fireEvent.click(back);
      expect(screen.getByRole("list", { name: title })).toBeInTheDocument();
    }
    // 90 days before 27 October is in July.
    expect(back).toBeDisabled();
    fireEvent.click(forward);
    expect(
      screen.getByRole("list", { name: "August 2026" })
    ).toBeInTheDocument();
  });

  it("keeps the badges a tap away, where its host says they are", () => {
    // They are on the person's own profile (Trim1 call 3(c)); the sheet
    // is told the address, since its host knows whose profile.
    open();
    expect(
      screen.getByRole("link", { name: "See your badges" })
    ).toHaveAttribute("href", "/user/me?badges=all");
  });

  it("marks a day off for being ill or hurt as held, and says it doesn't count", () => {
    const line =
      "A day off because you’re ill or hurt doesn’t break the streak, and doesn’t count towards it.";
    open();
    expect(screen.queryByText("Held")).toBeNull();
    expect(screen.queryByText(line)).toBeNull();
    cleanup();
    h.plan = true;
    h.streak = 9;
    h.active = new Set(
      Array.from({ length: 9 }, (_, i) => `2026-10-${16 + i}`)
    );
    h.bridged = [];
    h.held = ["2026-10-27", "2026-10-26", "2026-10-25"];
    open();
    const month = screen.getByRole("list", { name: "October 2026" });
    expect(
      within(month).getByText("Sunday 25 October, held")
    ).toBeInTheDocument();
    expect(
      within(month).getByText("Tuesday 27 October, today, held")
    ).toBeInTheDocument();
    expect(screen.getByText("Held")).toBeInTheDocument();
    expect(screen.getByText(line)).toBeInTheDocument();
  });

  it("rings the plan's rest days as covered, with no line of reassurance (App1 Q32)", () => {
    // A lifter on Mondays, Wednesdays and Fridays who logs only lifts:
    // the days between are the plan's, and need no comfort.
    h.streak = 9;
    h.active = new Set([
      "2026-10-19",
      "2026-10-21",
      "2026-10-23",
      "2026-10-26",
    ]);
    h.bridged = [];
    h.rested = [
      "2026-10-27",
      "2026-10-25",
      "2026-10-24",
      "2026-10-22",
      "2026-10-20",
    ];
    h.plan = true;
    open();
    const sheet = screen.getByRole("dialog", { name: "9-day streak" });
    const month = within(sheet).getByRole("list", { name: "October 2026" });
    expect(
      within(month).getByText("Tuesday 20 October, covered")
    ).toBeInTheDocument();
    expect(
      within(month).getByText("Tuesday 27 October, today, covered")
    ).toBeInTheDocument();
    expect(sheet.textContent).not.toMatch(/is covered\. Still on/);
    expect(
      within(sheet).getByText(
        "A workout, a run or a meal logged keeps the streak going, and so do your plan’s rest days. One other day off in any seven is covered."
      )
    ).toBeInTheDocument();
  });

  it("with no plan, says what keeps the streak as before", () => {
    open();
    expect(
      screen.getByText(
        "A workout, a run or a meal logged keeps the streak going. One rest day in any seven is covered."
      )
    ).toBeInTheDocument();
  });

  it("says nothing of freezes, shields, tokens or a streak at risk", () => {
    // Today with nothing logged yet is the day a token economy would warn.
    h.active.delete("2026-10-27");
    h.bridged = [];
    open();
    const sheet = screen.getByRole("dialog", { name: "12-day streak" });
    expect(sheet.textContent).not.toMatch(
      /freeze|shield|token|at risk|danger|lose/i
    );
    expect(
      within(sheet).getByText("Tuesday 27 October, today")
    ).toBeInTheDocument();
  });

  describe("the count against something (DS5 rule 46)", () => {
    it("names the next tier and the days to it, with how far along and the longest", () => {
      open();
      const sheet = screen.getByRole("dialog", { name: "12-day streak" });
      expect(
        within(sheet).getByText("2 days to a 14-day streak")
      ).toBeInTheDocument();
      expect(
        within(sheet).getByText("12 of 14 days · Longest 21 days")
      ).toBeInTheDocument();
      const art = sheet.querySelector("[data-next-tier]");
      expect(art?.getAttribute("data-next-tier")).toBe("locked");
    });

    it("says when this streak is the longest", () => {
      h.longest = 12;
      open();
      const sheet = screen.getByRole("dialog", { name: "12-day streak" });
      expect(
        within(sheet).getByText("12 of 14 days · This is your longest")
      ).toBeInTheDocument();
      expect(sheet.textContent).not.toMatch(/to pass it/);
    });

    it("keeps its words smaller than the sheet's title, the one hero (DS4)", () => {
      open();
      const band = screen.getByRole("group", { name: /14-day streak/ });
      // The title is the BottomSheet's heading; nothing in the band is
      // drawn at a heading's size or a figure's weight.
      expect(band.innerHTML).not.toMatch(/text-(lg|xl|2xl|3xl)\b/);
      expect(band.innerHTML).not.toMatch(/font-extrabold/);
    });

    it("skips an already-earned tier and points at the next unearned streak goal", () => {
      h.streak = 1;
      h.longest = 4;
      h.earned = ["first_step", "three_day"];
      h.active = new Set(["2026-10-27"]);
      h.bridged = [];
      open();
      const sheet = screen.getByRole("dialog", { name: "1-day streak" });
      expect(
        within(sheet).getByText("6 days to a 7-day streak")
      ).toBeInTheDocument();
      expect(
        within(sheet).getByText("1 of 7 days · Longest 4 days")
      ).toBeInTheDocument();
      expect(sheet.textContent).not.toMatch(/already earned/i);
      const art = sheet.querySelector("[data-next-tier]");
      expect(art?.getAttribute("data-next-tier")).toBe("locked");
    });

    it("past the last tier, shows that badge and the longest, with no bar", () => {
      h.streak = 400;
      h.longest = 400;
      h.earned = ["first_step", "three_day", "week_warrior", "year_long"];
      open();
      const sheet = screen.getByRole("dialog", { name: "400-day streak" });
      expect(within(sheet).getByText("Year of Tropos")).toBeInTheDocument();
      expect(
        within(sheet).getByText("Already earned · This is your longest")
      ).toBeInTheDocument();
      expect(sheet.querySelector("[data-streak-bar]")).toBeNull();
      expect(sheet.textContent).not.toMatch(/tier/i);
    });

    it("past the last tier with its award not read yet, draws no ring to fill", () => {
      h.streak = 365;
      h.longest = 365;
      h.earned = ["first_step", "three_day", "week_warrior"];
      open();
      const sheet = screen.getByRole("dialog", { name: "365-day streak" });
      expect(within(sheet).getByText("Year of Tropos")).toBeInTheDocument();
      expect(within(sheet).queryByText("Already earned")).toBeNull();
      const art = sheet.querySelector("[data-next-tier]");
      expect(art?.querySelector("svg circle")).toBeNull();
    });

    it("draws the progress in the streak's purple, never a tier's gold", () => {
      // 20 days: the next tier is 30 days in a row, a gold-tier badge. Gold
      // means a new best and nothing else (flameTiers.ts).
      h.streak = 20;
      h.longest = 20;
      open();
      const sheet = screen.getByRole("dialog", { name: "20-day streak" });
      expect(
        within(sheet).getByText("10 days to a 30-day streak")
      ).toBeInTheDocument();
      const arc = sheet.querySelectorAll("[data-next-tier] svg circle");
      expect(arc.length).toBeGreaterThan(0);
      for (const circle of arc)
        expect(circle.getAttribute("stroke")).toContain("var(--lifting)");
      const fill = sheet.querySelector<HTMLElement>("[data-streak-bar] > div");
      expect(fill?.style.background).toContain("var(--lifting)");
      expect(fill?.style.width).toBe(`${(20 / 30) * 100}%`);
      expect(sheet.innerHTML.toUpperCase()).not.toContain("#FFD700");
      expect(sheet.innerHTML).not.toMatch(/achievement/);
    });

    it("reads the band as one sentence", () => {
      open();
      expect(
        screen.getByRole("group", {
          name: "2 days to a 14-day streak. 12 of 14 days. Longest 21 days.",
        })
      ).toBeInTheDocument();
    });

    it("reads a held badge as words only when every higher tier is already earned", () => {
      h.streak = 5;
      h.longest = 400;
      h.earned = [
        "first_step",
        "three_day",
        "week_warrior",
        "two_week",
        "month_master",
        "two_month",
        "century_club",
        "year_long",
      ];
      open();
      expect(
        screen.getByRole("group", {
          name: "2 days to a 7-day streak. 5 of 7 days. 7 days in a row already earned. Longest 400 days.",
        })
      ).toBeInTheDocument();
    });

    it("waits for the record: nothing while it loads or after a failed read", () => {
      // A failed read leaves the stored longest at 0 and every badge
      // locked, which is not this person's record.
      h.loadFailed = true;
      const { unmount } = open();
      expect(screen.queryByText(/14-day streak/)).toBeNull();
      expect(screen.queryByText(/Longest/)).toBeNull();
      unmount();
      h.loadFailed = false;
      h.loading = true;
      open();
      expect(screen.queryByText(/14-day streak/)).toBeNull();
      expect(screen.queryByText(/Longest/)).toBeNull();
    });
  });
});
