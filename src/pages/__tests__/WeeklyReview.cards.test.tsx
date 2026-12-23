/**
 * The weekly recap as cards (DS3): the week in numbers, its best moment
 * when a new best was set, and the week ahead. Everything the single
 * scroll carried is still here, one card at a time.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import {
  act,
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";
import { DistanceUnitContext } from "@/hooks/useDistanceUnit";

let mockProfile: Partial<UserProfile> | null = null;
let mockReview: unknown = null;
let mockLoading = false;
let mockFailed = false;
const mockRetry = vi.fn();
const mockDismiss = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u-1" }, profile: mockProfile }),
  useUid: () => "u-1",
}));

vi.mock("@/hooks/useWeeklyReview", () => ({
  useWeeklyReview: () => ({
    loading: mockLoading,
    review: mockReview,
    weekKey: "2026-W27",
    failed: mockFailed,
    retry: mockRetry,
  }),
  reviewViewedKey: (weekKey: string) => `tropos-review-viewed:${weekKey}`,
}));

/* The first card's counts count up as the recap opens (DS3). These tests
   read the figures, so they run with Reduce Motion on, where each is
   plain text from the first paint. */
const motionPref = vi.hoisted(() => ({ reduce: true }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => motionPref.reduce,
}));

// The real MomentumCheckinCard reads Firestore; the one fake (ADR-0009).
vi.mock("firebase/firestore");

/* The week ahead reads the plan live through Home's programme reader;
   here it reads none, and the person's usual week (the profile's) shows. */
vi.mock("@/features/program/useHomeProgram", () => ({
  useHomeProgram: () => ({
    programState: null,
    loading: false,
    recentLayoff: "none",
    recentRuns: null,
    controller: null,
  }),
}));

vi.mock("@/hooks/useDismissOnce", () => ({
  useDismissOnce: () => ({ dismiss: mockDismiss, dismissed: false }),
}));

/* The share sheet renders the card off-screen to export it; here it only
   needs to show what it was handed. */
vi.mock("@/components/share/ShareCardSheet", () => ({
  default: ({ open, data }: { open: boolean; data: unknown }) =>
    open ? <pre data-testid="share-sheet">{JSON.stringify(data)}</pre> : null,
}));

import WeeklyReview from "../WeeklyReview";

const BEST = {
  exerciseId: "bench-press",
  exerciseName: "Bench Press",
  weight: 80,
  reps: 8,
  date: "2026-07-02",
  previous: { weight: 77.5, reps: 8, date: "2026-06-11" },
};

/** The reviewed week's seven days as the view model draws them: a lift on
 *  Monday, a run on Tuesday, both on Thursday, the rest days bare. */
const WEEK_DAYS = [
  { day: "2026-06-29", lift: 0.8, run: null, beforeStart: false },
  { day: "2026-06-30", lift: null, run: 0.6, beforeStart: false },
  { day: "2026-07-01", lift: null, run: null, beforeStart: false },
  { day: "2026-07-02", lift: 0.5, run: 0.5, beforeStart: false },
  { day: "2026-07-03", lift: null, run: null, beforeStart: false },
  { day: "2026-07-04", lift: null, run: null, beforeStart: false },
  { day: "2026-07-05", lift: null, run: null, beforeStart: false },
];

function normal(overrides: Record<string, unknown> = {}) {
  return {
    kind: "normal",
    weekKey: "2026-06-29",
    range: { start: "2026-06-29", end: "2026-07-05" },
    headline: {
      verdict: "You trained more than your usual week.",
      deload: false,
    },
    training: {
      lifts: { done: 2, planned: 3, tonnageKg: 13280 },
      runs: { count: 2, km: 11, longestKm: 6.2, planned: null },
      prsHit: 1,
      best: BEST,
      days: WEEK_DAYS,
      moreThanWeekBefore: null,
    },
    nutrition: {
      daysLogged: 5,
      avgCalories: 2150,
      target: 2200,
      retuned: false,
    },
    body: null,
    ...overrides,
  };
}

/** Three lift days and no runs: the week ahead's figure is 3 lifts. */
const LIFT_WEEK = [
  { day: 1, type: "lift" },
  { day: 2, type: "rest" },
  { day: 3, type: "lift" },
  { day: 4, type: "rest" },
  { day: 5, type: "lift" },
  { day: 6, type: "rest" },
  { day: 0, type: "rest" },
] as UserProfile["weekSchedule"];

