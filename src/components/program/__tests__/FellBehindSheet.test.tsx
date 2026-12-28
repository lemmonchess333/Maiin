/**
 * FellBehindSheet contract tests.
 *
 * Run9 phase-3 (Slice DE) reframe — the three plan actions collapsed to one
 * primary + one route:
 *   1. Realign my plan → re-anchor to today (keep race date)
 *   2. My race moved → → route to the date editor
 *   3. Not now → dismiss
 *
 * Plus the race-mode gating: realign / race-moved only render when the user is
 * in race_prep mode with a raceGoal. Structured-mode users only see "Not now"
 * (their plan has no "race" concept).
 */
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";

/* The reach is `raceLongRunReach`'s suite, on the real engine; here, the
   sheet's words and order for whatever it answers. */
const reachStub = vi.hoisted(() => ({
  value: null as RaceLongRunReach | null,
}));
vi.mock("@/features/program/raceWeeksAhead", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/program/raceWeeksAhead")
  >()),
  raceLongRunReach: () => reachStub.value,
}));
/* Whether a rebuild changes the week is `rebuildPreview.test.ts`'s, on the
   real engine; here, what the sheet does with the answer. */
const rebuildStub = vi.hoisted(() => ({ changes: true }));
vi.mock("@/features/program/rebuildPreview", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/program/rebuildPreview")
  >()),
  rebuildChangesWeek: () => rebuildStub.changes,
}));
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import FellBehindSheet from "../FellBehindSheet";
import type { RaceLongRunReach } from "@/features/program/runPlanTiming";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { ProgramState } from "@/features/program/programTypes";
import {
  APPLIED,
  type ProgramOutcome,
} from "@/features/program/programOutcome";

function basePrompt() {
  return {
    weekKey: "2026-05-24",
    completedRatio: 0.25,
    realRunCount: 1,
    weeklyTarget: 4,
  };
}

function setup({
  raceModeActive = true,
  recentLayoff = "none",
  raceReach = null,
}: {
  raceModeActive?: boolean;
  recentLayoff?: "none" | "gap" | "detrained";
  raceReach?: ComponentProps<typeof FellBehindSheet>["raceReach"];
} = {}) {
  const dismissFellBehindPrompt = vi.fn(async () => APPLIED);
  const realignRacePlan = vi.fn(async () => {});
  const onRaceMoved = vi.fn();
  const onClose = vi.fn();
  render(
    <FellBehindSheet
      open={true}
      onClose={onClose}
      prompt={basePrompt()}
      dismissFellBehindPrompt={dismissFellBehindPrompt}
      realignRacePlan={realignRacePlan}
      onRaceMoved={onRaceMoved}
      raceModeActive={raceModeActive}
      recentLayoff={recentLayoff}
      raceReach={raceReach}
    />
  );
  return {
    dismissFellBehindPrompt,
    realignRacePlan,
    onRaceMoved,
    onClose,
  };
}

