/**
 * Your streak (Mob1 call 4, a page since 26 December 2026, §14bb): the
 * count and its days, a month of marked days that each say what they were,
 * and the way to the badges. Streak1's register: no freezes, shields or
 * tokens, and no streak at risk.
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
  pickUp: null as { was: number; will: number } | null,
  pickUpOff: null as {
    restDates: string[];
    bridgedDates: string[];
    heldDates: string[];
  } | null,
  active: new Set<string>(),
  bridged: [] as string[],
  rested: [] as string[],
  held: [] as string[],
  logs: {} as Record<
    string,
    { workouts: string[]; runs: string[]; meals: number }
  >,
  retryLoad: vi.fn(),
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
    pickUp: h.pickUp,
    pickUpOff: h.pickUpOff,
    activeDates: h.active,
    bridgedDates: h.bridged,
    restDates: h.rested,
    heldDates: h.held,
    loggedOn: (day: string) =>
      h.logs[day] ?? { workouts: ["Push"], runs: [], meals: 0 },
    retryLoad: h.retryLoad,
  }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useLocalDateKey", () => ({
  useLocalDateKey: () => h.today,
}));

import StreakScreen from "../StreakScreen";

const onClose = vi.fn();
function open() {
  render(
    <MemoryRouter>
      <StreakScreen onClose={onClose} badgesTo="/user/me?badges=all" />
    </MemoryRouter>
  );
  return screen.getByRole("dialog", { name: "Your streak" });
}
/** A day by what a screen reader hears of it. */
const day = (name: string | RegExp) => screen.getByRole("button", { name });
const card = () =>
  document.querySelector<HTMLElement>('[aria-live="polite"].flex')!;

beforeEach(() => {
  h.streak = 12;
  h.longest = 21;
  h.earned = ["first_step", "three_day", "week_warrior"];
  h.loading = false;
  h.loadFailed = false;
  h.pickUp = null;
  h.pickUpOff = null;
  // 16 to 27 October: the 22nd a day off, the 25th the plan's rest.
  h.active = new Set(
    Array.from({ length: 12 }, (_, i) => `2026-10-${String(16 + i)}`).filter(
      (d) => d !== "2026-10-22" && d !== "2026-10-25"
    )
  );
  h.bridged = ["2026-10-22"];
  h.rested = ["2026-10-25"];
  h.held = [];
  h.logs = {};
  h.today = "2026-10-27";
  onClose.mockClear();
  h.retryLoad.mockClear();
});
afterEach(cleanup);

