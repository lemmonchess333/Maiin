/**
 * The weekly recap as cards (DS3): the week by its name, with its numbers
 * and its sessions, its best moment when a new best was set, the muscles
 * its lifts worked, and the week ahead. Everything the single scroll
 * carried is still here, one card at a time.
 */
import { groupText } from "@/test/localeGrouping";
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
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";
import { DistanceUnitContext } from "@/hooks/useDistanceUnit";

let mockProfile: Partial<UserProfile> | null = null;
let mockReview: unknown = null;
let mockWeek: unknown = null;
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
    week: mockWeek,
    weekKey: "2026-06-29",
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

/** The reviewed week's own sessions, as the hook hands them on: the two
 *  lifts and two runs `normal()` counts. */
const WEEK_HELD = {
  name: { title: "Week nine", kicker: "Last week", number: 9 },
  workouts: [
    savedWorkout("w1", "2026-06-29", "Push"),
    savedWorkout("w2", "2026-07-02", "Pull"),
  ],
  runs: [
    savedRun("r1", "2026-06-30", 4800),
    savedRun("r2", "2026-07-02", 6200),
  ],
};

/** A saved lift: three sets of bench press, or of a row on Pull. */
function savedWorkout(id: string, date: string, title: string) {
  const row = title === "Pull";
  return {
    id,
    date,
    notes: `${title} — Programme Week 9`,
    exercises: [
      {
        exerciseId: row ? "barbell-row" : "bench-press",
        exerciseName: row ? "Barbell Row" : "Bench Press",
        category: row ? "Back" : "Chest",
        sets: [1, 2, 3].map((setNumber) => ({
          setNumber,
          reps: 8,
          weightKg: 60,
          completed: true,
        })),
      },
    ],
  };
}

function savedRun(id: string, day: string, distance: number) {
  return {
    id,
    day,
    distance,
    duration: 1800,
    activityType: "easy",
    completedAt: new Date(`${day}T08:00:00`),
  };
}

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
      ofPlanned: null,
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
  mockWeek = null;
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

/** One of the opening page's three figures, by what it counts. */
const figure = (label: string) =>
  screen
    .getAllByRole("term")
    .find((term) => term.textContent === label)!
    .closest("div")!
    .querySelector("dd")!;
/** The card of that name. A sentence's figures are set in a face of their
 *  own, so a sentence is read from its card. */
const card = (name: string) =>
  screen.getByRole("group", { name: new RegExp(`^${name},`) });
/** Each slide's one large figure, with what it counts. */
const heroes = () =>
  [...document.querySelectorAll("[data-recap-hero]")].map((el) =>
    el.textContent?.trim()
  );
/** The ruled row of that name. */
const row = (name: string) => screen.getByText(name).closest("li")!;