describe("FellBehindSheet", () => {
  beforeEach(() => {
    rebuildStub.changes = true;
    vi.useRealTimers();
  });

  it("renders the prior-week summary (real runs / target / percent)", () => {
    setup();
    // "Last week" appears in both the eyebrow + the sr-only
    // Drawer.Title — getAllBy + length check is safer than getBy.
    expect(screen.getAllByText(/Last week/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/1 of 4 runs/i)).toBeInTheDocument();
    expect(screen.getByText(/\(25%\)/)).toBeInTheDocument();
  });

  it("renders all three actions when race mode is active", () => {
    setup({ raceModeActive: true });
    expect(
      screen.getByRole("button", { name: /Realign my plan/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /My race moved/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Not now/i })
    ).toBeInTheDocument();
  });

  it("hides realign + race-moved when race mode is NOT active (structured / freeform)", () => {
    setup({ raceModeActive: false });
    expect(
      screen.queryByRole("button", { name: /Realign my plan/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /My race moved/i })
    ).not.toBeInTheDocument();
    // "Not now" stays — it's the universal dismissal path.
    expect(
      screen.getByRole("button", { name: /Not now/i })
    ).toBeInTheDocument();
  });

  it("tapping Realign calls realignRacePlan then closes", async () => {
    const { realignRacePlan, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Realign my plan/i }));
    await waitFor(() => {
      expect(realignRacePlan).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("tapping My race moved calls onRaceMoved then closes", async () => {
    const { onRaceMoved, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: /My race moved/i }));
    await waitFor(() => {
      expect(onRaceMoved).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("tapping Not now calls dismissFellBehindPrompt then closes", async () => {
    const { dismissFellBehindPrompt, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Not now/i }));
    await waitFor(() => {
      expect(dismissFellBehindPrompt).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("disables all buttons during an in-flight action (double-tap guard)", async () => {
    // Hold the writer open so we can observe the disabled state: a 50 ms
    // timer had run out by the second tap on a busy machine.
    let finish: (outcome: ProgramOutcome) => void = () => {};
    const dismissFellBehindPrompt = vi.fn(
      () =>
        new Promise<ProgramOutcome>((resolve) => {
          finish = resolve;
        })
    );
    const realignRacePlan = vi.fn(async () => {});
    const onRaceMoved = vi.fn();
    const onClose = vi.fn();
    render(
      <FellBehindSheet
        open={true}
        onClose={onClose}
        prompt={basePrompt()}
        dismissFellBehindPrompt={dismissFellBehindPrompt}
        realignRacePlan={realignRacePlan}
        onRaceMoved={onRaceMoved}
        raceModeActive={true}
        recentLayoff="none"
      />
    );
    const skipBtn = screen.getByRole("button", { name: /Not now/i });
    fireEvent.click(skipBtn);
    // The skip button now shows the "Dismissing…" state.
    await waitFor(() => {
      expect(screen.getByText(/Dismissing/i)).toBeInTheDocument();
    });
    // Other buttons are disabled — a second click on Realign shouldn't fire.
    fireEvent.click(screen.getByRole("button", { name: /Realign my plan/i }));
    expect(realignRacePlan).not.toHaveBeenCalled();
    finish(APPLIED);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

/**
 * Run15 packet — the detrained register (voice call made 2026-08-08).
 *
 * A 3+ week layoff is not a scheduling miss, so the sheet drops the
 * missed-runs scoreboard for a welcome-back register and relabels the
 * primary to match what realign will actually produce (the generator's
 * detrained branch: easy running first, long run rebuilt gradually —
 * `recentLayoff` is threaded through every regen site). The ACTION is
 * pinned identical: same realignRacePlan writer, only the words change.
 */
describe("FellBehindSheet — detrained register", () => {
  it("swaps the scoreboard for the welcome-back register and relabels the primary", () => {
    setup({ recentLayoff: "detrained" });
    expect(screen.getAllByText(/Welcome back/i).length).toBeGreaterThan(0);
    // The missed-runs ledger must NOT render for a returning runner.
    expect(screen.queryByText(/1 of 4 runs/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\(25%\)/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/It’s been a while between runs/i)
    ).toBeInTheDocument();
    // The body promises exactly what the detrained regen branch produces.
    expect(
      screen.getByText(/eases you back in with easy running first/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Rebuild my plan/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Realign my plan/i })
    ).not.toBeInTheDocument();
  });

  it("Rebuild fires the SAME realign writer — the copy changes, the action doesn't", async () => {
    const { realignRacePlan, onClose } = setup({ recentLayoff: "detrained" });
    fireEvent.click(screen.getByRole("button", { name: /Rebuild my plan/i }));
    await waitFor(() => {
      expect(realignRacePlan).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("non-race detrained users get the ease-back line, not the static-target line", () => {
    setup({ recentLayoff: "detrained", raceModeActive: false });
    expect(
      screen.getByText(/a couple of short, easy runs this week/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Your weekly target stays the same/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Rebuild my plan/i })
    ).not.toBeInTheDocument();
  });

  it("a short gap keeps the standard register — only detrained flips the voice", () => {
    setup({ recentLayoff: "gap" });
    expect(screen.getByText(/1 of 4 runs/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Realign my plan/i })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Welcome back/i)).not.toBeInTheDocument();
  });
});

/**
 * Run15 (deep dive D11): back from a layoff with the race too close for the
 * plan to build the long run up to it. The sheet says how far each is and
 * leads with moving the race; the rebuild stays one tap below, the same
 * writer as ever.
 */
describe("FellBehindSheet — a race out of reach", () => {
  const half = (unit?: "km" | "mi") => ({
    profile: {
      uid: "u",
      runMode: "race_prep",
      raceGoal: { distance: "half", targetDate: "2026-12-20" },
      ...(unit ? { preferredDistanceUnit: unit } : {}),
    } as unknown as UserProfile,
    programState: null,
    recentRuns: [],
    today: "2026-11-13",
  });
  beforeEach(() => {
    reachStub.value = { longestKm: 12, raceKm: 21.1, fullKm: 20 };
  });
  const choiceNames = () =>
    screen.getAllByRole("button").map((b) => b.textContent?.trim() ?? "");

  it("says how far the long run gets and how far the race is", () => {
    setup({ recentLayoff: "detrained", raceReach: half() });
    expect(
      screen.getByText(
        "By race day your long run gets to 12 km. A half marathon is 21.1 km. Moving the race gives your running time to build up to it, or rebuild the plan and keep the date."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/eases you back in with easy running first/i)
    ).not.toBeInTheDocument();
  });

  it("says a long run by time in minutes, as no pace is known (C1)", () => {
    reachStub.value = {
      longestKm: 12,
      longestMinutes: 75,
      raceKm: 21.1,
      fullKm: 20,
    };
    setup({ recentLayoff: "detrained", raceReach: half() });
    expect(
      screen.getByText(/gets to 1 h 15 min\. A half marathon is 21\.1 km\./)
    ).toBeInTheDocument();
  });

  it("in miles for a reader in miles", () => {
    setup({ recentLayoff: "detrained", raceReach: half("mi") });
    expect(
      screen.getByText(/gets to 7\.5 mi\. A half marathon is 13\.1 mi\./)
    ).toBeInTheDocument();
  });

  it("leads with moving the race, the rebuild one tap below", () => {
    setup({ recentLayoff: "detrained", raceReach: half() });
    const names = choiceNames();
    const move = names.findIndex((n) => /Move my race/.test(n));
    const rebuild = names.findIndex((n) => /Rebuild my plan/.test(n));
    expect(move).toBeGreaterThanOrEqual(0);
    expect(rebuild).toBe(move + 1);
  });

  it("each choice keeps its writer", async () => {
    const first = setup({ recentLayoff: "detrained", raceReach: half() });
    fireEvent.click(screen.getByRole("button", { name: /Move my race/i }));
    await waitFor(() => expect(first.onRaceMoved).toHaveBeenCalled());
    expect(first.realignRacePlan).not.toHaveBeenCalled();
  });

  it("keeps the rebuild first for a race in reach", () => {
    reachStub.value = { longestKm: 20, raceKm: 21.1, fullKm: 20 };
    setup({ recentLayoff: "detrained", raceReach: half() });
    expect(screen.queryByText(/By race day/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Move my race/i })
    ).not.toBeInTheDocument();
  });

  it("says nothing of it outside the welcome-back register", () => {
    setup({ recentLayoff: "gap", raceReach: half() });
    expect(screen.queryByText(/By race day/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /My race moved/i })
    ).toBeInTheDocument();
  });
});

/**
 * A2: opening the app after a break rebuilds the week for the return
 * before this sheet shows, so a rebuild has nothing left to change and a
 * score of the week away says nothing.
 */
describe("FellBehindSheet, once the week is already eased", () => {
  beforeEach(() => {
    reachStub.value = null;
  });
  /** Back on Monday 16 November, the week's sessions `hard`. */
  const eased = (
    daysOff: number,
    today = "2026-11-18",
    hard = 0
  ): ComponentProps<typeof FellBehindSheet>["raceReach"] => ({
    programState: {
      runPlan: {
        comingBack: { back: "2026-11-16", lastRun: "2026-10-30", daysOff },
      },
      runDays: Array.from({ length: hard }, () => ({
        weekKey: localWeekKey(parseLocalDate(today)),
        templateId: "4x1k",
        date: today,
      })),
    } as never,
    profile: {} as UserProfile,
    recentRuns: [],
    today,
  });

  it.each([
    [12, 0, "This week is already easier", /eases you back in and builds/],
    [28, 0, "This week is already easier", /eases you back in/],
    [
      8,
      1,
      "This week has one harder session",
      /starts with an easy run and holds one harder session\. Then/,
    ],
    [8, 0, "This week is already easier", /starts with an easy run\. Then/],
  ] as const)(
    "%i days off, %i hard sessions: says so, with no score and no rebuild",
    (daysOff, hard, line, body) => {
      setup({
        recentLayoff: "gap",
        raceReach: eased(daysOff, "2026-11-18", hard),
      });
      expect(screen.getByText(line)).toBeInTheDocument();
      expect(screen.getByText(body)).toBeInTheDocument();
      expect(screen.queryByText(/of 4 runs/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Realign|Rebuild/ })
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /race/i })).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Not now/i })
      ).toBeInTheDocument();
    }
  );

  it("the week after says it holds one harder session", () => {
    setup({ recentLayoff: "gap", raceReach: eased(12, "2026-11-25", 1) });
    expect(
      screen.getByText("This week has one harder session")
    ).toBeInTheDocument();
  });

  it("leads with moving a race it can't build up to, and offers no rebuild", () => {
    reachStub.value = { longestKm: 12, raceKm: 21.1, fullKm: 20 };
    const { onRaceMoved } = setup({
      recentLayoff: "detrained",
      raceReach: {
        ...eased(28)!,
        profile: { raceGoal: { distance: "half" } } as UserProfile,
      },
    });
    expect(screen.getByText(/By race day/).textContent).not.toMatch(/rebuild/);
    fireEvent.click(screen.getByRole("button", { name: /Move my race/i }));
    expect(onRaceMoved).toHaveBeenCalled();
  });

  it("the weeks after are back to the plan's own register", () => {
    setup({ recentLayoff: "gap", raceReach: eased(12, "2026-12-02") });
    expect(screen.getByText(/1 of 4 runs/)).toBeInTheDocument();
  });
});

/**
 * The race plan's run return (`runReturn.ts`) opens this sheet for a
 * runner three weeks or more away whom the weekly check has not flagged.
 * There is no server prompt then, so no week's ledger: the sheet must be
 * in its welcome-back register, offer the same rebuild, and report the
 * answer under the surface that opened it.
 */
describe("FellBehindSheet — opened by the run return", () => {
  function setupReturn(recentLayoff: "none" | "detrained" = "detrained") {
    const dismissFellBehindPrompt = vi.fn(async () => APPLIED);
    const realignRacePlan = vi.fn(async () => {});
    const onClose = vi.fn();
    render(
      <FellBehindSheet
        open={true}
        onClose={onClose}
        dismissFellBehindPrompt={dismissFellBehindPrompt}
        realignRacePlan={realignRacePlan}
        onRaceMoved={vi.fn()}
        raceModeActive={true}
        recentLayoff={recentLayoff}
        surface="run-return"
      />
    );
    return { dismissFellBehindPrompt, realignRacePlan, onClose };
  }

  it("speaks in the welcome-back register and offers the rebuild", async () => {
    const { realignRacePlan, onClose } = setupReturn();
    expect(
      screen.getByText(/It’s been a while between runs/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/ of .* runs \(/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Rebuild my plan/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(realignRacePlan).toHaveBeenCalledTimes(1);
  });

  it("keeps that register before the layoff read lands", () => {
    // Home's layoff read is "none" until it lands; with no ledger to show
    // the sheet still greets rather than drawing an empty scoreboard.
    setupReturn("none");
    expect(
      screen.getByText(/It’s been a while between runs/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Rebuild my plan/i })
    ).toBeInTheDocument();
  });

  it("reports the answer under the run return", async () => {
    const lifecycle = await import("@/lib/lifecycleAnalytics");
    const track = vi.spyOn(lifecycle, "track").mockImplementation(() => {});
    try {
      const { onClose } = setupReturn();
      fireEvent.click(screen.getByRole("button", { name: /Not now/i }));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(track).toHaveBeenCalledWith("return_choice", {
        returnSurface: "run-return",
        choice: "skip",
      });
    } finally {
      track.mockRestore();
    }
  });
});

/* Run24 (11), deep dive D14: the weekly check from the long runs done
   opens the sheet in its race register, with the runner's longest run,
   what it builds to and the race, and moving the race first. */
describe("FellBehindSheet — the race register", () => {
  function setupCheck(unit: "km" | "mi" = "km") {
    const dismissFellBehindPrompt = vi.fn(async () => APPLIED);
    const realignRacePlan = vi.fn(async () => {});
    const onRaceMoved = vi.fn();
    const onClose = vi.fn();
    render(
      <FellBehindSheet
        open={true}
        onClose={onClose}
        dismissFellBehindPrompt={dismissFellBehindPrompt}
        realignRacePlan={realignRacePlan}
        onRaceMoved={onRaceMoved}
        raceModeActive={true}
        recentLayoff="none"
        surface="race-check"
        raceCheck={{
          longestKm: 4,
          reachKm: 12,
          raceKm: 42.2,
          distance: "marathon",
          unit,
        }}
      />
    );
    return { realignRacePlan, onRaceMoved, onClose };
  }

  it("gives the longest run, what it builds to and the race", () => {
    setupCheck();
    expect(
      screen.getByText("Your longest run in 30 days: 4 km")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /your long run gets to about 12 km before the taper\. A marathon is 42\.2 km\./
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/ of .* runs \(/i)).not.toBeInTheDocument();
  });

  /* Owner, 28 November: no "Safe next long run cap … +10%" line (#3529).
     It made a safety claim the owner keeps, from the 10% rule the running
     handoff does not adopt, and Run24 (6) keeps the ramp off screen. */
  it("names no long-run cap or ramp rule", () => {
    setupCheck();
    expect(
      screen.getByText("Your longest run in 30 days: 4 km")
    ).toBeInTheDocument();
    expect(screen.queryByText(/cap/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/10%/)).not.toBeInTheDocument();
  });

  it("leads with moving the race, and keeps the realign one tap below", async () => {
    const { onRaceMoved, onClose } = setupCheck();
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons.indexOf("Move my race →")).toBeLessThan(
      buttons.indexOf("Realign my plan")
    );
    fireEvent.click(screen.getByRole("button", { name: /Move my race/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRaceMoved).toHaveBeenCalledTimes(1);
  });

  it("says the distances in miles for a reader in miles", () => {
    setupCheck("mi");
    expect(
      screen.getByText(/Your longest run in 30 days: 2\.5 mi/)
    ).toBeInTheDocument();
  });
});

describe("sport-coding — the return sheets are two colours, not one", () => {
  /* The Run return sheet's main CTA was `primary` (purple), the same as
     the LIFT return sheet's, while its own icon was `text-running`. So
     the one element on the sheet that was not sport-coded was the
     largest. Caught by capturing both sheets and putting them side by
     side; nothing pinned the variant, so a revert would have been
     silent.

     Asserted in BOTH directions on purpose. "The run CTA is coral" alone
     is satisfied by painting every CTA coral, which would break the
     lifting side of the same rule — and the lift sheet is the reason the
     mismatch was visible at all. */
  const read = (rel: string) =>
    readFileSync(new URL(rel, import.meta.url), "utf8");

  it("the run sheet's main action takes the sport variant", () => {
    expect(read("../FellBehindSheet.tsx")).toMatch(
      /variant:\s*"sport" as const/
    );
  });

  it("and the lift sheet's stays primary", () => {
    // Its main action is whichever choice it puts first (Lift4 (11)), and
    // that one takes the primary variant.
    expect(read("../LiftReturnSheet.tsx")).toMatch(/variant:[^\n]*"primary"/);
    expect(read("../LiftReturnSheet.tsx")).not.toMatch(/"sport"/);
  });

  it("the run sheet still declares itself running elsewhere", () => {
    /* The icon is what makes the CTA's colour a MISMATCH rather than a
       preference. If this ever stops being a running surface, the rule
       above stops applying and this test should be the one that says so. */
    expect(read("../FellBehindSheet.tsx")).toMatch(/text-running/);
  });
});

/** D3: a button that gives the same week back is not offered. */
describe("FellBehindSheet — a rebuild that would change nothing", () => {
  beforeEach(() => {
    rebuildStub.changes = false;
    reachStub.value = null;
  });
  const reach = {
    profile: {
      uid: "u",
      runMode: "race_prep",
      raceGoal: { distance: "half", targetDate: "2026-12-20" },
    } as unknown as UserProfile,
    programState: null,
    recentRuns: [],
    today: "2026-09-14",
  };

  it("offers a lighter week in the realign's place after a missed one", async () => {
    const { onRaceMoved } = setup({ recentLayoff: "none", raceReach: reach });
    fireEvent.click(
      screen.getByRole("button", { name: "Make this week easier" })
    );
    await waitFor(() =>
      expect(onRaceMoved).toHaveBeenCalledWith("/program?tab=run&adjust=1")
    );
  });

  it.each(["none", "detrained"] as const)(
    "has no Realign or Rebuild, and says why (%s)",
    (recentLayoff) => {
      setup({ recentLayoff, raceReach: reach });
      expect(
        screen.queryByRole("button", { name: /Rebuild|Realign/i })
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(
          recentLayoff === "detrained"
            ? "Your plan already starts from where you are."
            : "This week’s runs stay as planned. If that’s too much, you can make the week easier."
        )
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /My race moved/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Not now/i })
      ).toBeInTheDocument();
    }
  );

  it("keeps the button, and says nothing of it, where the week changes", () => {
    rebuildStub.changes = true;
    setup({ recentLayoff: "detrained", raceReach: reach });
    expect(
      screen.getByRole("button", { name: /Rebuild my plan/i })
    ).toBeInTheDocument();
    expect(screen.queryByText(/already starts from/)).not.toBeInTheDocument();
  });
});

/** D3: back from a break with no build week left, the sheet is about the
 *  race. Who is asked is `nearRace.test.ts`'s. */
describe("FellBehindSheet — a race with no week left to build in", () => {
  const TODAY = "2026-09-14";
  const day = (n: number) =>
    localDateString(addLocalDays(parseLocalDate(TODAY), n));

  function setupNear(
    inDays: number,
    distance = "half",
    pause?: "ill" | "stopped" | "sore" | "cold"
  ) {
    const raceGoal = { distance, targetDate: day(inDays) };
    const props = {
      onClose: vi.fn(),
      dismissFellBehindPrompt: vi.fn(async () => APPLIED),
      realignRacePlan: vi.fn(async () => {}),
      onRaceMoved: vi.fn(),
      onRunEasy: vi.fn(async () => {}),
    };
    render(
      <FellBehindSheet
        open
        prompt={basePrompt()}
        raceModeActive
        recentLayoff="gap"
        raceReach={{
          profile: { runMode: "race_prep", raceGoal } as unknown as UserProfile,
          programState: {
            runPlan: {
              mode: "race_prep",
              raceGoal,
              ...(pause && {
                pause: { kind: pause, since: day(-16), askedWeek: day(-7) },
              }),
            },
          } as unknown as ProgramState,
          recentRuns: [16, 18, 20].map((n) => ({
            date: day(-n),
            distance: 8000,
            duration: 2880,
          })),
          today: TODAY,
        }}
        {...props}
      />
    );
    return props;
  }
  const tap = async (name: string) =>
    fireEvent.click(await screen.findByRole("button", { name }));
  const names = () =>
    screen.getAllByRole("button").map((b) => b.textContent?.trim());
  const RACE_CHOICES = [
    "Run it easy",
    "Move my race",
    "Skip this race",
    "Not now",
  ];

  it.each([
    [5, "10k"],
    [12, "half"],
    [20, "marathon"],
  ])(
    "asks about illness first, then offers three ways, %i days out",
    async (inDays, distance) => {
      setupNear(inDays, distance);
      expect(screen.getByText("Have you been ill?")).toBeInTheDocument();
      expect(names()).toEqual(["No", "Yes", "Not now"]);
      await tap("No");
      expect(await screen.findByText("Your race")).toBeInTheDocument();
      expect(
        screen.getAllByText(new RegExp(`Your race is in ${inDays} days`)).length
      ).toBeGreaterThan(0);
      expect(names()).toEqual(RACE_CHOICES);
      expect(screen.queryByText(/Realign|Rebuild|1 of 4 runs/)).toBeNull();
    }
  );

  it("offers a build week's runner the usual sheet", () => {
    setupNear(34);
    expect(screen.queryByText("Have you been ill?")).toBeNull();
    expect(screen.getByText(/1 of 4 runs/)).toBeInTheDocument();
  });

  it("says not to race after a fever or chest symptoms in the last 7 days", async () => {
    const { onRunEasy, onRaceMoved } = setupNear(12);
    await tap("Yes");
    expect(
      await screen.findByText("Any fever or chest symptoms in the last 7 days?")
    ).toBeInTheDocument();
    await tap("Yes");
    expect(await screen.findByText("Don’t race this one")).toBeInTheDocument();
    expect(
      screen.getByText("Ask your doctor before you run hard again.")
    ).toBeInTheDocument();
    // The plan's runs are still on: the way to say so to the plan is here.
    expect(names()).toEqual([
      "Move my race",
      "Skip this race",
      "Take my runs off",
      "Not now",
    ]);
    expect(onRunEasy).not.toHaveBeenCalled();
    await tap("Take my runs off");
    await waitFor(() =>
      expect(onRaceMoved).toHaveBeenCalledWith("/program?tab=run&adjust=ill")
    );
  });

  it("puts moving the race first for someone it still hurts, and asks a cold about the fever", async () => {
    setupNear(12, "half", "sore");
    expect(screen.getByText(/It still hurts to run/)).toBeInTheDocument();
    expect(names()).toEqual([
      "Move my race",
      "Run it easy",
      "Skip this race",
      "Not now",
    ]);
    cleanup();
    setupNear(5, "10k", "cold");
    expect(screen.getByText(/Any fever or chest symptoms/)).toBeInTheDocument();
    await tap("No");
    expect(
      await screen.findByText("You’ve said you have a cold.")
    ).toBeInTheDocument();
  });

  it("offers the three ways to someone who was ill without either", async () => {
    setupNear(12);
    await tap("Yes");
    await screen.findByText(/Any fever or chest symptoms/);
    await tap("No");
    await waitFor(() => expect(names()).toEqual(RACE_CHOICES));
  });

  it("asks someone who has said they are ill neither question", () => {
    setupNear(12, "half", "ill");
    expect(screen.getByText("Don’t race this one")).toBeInTheDocument();
    expect(names()).toEqual(["Move my race", "Skip this race", "Not now"]);
  });

  it("offers no easy race to someone it hurts to run", () => {
    setupNear(12, "half", "stopped");
    expect(names()).toEqual(["Move my race", "Skip this race", "Not now"]);
  });

  it("Run it easy saves it, and stays open when it didn’t land", async () => {
    const props = setupNear(12);
    props.onRunEasy.mockRejectedValueOnce(new Error("offline"));
    await tap("No");
    await tap("Run it easy");
    await waitFor(() => expect(props.onRunEasy).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Run it easy" })
      ).not.toBeDisabled()
    );
    expect(props.onClose).not.toHaveBeenCalled();
    await tap("Run it easy");
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  });

  it("Move and Skip each open the run plan their own way", async () => {
    const props = setupNear(12);
    await tap("No");
    await tap("Move my race");
    expect(props.onRaceMoved).toHaveBeenLastCalledWith("/settings/run-plan");
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    await tap("Skip this race");
    await waitFor(() =>
      expect(props.onRaceMoved).toHaveBeenLastCalledWith(
        "/settings/run-plan?goal=keep_fit"
      )
    );
  });

  it("sends no word of an illness to analytics", () => {
    const src = readFileSync(
      "src/components/program/NearRaceSheet.tsx",
      "utf8"
    );
    const reports = [...src.matchAll(/report\("(\w+)"\)/g)].map((m) => m[1]);
    expect(new Set(reports)).toEqual(
      new Set(["easy_race", "shift", "skip_race", "skip", "dismissed"])
    );
  });
});

/** D3: "Plan for three?" in place of a fourth short week's realign. */
describe("FellBehindSheet — three short weeks of four", () => {
  const TODAY = "2026-09-14";
  const day = (n: number) =>
    localDateString(addLocalDays(parseLocalDate(TODAY), n));
  beforeEach(() => {
    localStorage.clear();
    rebuildStub.changes = true;
  });

  function setupShortWeeks() {
    const done = [3, 2, 2, 2];
    const raceGoal = { distance: "half", targetDate: day(70) };
    const props = {
      onClose: vi.fn(),
      dismissFellBehindPrompt: vi.fn(async () => APPLIED),
      realignRacePlan: vi.fn(async () => {}),
      onRaceMoved: vi.fn(),
      onRunEasy: vi.fn(async () => {}),
    };
    return {
      props,
      ...render(
        <FellBehindSheet
          open
          prompt={{ ...basePrompt(), realRunCount: 2, weeklyTarget: 5 }}
          raceModeActive
          recentLayoff="none"
          raceReach={{
            profile: {
              runMode: "race_prep",
              raceGoal,
              weeklyRunDaysTarget: 5,
            } as unknown as UserProfile,
            programState: {
              runPlan: { mode: "race_prep", raceGoal },
              runWeekHistory: done.map((_, i) => ({
                weekKey: day(-28 + 7 * i),
                runDays: [0, 1, 2, 3, 4].map((d) => ({
                  id: `${i}-${d}`,
                  date: day(-28 + 7 * i + d),
                })),
              })),
            } as unknown as ProgramState,
            recentRuns: done.flatMap((count, i) =>
              Array.from({ length: count }, (_, r) => ({
                date: day(-28 + 7 * i + r),
                distance: 6000,
                duration: 2100,
              }))
            ),
            today: TODAY,
          }}
          {...props}
        />
      ),
    };
  }

  it("asks whether to plan for what they run, and opens the plan on it", async () => {
    const { props } = setupShortWeeks();
    expect(
      screen.getByText(
        "You’ve been running two or three times a week. Plan for three? Your plan has five runs a week."
      )
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Plan for three" }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect(props.onRaceMoved).toHaveBeenCalledWith(
      "/settings/run-plan?runDays=3"
    );
  });

  it("asks once a block", async () => {
    const first = setupShortWeeks();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(first.props.onClose).toHaveBeenCalled());
    first.unmount();
    setupShortWeeks();
    expect(
      screen.queryByRole("button", { name: "Plan for three" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Realign my plan/ })
    ).toBeInTheDocument();
  });
});