describe("Your streak", () => {
  it("leads with the count, the days it runs over and the longest", () => {
    const page = open();
    expect(screen.getByTestId("streak-count")).toHaveTextContent(/^12 days$/);
    expect(page).toHaveTextContent("16–27 October · Longest 21 days");
  });

  it("says when this one is the longest, once it is more than a day", () => {
    h.longest = 12;
    expect(open()).toHaveTextContent("16–27 October · Your longest");
    cleanup();
    h.streak = 1;
    h.longest = 1;
    h.active = new Set(["2026-10-27"]);
    h.bridged = [];
    h.rested = [];
    const first = open();
    expect(first).toHaveTextContent("Started today");
    expect(first).not.toHaveTextContent("Your longest");
  });

  it("keeps the number the morning after a missed day, and says what today makes it", () => {
    h.streak = 0;
    h.pickUp = { was: 12, will: 14 };
    // The live span is empty that morning; the streak's own days off are not.
    h.pickUpOff = {
      restDates: h.rested,
      bridgedDates: h.bridged,
      heldDates: [],
    };
    h.rested = [];
    h.bridged = [];
    h.today = "2026-10-29";
    const page = open();
    expect(screen.getByTestId("streak-count")).toHaveTextContent(/^12 days$/);
    expect(page).toHaveTextContent(
      "Log a lift, run or meal today to reach 14 days."
    );
    expect(page).not.toHaveTextContent("Start a streak");
    fireEvent.click(day(/25 October/));
    expect(card()).toHaveTextContent("Your plan’s rest day.");
  });

  it("with no streak, is the way to start one, once the record says so", () => {
    h.streak = 0;
    h.longest = 0;
    h.earned = [];
    h.active = new Set();
    h.bridged = [];
    h.rested = [];
    const page = open();
    expect(page).toHaveTextContent("Start a streak");
    expect(page).toHaveTextContent(
      "Log a workout, a run or a meal and your streak starts."
    );
    expect(page).toHaveTextContent("First one at 3 days");
    expect(page.textContent).not.toMatch(/0 days/);
    cleanup();
    // Still reading: 0 is not this person's streak.
    h.loading = true;
    expect(open()).not.toHaveTextContent("Start a streak");
  });

  it("marks a rest day and a day off apart, and names only the marks it draws", () => {
    const page = open();
    expect(
      day("Thursday 22 October, day off").querySelector("[data-mark]")
    ).toHaveAttribute("data-mark", "off");
    expect(
      day("Sunday 25 October, rest day").querySelector("[data-mark]")
    ).toHaveAttribute("data-mark", "rest");
    expect(
      day("Saturday 24 October, logged").querySelector("[data-mark]")
    ).toHaveAttribute("data-mark", "logged");
    for (const name of ["Logged", "Rest day", "Day off", "Today"])
      expect(within(page).getAllByText(name).length).toBeGreaterThan(0);
    cleanup();
    // Nobody without a plan is told of its rest days.
    h.rested = [];
    expect(within(open()).queryByText("Rest day")).toBeNull();
  });

  it("marks a day off for being ill or hurt apart, and keeps it out of the dates' count (D2)", () => {
    h.streak = 9;
    h.active = new Set(
      Array.from({ length: 9 }, (_, i) => `2026-10-${16 + i}`)
    );
    h.bridged = [];
    h.rested = [];
    h.held = ["2026-10-27", "2026-10-26", "2026-10-25"];
    const page = open();
    // Nine days from the 16th, and the three it stood still over since.
    expect(page).toHaveTextContent("Since 16 October");
    expect(within(page).getAllByText("Ill or hurt").length).toBeGreaterThan(0);
    const sunday = day("Sunday 25 October, ill or hurt");
    expect(sunday.querySelector("[data-mark]")).toHaveAttribute(
      "data-mark",
      "held"
    );
    fireEvent.click(sunday);
    expect(card()).toHaveTextContent(
      "A day off for being ill or hurt doesn’t break your streak, or count towards it."
    );
    cleanup();
    h.held = [];
    expect(within(open()).queryByText("Ill or hurt")).toBeNull();
  });

  it("opens on today, and says what the tapped day was", () => {
    h.logs = {
      "2026-10-27": { workouts: [], runs: ["Easy run"], meals: 2 },
      "2026-10-24": { workouts: ["Push"], runs: [], meals: 1 },
    };
    open();
    expect(day(/today, logged$/)).toHaveAttribute("aria-pressed", "true");
    expect(card()).toHaveTextContent(
      /^Tuesday 27 October\s*LoggedEasy run\s*2 meals$/
    );
    fireEvent.click(day("Saturday 24 October, logged"));
    expect(card()).toHaveTextContent(
      /^Saturday 24 October\s*LoggedPush\s*1 meal$/
    );
    fireEvent.click(day("Sunday 25 October, rest day"));
    expect(card()).toHaveTextContent(
      "Your plan’s rest day. It keeps your streak going."
    );
    fireEvent.click(day("Thursday 22 October, day off"));
    expect(card()).toHaveTextContent(
      "Nothing logged. One day off in any seven is covered."
    );
    fireEvent.click(day("Thursday 15 October, nothing logged"));
    expect(card()).toHaveTextContent(
      /^Thursday 15 October\s*Nothing logged\.$/
    );
    expect(day(/today, logged$/)).toHaveAttribute("aria-pressed", "false");
  });

  it("moves from day to day with the arrows, past nothing it cannot know", () => {
    open();
    const today = day(/today, logged$/);
    today.focus();
    // Tomorrow is not a day yet.
    fireEvent.keyDown(today, { key: "ArrowRight" });
    expect(today).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(today, { key: "ArrowUp" });
    expect(day("Tuesday 20 October, logged")).toHaveFocus();
    expect(day("Tuesday 20 October, logged")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(day("Wednesday 28 October")).toBeDisabled();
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
    // 90 days before 27 October is in July, whose earlier days were never
    // read: they are neither logged nor "nothing logged".
    expect(back).toBeDisabled();
    expect(day("Tuesday 28 July")).toBeDisabled();
    // The card is about the latest day there is in the month shown.
    expect(card()).toHaveTextContent("Friday 31 July");
    fireEvent.click(forward);
    expect(
      screen.getByRole("list", { name: "August 2026" })
    ).toBeInTheDocument();
  });

  it("keeps the badges a tap away, with the next one and how close it is", () => {
    // They are on the person's own profile (Trim1 call 3(c)); the page is
    // told the address, since its host knows whose profile.
    const page = open();
    const link = screen.getByRole("link", { name: /^See your badges/ });
    expect(link).toHaveAttribute("href", "/user/me?badges=all");
    expect(link).toHaveTextContent("2 days to a 14\u2011day streak");
    const art = page.querySelector("[data-next-tier]")!;
    expect(art).toHaveAttribute("data-next-tier", "locked");
    // The ring is the streak's purple. Gold means a new best and nothing
    // else (flameTiers.ts), and the 30 and 60 day badges are gold.
    const arc = art.querySelectorAll("svg circle");
    expect(arc.length).toBeGreaterThan(0);
    for (const circle of arc)
      expect(circle.getAttribute("stroke")).toContain("var(--lifting)");
    expect(page.innerHTML).not.toMatch(/achievement/);
    fireEvent.click(link);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("past the last badge, shows it with no ring to fill", () => {
    h.streak = 400;
    h.longest = 400;
    h.earned = ["first_step", "three_day", "week_warrior", "year_long"];
    const page = open();
    expect(page).toHaveTextContent("Year of Tropos, earned");
    expect(page.querySelector("[data-next-tier] svg circle")).toBeNull();
  });

  it("leaves today open until something is logged, and never warns", () => {
    // Today with nothing logged yet is the day a token economy would warn.
    h.active.delete("2026-10-27");
    h.streak = 11;
    const page = open();
    expect(page).toHaveTextContent("Since 16 October");
    expect(
      day("Tuesday 27 October, today").querySelector("[data-mark]")
    ).toHaveAttribute("data-mark", "today-open");
    expect(card()).toHaveTextContent(/^TodayNothing logged yet\.$/);
    expect(page.textContent).not.toMatch(
      /freeze|shield|token|at risk|danger|lose/i
    );
  });

  it("claims nothing while the record loads", () => {
    h.loading = true;
    const page = open();
    expect(within(page).getByRole("status")).toHaveAccessibleName("Loading");
    expect(page).not.toHaveTextContent(/Longest|to a 14|Nothing logged/);
    // No day says "nothing logged" before it is known.
    expect(screen.queryByRole("button", { name: /nothing logged/ })).toBeNull();
    expect(card()).toBeNull();
  });

  it("says when it couldn't load, with a way to try again", () => {
    h.loadFailed = true;
    const page = open();
    expect(within(page).getByRole("alert")).toHaveTextContent(
      "Couldn’t load your streak"
    );
    expect(page).not.toHaveTextContent(/Longest|to a 14|Nothing logged/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(h.retryLoad).toHaveBeenCalledTimes(1);
  });

  it("closes on its X and on Escape", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