/** A plan with no set days: the week ahead counts what is logged. */
const FREE_PLAN = {
  weeklyWorkoutsTarget: 0,
  weeklyRunDaysTarget: 0,
} as Partial<UserProfile>;

function renderRecap() {
  return render(
    <MemoryRouter initialEntries={["/review"]}>
      <Routes>
        <Route path="/review" element={<WeeklyReview />} />
        <Route path="/" element={<p>Home page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

const slides = () =>
  screen.getAllByRole("group").map((el) => el.getAttribute("aria-label"));

afterEach(() => {
  cleanup();
  mockProfile = null;
  mockReview = null;
  mockLoading = false;
  mockFailed = false;
  mockRetry.mockClear();
  mockDismiss.mockClear();
});

describe("WeeklyReview — a review that could not be read", () => {
  it("says so, offers Try again, and leaves Home's entry in place", () => {
    mockFailed = true;
    renderRecap();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load your review"
    );
    expect(screen.queryByText("Your first review")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mockRetry).toHaveBeenCalledTimes(1);
    expect(mockDismiss).not.toHaveBeenCalled();
  });

  it("retires Home's entry once the user reaches the final slide, not on slide 1 mount", () => {
    mockReview = normal({
      training: { ...normal().training, prsHit: null, best: null },
    });
    renderRecap();
    expect(mockDismiss).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "The week ahead" }));
    expect(mockDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("WeeklyReview — the recap as cards", () => {
  it("tells the week in three cards when a new best was set", () => {
    mockReview = normal();
    renderRecap();
    expect(slides()).toEqual([
      "Your week, 1 of 3",
      "Best moment, 2 of 3",
      "The week ahead, 3 of 3",
    ]);
  });

  it("skips the best moment when there was none", () => {
    mockReview = normal({
      training: { ...normal().training, prsHit: null, best: null },
    });
    renderRecap();
    expect(slides()).toEqual(["Your week, 1 of 2", "The week ahead, 2 of 2"]);
    expect(
      screen.getByRole("button", { name: "The week ahead" })
    ).toBeInTheDocument();
  });

  it("gives the week's numbers big, each over what it counts", () => {
    mockReview = normal();
    renderRecap();
    /* The figure over its own words: a bare "4" also matched a day of the
       week ahead's strip wherever today made that day the 4th (Auckland
       and Kiritimati on 29 November 2026). */
    const sessions = screen.getByText("sessions, 2 of 3 lifts and 2 runs");
    expect(sessions.previousElementSibling?.textContent).toBe("4");
    expect(screen.getByText("kg lifted")).toBeInTheDocument();
    expect(screen.getByText("11.0")).toBeInTheDocument();
    expect(screen.getByText("km run, longest 6.2 km")).toBeInTheDocument();
    expect(screen.getByText("5 of 7")).toBeInTheDocument();
    expect(screen.getByText("days with food logged")).toBeInTheDocument();
  });

  it("says a new calorie target in the words Food uses, only in its week", () => {
    const line =
      "Your calorie target was updated this week, from your meals and weigh-ins.";
    mockReview = normal();
    const { unmount } = renderRecap();
    expect(screen.queryByText(line)).toBeNull();
    unmount();
    mockReview = normal({
      nutrition: {
        daysLogged: 5,
        avgCalories: 2150,
        target: 2200,
        retuned: true,
      },
    });
    renderRecap();
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.queryByText(/expenditure/i)).toBeNull();
  });

  it("counts the week's numbers up as it opens, when motion is allowed", async () => {
    motionPref.reduce = false;
    try {
      mockReview = normal();
      renderRecap();
      const lifted = screen.getByText("kg lifted").previousElementSibling!;
      expect(lifted.textContent).toBe("0");
      await waitFor(() =>
        expect(lifted.textContent).toBe((13280).toLocaleString())
      );
    } finally {
      motionPref.reduce = true;
    }
  });

  it("closes the first card on the week's verdict, in words alone (App1 Q12)", () => {
    /* The score is shown on Progress alone, its number on the lead and
       its details under Score details. The review printed it as well
       ("92 performance, up 2"), so one week's number was on two pages. */
    mockReview = normal();
    renderRecap();
    expect(
      screen.getByText("You trained more than your usual week.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/performance/i)).toBeNull();
  });

  it("shows the best moment: the lift, the figure, what it beat", () => {
    mockReview = normal({
      training: { ...normal().training, prsHit: 3 },
    });
    renderRecap();
    expect(screen.getByText("Best moment")).toBeInTheDocument();
    expect(screen.getByText("New best")).toBeInTheDocument();
    expect(screen.getByText("Bench Press")).toBeInTheDocument();
    expect(screen.getByText("80")).toBeInTheDocument();
    expect(screen.getByText(/Previous best/).textContent).toMatch(
      /^Previous best 77\.5 kg × 8, 11 Jun$/
    );
    expect(screen.getByText(/more new bests this week/).textContent).toBe(
      "And 2 more new bests this week"
    );
  });

  it("keeps hide-the-number: the weight trend in words, never a figure", () => {
    mockProfile = { hideWeightNumber: true } as Partial<UserProfile>;
    mockReview = normal({
      body: {
        hidden: true,
        deltaKg: null,
        direction: "down",
        projectionDate: null,
      },
    });
    renderRecap();
    expect(screen.getByText("Down")).toBeInTheDocument();
    expect(screen.getByText("weight trend this week")).toBeInTheDocument();
    expect(screen.queryByText(/kg, weight trend/)).toBeNull();
  });

  /* The plan's week at the recap's size, then its days (App1 Q36). */
  it("ends on the week ahead: its figure, then each day", () => {
    mockProfile = { weekSchedule: LIFT_WEEK } as Partial<UserProfile>;
    mockReview = normal();
    renderRecap();
    expect(
      screen.getByText("lifts planned").previousElementSibling?.textContent
    ).toBe("3");
    expect(
      within(screen.getByRole("list", { name: "Your week" })).getAllByRole(
        "listitem"
      )
    ).toHaveLength(7);
  });

  /* Nothing is offered here, so the review ends on one button that agrees
     the week and closes. */
  it("with nothing offered, ends on Looks good, which closes the review", () => {
    mockReview = normal();
    renderRecap();
    fireEvent.click(screen.getByRole("button", { name: "Looks good" }));
    expect(screen.getByText("Home page")).toBeInTheDocument();
  });

  it("says a quiet week plainly, then the week ahead", () => {
    mockProfile = FREE_PLAN;
    mockReview = {
      kind: "quiet",
      range: { start: "2026-06-29", end: "2026-07-05" },
      headline: null,
      training: null,
      nutrition: null,
      body: null,
    };
    renderRecap();
    expect(slides()).toEqual([
      "A quiet week, 1 of 2",
      "The week ahead, 2 of 2",
    ]);
    expect(
      screen.getByText("Train when it suits you. Log it and it counts.")
    ).toBeInTheDocument();
  });

  it("before any review, one card that says when the first appears", () => {
    mockReview = null;
    renderRecap();
    expect(slides()).toEqual(["Your first review, 1 of 1"]);
  });

  /* Mob2 call 10 (Rev1 STATUS): before a first review exists the card
     shows the week ahead under its sentence, not a sentence alone. It
     agrees nothing yet, so it ends on Done. */
  it("before any review, shows the week ahead under its sentence", () => {
    mockProfile = { weekSchedule: LIFT_WEEK } as Partial<UserProfile>;
    mockReview = null;
    renderRecap();
    expect(slides()).toEqual(["Your first review, 1 of 1"]);
    expect(
      screen.getByRole("heading", { name: "The week ahead" })
    ).toBeInTheDocument();
    expect(screen.getByText("lifts planned")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Looks good" })).toBeNull();
  });

  it("before any review, asks nothing of a week that has not gone by", async () => {
    mockProfile = { weekSchedule: LIFT_WEEK } as Partial<UserProfile>;
    mockReview = null;
    renderRecap();
    // Long enough for the check-in's read to answer, were it asked.
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(screen.queryByText(/How did this week’s plan feel\?/)).toBeNull();
  });

  it("before any review, a free plan's week ahead says it counts what is logged", () => {
    mockProfile = FREE_PLAN;
    mockReview = null;
    renderRecap();
    expect(
      screen.getByText("Train when it suits you. Log it and it counts.")
    ).toBeInTheDocument();
  });

  describe("moving between cards", () => {
    const scrollTo = vi.fn();
    beforeEach(() => {
      scrollTo.mockClear();
      // jsdom lays nothing out and scrolls no element; give the track a
      // phone's width and a scrollTo to observe.
      Object.defineProperty(HTMLElement.prototype, "clientWidth", {
        configurable: true,
        get: () => 393,
      });
      Object.defineProperty(HTMLElement.prototype, "scrollTo", {
        configurable: true,
        value: scrollTo,
      });
    });
    afterEach(() => {
      delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
      delete (HTMLElement.prototype as { clientWidth?: unknown }).clientWidth;
      vi.unstubAllGlobals();
    });

    it("Next moves to the next card and leaves the glide to CSS", () => {
      mockReview = normal();
      renderRecap();
      fireEvent.click(screen.getByRole("button", { name: "Your best moment" }));
      expect(scrollTo).toHaveBeenCalledWith({ left: 393 });
      // No behaviour of its own: an explicit one beats Reduce Motion's
      // reset by spec. The track glides by CSS, where motion is allowed.
      expect(scrollTo.mock.calls[0][0]).not.toHaveProperty("behavior");
      expect(screen.getByRole("region", { name: "Weekly recap" })).toHaveClass(
        "motion-safe:scroll-smooth"
      );
    });

    it("the progress bars follow a swipe", () => {
      mockReview = normal();
      const { container } = renderRecap();
      const seen = () => container.querySelectorAll("[data-seen]").length;
      expect(seen()).toBe(1);
      const track = screen.getByRole("region", { name: "Weekly recap" });
      track.scrollLeft = 786;
      fireEvent.scroll(track);
      expect(seen()).toBe(3);
    });
  });

  it("closes to Home when there is nowhere to go back to", () => {
    mockReview = normal();
    renderRecap();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("Home page")).toBeInTheDocument();
  });
});

describe("WeeklyReview — sharing the week", () => {
  /* "Share your week" lived at the top of the Social feed as a "Build
     recap" card until 2026-10-01, where it pushed every post down. It
     moved here, onto the week it describes. */
  it("shares the week it reviews, in its own numbers", async () => {
    mockProfile = { displayName: "Sam" };
    mockReview = normal();
    renderRecap();
    fireEvent.click(screen.getByRole("button", { name: "Share your week" }));
    const sheet = await screen.findByTestId("share-sheet");
    expect(JSON.parse(sheet.textContent ?? "{}")).toEqual({
      template: "recap",
      handle: "Sam",
      date: "29 Jun – 5 Jul",
      sessionsCount: 4,
      distanceKm: 11,
      totalVolumeKg: 13280,
    });
  });

  it("offers nothing to share for a quiet week", () => {
    mockReview = normal({ kind: "quiet", training: null });
    renderRecap();
    expect(
      screen.queryByRole("button", { name: "Share your week" })
    ).toBeNull();
  });
});

/* The recap leads with the week's seven days (owner, 29 November 2026):
   Home's week as the first slide's picture, above its counts. */
describe("WeeklyReview — the week's seven days lead", () => {
  const week = () => screen.getByRole("list", { name: "Week of 29 June" });

  it("draws the seven days above the counts, each read out", () => {
    mockReview = normal();
    renderRecap();
    const days = within(week()).getAllByRole("listitem");
    expect(days).toHaveLength(7);
    const heard = days.map((li) => li.querySelector(".sr-only")?.textContent);
    expect(heard).toEqual([
      "Monday 29 June, completed lift",
      "Tuesday 30 June, completed run",
      "Wednesday 1 July, rest day",
      "Thursday 2 July, completed lift and completed run",
      "Friday 3 July, rest day",
      "Saturday 4 July, rest day",
      "Sunday 5 July, rest day",
    ]);
    const sessions = screen.getByText("sessions, 2 of 3 lifts and 2 runs");
    expect(
      week().compareDocumentPosition(sessions) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("draws lifts purple and runs coral, both on a day with both, a rest day a short mark", () => {
    mockReview = normal();
    renderRecap();
    const [mon, tue, wed, thu] = within(week()).getAllByRole("listitem");
    const bars = (li: HTMLElement) =>
      [...li.querySelectorAll("[data-bar]")].map((b) =>
        b.getAttribute("data-bar")
      );
    expect(bars(mon)).toEqual(["lift"]);
    expect(bars(tue)).toEqual(["run"]);
    expect(bars(wed)).toEqual(["none"]);
    // The run stands on the lift.
    expect(bars(thu)).toEqual(["run", "lift"]);
    expect(mon.querySelector("[data-bar='lift']")).toHaveClass("bg-lifting");
    expect(tue.querySelector("[data-bar='run']")).toHaveClass("bg-running");
    expect(wed.querySelector("[data-bar='none']")).toHaveClass("h-1.5");
    expect(
      (mon.querySelector("[data-bar='lift']") as HTMLElement).style.height
    ).toBe("80%");
  });

  it("raises the bars once, a day after the day before, and none under Reduce Motion", () => {
    mockReview = normal();
    const reduced = renderRecap();
    expect(document.querySelector(".ds-bar-rise")).toBeNull();
    reduced.unmount();

    motionPref.reduce = false;
    try {
      renderRecap();
      const rising = [...week().querySelectorAll<HTMLElement>(".ds-bar-rise")];
      expect(rising.map((b) => b.style.animationDelay)).toEqual([
        "200ms",
        "260ms",
        "380ms",
        "380ms",
      ]);
    } finally {
      motionPref.reduce = true;
    }
  });

  it("says how many more sessions than the week before, on a week up", () => {
    mockReview = normal({
      training: { ...normal().training, moreThanWeekBefore: 2 },
    });
    renderRecap();
    expect(document.querySelector("[data-week-before]")?.textContent).toBe(
      "2 more than the week before"
    );
  });

  it("says one more the same way", () => {
    mockReview = normal({
      training: { ...normal().training, moreThanWeekBefore: 1 },
    });
    renderRecap();
    expect(document.querySelector("[data-week-before]")?.textContent).toBe(
      "1 more than the week before"
    );
  });

  it("says a level week is as many as the week before", () => {
    mockReview = normal({
      training: { ...normal().training, moreThanWeekBefore: 0 },
    });
    renderRecap();
    expect(screen.getByText("As many as the week before")).toBeInTheDocument();
  });

  it("says nothing of the week before on a week down", () => {
    mockReview = normal();
    renderRecap();
    expect(document.querySelector("[data-week-before]")).toBeNull();
    expect(screen.queryByText(/the week before/)).toBeNull();
  });

  it("keeps its verdict and its way on docked at the slide's foot", () => {
    mockReview = normal();
    renderRecap();
    const next = screen.getByRole("button", { name: "Your best moment" });
    const foot = next.closest("[data-slide-foot]");
    // Solid, so the counts do not show through as they pass beneath it.
    expect(foot).toHaveClass(
      "sticky",
      "-bottom-5",
      "border-t",
      "bg-background"
    );
    expect(foot).toHaveTextContent("You trained more than your usual week.");
    // Under the counts, so they scroll beneath it.
    const sessions = screen.getByText("sessions, 2 of 3 lifts and 2 runs");
    expect(
      sessions.compareDocumentPosition(foot!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("keeps the slide as it was when the days were not read", () => {
    mockReview = normal({ training: { ...normal().training, days: [] } });
    renderRecap();
    expect(screen.queryByRole("list", { name: /^Week of / })).toBeNull();
    expect(
      screen.getByText("sessions, 2 of 3 lifts and 2 runs")
    ).toBeInTheDocument();
  });

  it("renders a fastest 5K running PB on the Best moment slide", () => {
    mockReview = normal({
      training: {
        ...normal().training,
        prsHit: 2,
        best: {
          kind: "run",
          metric: "fastestEffort",
          meters: 5000,
          seconds: 1380,
          date: "2026-07-04",
          previous: { meters: 5000, seconds: 1500, date: "2026-06-15" },
        },
      },
    });
    renderRecap();
    const bestSlide = screen.getByRole("group", { name: /^Best moment,/ });
    expect(within(bestSlide).getByText("Fastest 5K")).toBeInTheDocument();
    expect(within(bestSlide).getByText("23:00")).toBeInTheDocument();
    expect(within(bestSlide).getByText(/Previous best/)).toHaveTextContent(
      "Previous best 25:00, 15 Jun"
    );
    expect(bestSlide).toHaveTextContent("And 1 more new best this week");
  });

  it("renders a longest run PB in the runner's preferred distance unit", () => {
    mockReview = normal({
      training: {
        ...normal().training,
        prsHit: 1,
        best: {
          kind: "run",
          metric: "longestRun",
          meters: 16093,
          date: "2026-07-05",
          previous: { meters: 12875, date: "2026-06-20" },
        },
      },
    });
    render(
      <DistanceUnitContext.Provider value="mi">
        <MemoryRouter initialEntries={["/review"]}>
          <Routes>
            <Route path="/review" element={<WeeklyReview />} />
            <Route path="/" element={<p>Home page</p>} />
          </Routes>
        </MemoryRouter>
      </DistanceUnitContext.Provider>
    );
    const bestSlide = screen.getByRole("group", { name: /^Best moment,/ });
    expect(within(bestSlide).getByText("Longest run")).toBeInTheDocument();
    expect(within(bestSlide).getByText("10.0")).toBeInTheDocument();
    expect(within(bestSlide).getByText(/Previous best/)).toHaveTextContent(
      /8\.0 mi/
    );
  });
});