describe("WeeklyReview — the recap as cards", () => {
  it("restores the scrolled session list after a delayed return, only for that visit", async () => {
    mockReview = normal();
    mockWeek = WEEK_HELD;
    function Detail() {
      const navigate = useNavigate();
      return <button onClick={() => navigate(-1)}>Back to my week</button>;
    }
    const trip = () => (
      <MemoryRouter initialEntries={["/", "/review"]}>
        <Routes>
          <Route path="/review" element={<WeeklyReview />} />
          <Route path="/run/r2" element={<Detail />} />
        </Routes>
      </MemoryRouter>
    );
    const { rerender, unmount } = render(trip());
    card("Your week").scrollTop = 399;
    const list = screen.getByRole("list", { name: "Your sessions" });
    fireEvent.click(within(list).getAllByRole("link").at(-1)!);
    mockLoading = true;
    fireEvent.click(await screen.findByText("Back to my week"));
    await waitFor(() =>
      expect(screen.queryByText("Back to my week")).toBeNull()
    );
    mockLoading = false;
    rerender(trip());
    expect(card("Your week").scrollTop).toBe(399);
    expect(mockDismiss).not.toHaveBeenCalled();
    unmount();
    renderRecap();
    expect(card("Your week").scrollTop).toBe(0);
  });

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

  it("opens on the week's name, what was done and its three figures", () => {
    mockReview = normal();
    mockWeek = WEEK_HELD;
    renderRecap();
    expect(
      screen.getByRole("heading", { name: "Week nine" })
    ).toBeInTheDocument();
    expect(card("Your week")).toHaveTextContent("2 lifts and 2 runs");
    expect(figure("sessions")).toHaveTextContent("4");
    expect(figure("kg lifted")).toHaveTextContent(groupText(13280));
    expect(figure("km run")).toHaveTextContent("11.0");
    expect(row("Longest run")).toHaveTextContent("Longest run6.2 km");
    expect(row("Food logged")).toHaveTextContent("5 of 7 days");
  });

  it("counts the sessions out of the week's planned ones", () => {
    mockReview = normal({
      training: { ...normal().training, ofPlanned: 6 },
    });
    renderRecap();
    expect(figure("of 6 sessions")).toHaveTextContent("4");
  });

  it("leaves out the longest run of a week with one", () => {
    mockReview = normal({
      training: {
        ...normal().training,
        runs: { count: 1, km: 6.2, longestKm: 6.2, planned: null },
      },
    });
    renderRecap();
    expect(screen.queryByText("Longest run")).toBeNull();
    expect(card("Your week")).toHaveTextContent("2 lifts and 1 run");
  });

  it("names a joining week by its days, and what was done in them", () => {
    mockReview = normal({ firstDays: { count: 3, start: "2026-07-03" } });
    mockWeek = {
      ...WEEK_HELD,
      name: { title: "Week one", kicker: "Your first week", number: 1 },
    };
    renderRecap();
    expect(card("Your week")).toHaveTextContent(
      "Week one2 lifts and 2 runs in your first 3 days"
    );
  });

  it("opens each session from its row with actual metrics, Monday first", () => {
    mockReview = normal();
    mockWeek = WEEK_HELD;
    renderRecap();
    const covers = [
      ...card("Your week").querySelectorAll(".review-covers img"),
    ];
    expect(covers.map((img) => img.parentElement?.dataset.coverSport)).toEqual([
      "lift",
      "run",
      "lift",
    ]);
    const strip = [...card("What you worked").querySelectorAll("a img")];
    expect(strip.map((img) => img.getAttribute("src"))).toEqual(
      covers.map((img) => img.getAttribute("src"))
    );
    expect(strip.map((img) => img.closest("a")?.getAttribute("href"))).toEqual([
      "/workout/w1",
      "/run/r1",
      "/workout/w2",
    ]);
    expect(strip[1].closest("a")).toHaveTextContent("4.8 km");
    const tiles = within(
      screen.getByRole("list", { name: "Your sessions" })
    ).getAllByRole("link");
    expect(tiles.map((tile) => tile.getAttribute("href"))).toEqual([
      "/workout/w1",
      "/run/r1",
      // Both on Thursday: the lift, then the run, as they are counted.
      "/workout/w2",
      "/run/r2",
    ]);
    // Heard as it reads, so a voice command can name it.
    expect(tiles[0]).toHaveTextContent("Mon Push");
    expect(tiles[0]).toHaveTextContent(`${groupText(1440)} kg`);
    expect(tiles[1]).toHaveTextContent("Tue Easy run");
    expect(tiles[1]).toHaveTextContent("4.8 km");
    expect(tiles[2]).toHaveTextContent("Thu Pull");
    expect(tiles[3]).toHaveTextContent("6.2 km");
    expect(tiles.every((tile) => tile.querySelector("img") === null)).toBe(
      true
    );
  });

  it("gives a session with no weight to add up no figure, never 0 kg", () => {
    const pushUps = savedWorkout("w1", "2026-06-29", "Push");
    const circuit = savedWorkout("w2", "2026-07-02", "Pull");
    mockReview = normal();
    mockWeek = {
      ...WEEK_HELD,
      workouts: [
        {
          ...pushUps,
          exercises: pushUps.exercises.map((e) => ({
            ...e,
            sets: e.sets.map((set) => ({ ...set, weightKg: 0 })),
          })),
        },
        { ...circuit, exercises: [] },
      ],
    };
    renderRecap();
    const list = screen.getByRole("list", { name: "Your sessions" });
    expect(within(list).getAllByRole("link")).toHaveLength(4);
    expect(list).toHaveTextContent("Mon Push");
    expect(list).not.toHaveTextContent(/kg/);
    expect(list).toHaveTextContent("4.8 km");
  });

  it("leaves the weight out of a week whose lifts moved none", () => {
    mockReview = normal();
    const { unmount } = renderRecap();
    expect(screen.getByText("kg lifted")).toBeInTheDocument();
    unmount();

    const base = normal();
    mockReview = {
      ...base,
      training: {
        ...base.training,
        lifts: { done: 2, planned: 3, tonnageKg: 0 },
      },
    };
    renderRecap();
    expect(screen.queryByText("kg lifted")).not.toBeInTheDocument();
    expect(screen.getByText("km run")).toBeInTheDocument();
  });

  /* The header lies on a photograph with a dark shade under it. With
     sessions the page has their photo cards and no photograph, so the shade
     lay on the bare page and the cards scrolled through the header. */
  it("keeps the photograph's header for a week with no sessions to show", () => {
    mockReview = normal();
    mockWeek = WEEK_HELD;
    const first = () => screen.getByRole("group", { name: /^Your week, 1 / });
    const { unmount } = renderRecap();
    expect(first().querySelector(".photo-hero")).toBeNull();
    expect(first().querySelector("[data-on-photo]")).toBeNull();
    expect(document.documentElement.dataset.cover).toBeUndefined();
    unmount();

    mockWeek = { ...WEEK_HELD, workouts: [], runs: [] };
    renderRecap();
    expect(first().querySelector(".photo-hero")).not.toBeNull();
    expect(first().querySelector("[data-on-photo]")).not.toBeNull();
    expect(document.documentElement.dataset.cover).toBe("top");
  });

  it("shows a week with food in it and no training on its plain page", () => {
    mockReview = normal({ training: null, headline: null });
    mockWeek = { ...WEEK_HELD, workouts: [], runs: [] };
    renderRecap();
    expect(
      screen.getByRole("heading", { name: "Your week" })
    ).toBeInTheDocument();
    expect(row("Food logged")).toHaveTextContent("5 of 7 days");
    expect(
      screen.queryByRole("button", { name: "Share your week" })
    ).toBeNull();
    expect(slides()).toEqual(["Your week, 1 of 2", "The week ahead, 2 of 2"]);
  });

  /* Owner, 26 December 2026: the muscles the week's lifts worked have a
     page of their own, between its best moment and the week ahead. */
  it("gives the muscles the week worked a page, named by what did the most", () => {
    mockReview = normal();
    mockWeek = WEEK_HELD;
    renderRecap();
    expect(slides()).toEqual([
      "Your week, 1 of 4",
      "Best moment, 2 of 4",
      "What you worked, 3 of 4",
      "The week ahead, 4 of 4",
    ]);
    const page = screen.getByRole("group", { name: /^What you worked,/ });
    expect(within(page).getByRole("heading").textContent).toMatch(
      /^You worked \d+ of 14 muscle groups$/
    );
    expect(page).toHaveTextContent(/did the most, with 3 sets/);
    expect(within(page).getByRole("img").getAttribute("aria-label")).toMatch(
      /^Main work: .*chest.*\. Helping: /
    );
    // The page before it names it; it names the one after.
    expect(
      screen.getByRole("button", { name: "What you worked" })
    ).toBeInTheDocument();
    expect(
      within(page).getByRole("button", { name: "The week ahead" })
    ).toBeInTheDocument();
  });

  it("has no muscles page in a week of runs alone", () => {
    mockReview = normal({
      training: {
        ...normal().training,
        lifts: null,
        prsHit: null,
        best: null,
      },
    });
    mockWeek = { ...WEEK_HELD, workouts: [] };
    renderRecap();
    expect(slides()).toEqual(["Your week, 1 of 2", "The week ahead, 2 of 2"]);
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
      const lifted = figure("kg lifted");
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
    expect(row("Weight trend")).not.toHaveTextContent(/\d|kg/);
  });

  /* What the plan holds, then its days, a tap away (App1 Q36). */
  it("ends on the week ahead: what it plans, then each day", () => {
    mockProfile = { weekSchedule: LIFT_WEEK } as Partial<UserProfile>;
    mockReview = normal();
    renderRecap();
    expect(card("The week ahead")).toHaveTextContent("3 lifts this week");
    fireEvent.click(screen.getByRole("button", { name: "See all seven days" }));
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
    expect(heroes()).toEqual(["3 lifts"]);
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
      // Last week by the time it is shared: never "This week".
      recapTitle: "My week",
      week: [],
    });
  });

  it("hands the card the week's sessions, for the weekly print", async () => {
    mockReview = normal();
    mockWeek = WEEK_HELD;
    renderRecap();
    fireEvent.click(screen.getByRole("button", { name: "Share your week" }));
    const sheet = await screen.findByTestId("share-sheet");
    const { week } = JSON.parse(sheet.textContent ?? "{}");
    expect(week).toHaveLength(
      WEEK_HELD.workouts.length + WEEK_HELD.runs.length
    );
  });

  it("offers nothing to share for a quiet week", () => {
    mockReview = normal({ kind: "quiet", training: null });
    renderRecap();
    expect(
      screen.queryByRole("button", { name: "Share your week" })
    ).toBeNull();
  });
});

/* The week against the one before it (§14n rule 47), and its page's foot. */
describe("WeeklyReview — the week before, and the foot", () => {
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
    const sessions = screen.getAllByRole("term")[0];
    expect(
      sessions.compareDocumentPosition(foot!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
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
