/**
 * The saved finish screen's order (Pol1): the badge a session earned sits
 * with its new bests on the first screen, and Done comes last, pinned in
 * thumb reach. Done used to sit halfway down with the badge below it, so
 * tapping Done, the obvious move, sent the badge to Home instead of
 * opening it where FW1 says a session's badge opens.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { finishKicker } from "@/lib/finishMoment";
import type { ProgramExercise } from "@/features/program/programTypes";
import type { SetPR } from "@/lib/prTracking";
import { LiftUnitContext } from "@/hooks/useLiftUnit";
import type { ReactNode } from "react";
import type { SessionWeekRead } from "@/hooks/useSessionWeek";
import type { UserProfile } from "@/lib/auth";
import type { Workout } from "@/lib/savedWorkouts";
import { sessionWeek } from "@/lib/sessionWeek";
import { liftSessionDay } from "@/lib/liftCompletion";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";

const motionPref = vi.hoisted(() => ({ reduce: true }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => motionPref.reduce,
}));
const hapticMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/haptic", () => ({ haptic: hapticMock }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    profile: { preferredWeightUnit: "kg" },
    user: { uid: "u1" },
  }),
}));
vi.mock("@/components/workout/SessionShareRow", () => ({
  default: () => null,
}));
vi.mock("@/components/workout/ReminderOffer", () => ({
  default: () => <p>Remind you before your next session?</p>,
}));
vi.mock("@/hooks/RemindersProvider", () => ({
  useStreakReminder: () => ({
    prefs: { enabled: false },
    loading: false,
    updatePrefs: vi.fn(),
    requestPermission: vi.fn(),
  }),
}));
const streaks = vi.hoisted(() => ({
  newBadge: null as { id: string; name: string } | null,
}));
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({
    newBadge: streaks.newBadge,
    dismissNewBadge: vi.fn(),
  }),
}));
/* The seal itself is BadgeEarnedModal's to test; here it only has to be
   somewhere on the screen. */
vi.mock("@/features/streaks/BadgeEarnedModal", () => ({
  BadgeEarnedContent: ({ badge }: { badge: { name: string } }) => (
    <div data-testid="session-badge">{badge.name}</div>
  ),
}));

/* What the finish screen hands its share card, read without drawing the
   card; the other ways to share it, under the card, are drawn. */
const shareCard = vi.hoisted(() => ({
  data: null as null | Record<string, unknown>,
}));
vi.mock("@/components/share/ShareCardSheet", () => ({
  default: ({
    data,
    extras,
  }: {
    data: Record<string, unknown>;
    extras?: ReactNode;
  }) => {
    shareCard.data = data;
    return extras ? <div data-testid="share-extras">{extras}</div> : null;
  },
}));
/* The props prompt and the Circle sheet are their own tests' to cover;
   here they only have to be on the screen when they should be. */
const kudos = vi.hoisted(() => ({ fails: false }));
vi.mock("@/components/social/SavedSessionKudos", () => ({
  default: ({ uid }: { uid?: string }) => {
    if (kudos.fails) throw new TypeError("Importing a module script failed.");
    return <p data-testid="props-prompt">{uid}</p>;
  },
}));
vi.mock("@/components/social/CircleShareSheet", () => ({
  default: ({ uid }: { uid: string }) => (
    <div data-testid="circle-sheet">{uid}</div>
  ),
}));

/* The week the lift was done in (`useSessionWeek`), read once saved. A
   read that failed is the screen as it was before the week moved onto it,
   so the tests written then hold it; the week's own tests set it ready. */
const weekRead = vi.hoisted(() => ({
  current: { status: "failed" } as SessionWeekRead,
  days: [] as (string | null)[],
}));
vi.mock("@/hooks/useSessionWeek", () => ({
  useSessionWeek: (day: string | null) => {
    weekRead.days.push(day);
    return day ? weekRead.current : { status: "loading" };
  },
}));

const confetti = vi.hoisted(() => Object.assign(vi.fn(), { reset: vi.fn() }));
vi.mock("canvas-confetti", () => ({ default: confetti }));

import SessionCompleteScreen from "../SessionCompleteScreen";

const bench = {
  name: "Bench Press",
  exerciseId: "bench-press",
  instanceId: "i-bench",
  movementCategory: "horizontal_push",
  sets: 3,
  reps: 8,
  weight: 80,
} as unknown as ProgramExercise;

const benchBest = {
  kind: "best",
  bucket: "8rm",
  weight: 80,
  reps: 8,
  previousBest: { weight: 77.5, reps: 8, date: "2026-09-20" },
  bestBeforeSession: { weight: 77.5, reps: 8, date: "2026-09-20" },
} as unknown as SetPR;

it("uses the kettlebell's displayed pounds for the best, its comparison and session detail", () => {
  const bell = {
    ...bench,
    exerciseId: "kettlebell-swing",
    name: "Kettlebell Swing",
  };
  const best = {
    ...benchBest,
    weight: 16,
    reps: 20,
    previousBest: { weight: 12, reps: 20, date: "2026-09-20" },
    bestBeforeSession: { weight: 12, reps: 20, date: "2026-09-20" },
  };
  render(
    <LiftUnitContext value="lbs">
      <SessionCompleteScreen
        {...screenProps({
          exercises: [bell],
          setLogs: [
            [{ reps: 20, weight: 16, completed: true, type: "working" }],
          ],
          prResults: new Map([["Kettlebell Swing:10rm", best]]),
        })}
      />
    </LiftUnitContext>
  );
  expect(screen.getAllByText("35 lb × 20")).toHaveLength(2);
  expect(screen.getByText(/Was/)).toHaveTextContent("Was 26 lb × 20");
  expect(screen.queryByText(/35\.3 lb/)).toBeNull();
});

it("uses the same kettlebell unit in a first-logged record", () => {
  const bell = {
    ...bench,
    exerciseId: "kettlebell-swing",
    name: "Kettlebell Swing",
  };
  const first: SetPR = {
    kind: "bucket-first",
    bucket: "10rm",
    weight: 16,
    reps: 20,
    previousBest: null,
  };
  render(
    <LiftUnitContext value="lbs">
      <SessionCompleteScreen
        {...screenProps({
          exercises: [bell],
          setLogs: [
            [{ reps: 20, weight: 16, completed: true, type: "working" }],
          ],
          prResults: new Map([["Kettlebell Swing:10rm", first]]),
        })}
      />
    </LiftUnitContext>
  );
  expect(screen.getByText(/First logged at/)).toHaveTextContent(
    "First logged at 35 lb × 20."
  );
});

/* Lift4 (3): "No 'Next time' list". The plan's next weights show on the
   next session, where they are set; a second copy of the rule on the
   finish screen said 62.5 kg where the plan set 61.25 kg, and 67.5 kg
   after 65, 60, 60 × 8 where the plan set 62.5 kg. */
it("lists no next-session weights on a saved plan session", () => {
  const squat = {
    ...bench,
    name: "Back Squat",
    exerciseId: "back-squat",
    instanceId: "i-squat",
    weight: 60,
  } as unknown as ProgramExercise;
  render(
    <SessionCompleteScreen
      {...screenProps({
        saved: true,
        planWeek: true,
        exercises: [squat],
        setLogs: [
          [
            { reps: 8, weight: 65, completed: true, type: "working" },
            { reps: 8, weight: 60, completed: true, type: "working" },
            { reps: 8, weight: 60, completed: true, type: "working" },
          ],
        ],
        prResults: new Map(),
      })}
    />
  );
  expect(screen.getByText("Session details")).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Next session" })
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/next time/i)).not.toBeInTheDocument();
});

function screenProps(
  props: Partial<Parameters<typeof SessionCompleteScreen>[0]> = {}
) {
  return {
    dayName: "Push — Chest Focus",
    exercises: [bench],
    setLogs: [
      [{ reps: 8, weight: 80, completed: true, type: "working" as const }],
    ],
    firedPRs: new Map(),
    prResults: new Map([["Bench Press:8rm", benchBest]]),
    sessionDurationMinutes: 41,
    completing: false,
    planContext: {
      next: "Next: Legs · Squat focus",
    },
    onFinish: () => {},
    onClose: () => {},
    ...props,
  };
}

/** Whether `later` is drawn after `earlier`, top to bottom. */
const follows = (earlier: Node, later: Node) =>
  (earlier.compareDocumentPosition(later) &
    Node.DOCUMENT_POSITION_FOLLOWING) !==
  0;

beforeEach(() => {
  weekRead.current = { status: "failed" };
  weekRead.days = [];
  kudos.fails = false;
  motionPref.reduce = true;
  streaks.newBadge = { id: "first-pr", name: "First PR" };
});

describe("SessionCompleteScreen — saved (Pol1)", () => {
  it("shows the session's badge under its new bests, ahead of everything else", async () => {
    render(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    const badge = screen.getByTestId("session-badge");
    const bests = screen.getByRole("heading", { name: /New bests/ });
    expect(follows(bests, badge)).toBe(true);
    // What comes next is the routine first screen's line, said once.
    const next = screen.getByText("Next: Legs · Squat focus");
    expect(next.closest("[data-finish-line]")).not.toBeNull();
    expect(follows(next, bests)).toBe(true);
    expect(screen.getAllByText("Next: Legs · Squat focus")).toHaveLength(1);
    // The week's count is the week card's; the plan line does not repeat it.
    expect(screen.queryByText(/planned lifts complete/)).toBeNull();
    expect(
      follows(
        badge,
        await screen.findByText(
          "Remind you before your next session?",
          {},
          { timeout: 5_000 }
        )
      )
    ).toBe(true);
    // Once: the extras below no longer carry a second copy.
    expect(screen.getAllByTestId("session-badge")).toHaveLength(1);
  });

  it("puts Done last, pinned to the bottom, with the save's state under it", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, onViewWorkout: () => {} })}
      />
    );
    const done = screen.getByRole("button", { name: "Done" });
    const buttons = screen.getAllByRole("button");
    expect(buttons[buttons.length - 1]).toBe(done);
    expect(follows(screen.getByText("Session details"), done)).toBe(true);
    expect(
      follows(screen.getByRole("button", { name: "View workout" }), done)
    ).toBe(true);
    expect(follows(done, screen.getByRole("status"))).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    // Share beside it, its outline; Done the one filled button (DS4 1a).
    const share = screen.getByRole("button", { name: "Share" });
    expect(share.parentElement).toBe(done.parentElement);
    expect(done.parentElement!.parentElement).toHaveClass("sticky", "bottom-0");
  });

  it("opens Session details on the app's chevron, not the browser's triangle", () => {
    render(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    const summary = screen.getByText("Session details");
    expect(summary.tagName).toBe("SUMMARY");
    expect(summary).toHaveClass("list-none");
    expect(summary.querySelector("svg.lucide-chevron-down")).not.toBeNull();
    expect(summary.closest("details")?.open).toBe(true);
  });

  it("places Muscles worked and open Exercises ahead of post-save prompts", async () => {
    render(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    const muscles = screen.getByRole("heading", { name: "Muscles worked" });
    const exercises = screen.getByRole("heading", { name: "Exercises" });
    const reminder = await screen.findByText(
      "Remind you before your next session?",
      {},
      { timeout: 5_000 }
    );
    expect(follows(muscles, exercises)).toBe(true);
    expect(follows(exercises, reminder)).toBe(true);
  });

  it("keeps the review hero compact before save, then promotes to the full display hero once saved", () => {
    const view = render(<SessionCompleteScreen {...screenProps()} />);
    expect(document.querySelector("[data-finish-figure]")).not.toHaveClass(
      "ds-display-finish"
    );
    view.rerender(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    expect(document.querySelector("[data-finish-figure]")).toHaveClass(
      "ds-display-figure",
      "ds-display-finish"
    );
  });

  it("keeps the review's order: the decision before the session's detail", () => {
    render(<SessionCompleteScreen {...screenProps()} />);
    const save = screen.getByRole("button", { name: "Save workout" });
    expect(follows(save, screen.getByText("Session details"))).toBe(true);
    expect(save.parentElement).not.toHaveClass("sticky");
    // Nothing earned is shown before the session is saved.
    expect(screen.queryByTestId("session-badge")).toBeNull();
  });

  it("moves focus to the title when saving takes the focused Save away", () => {
    const view = render(<SessionCompleteScreen {...screenProps()} />);
    screen.getByRole("button", { name: "Save workout" }).focus();
    view.rerender(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    // What was saved is read out, and Done wears no focus ring on arrival.
    expect(document.activeElement).toBe(screen.getAllByRole("heading")[0]);
  });

  it("says the review has opened, and says the saved heading again once it changes", () => {
    const view = render(<SessionCompleteScreen {...screenProps()} />);
    const title = screen.getByRole("heading", { name: "Review workout" });
    expect(title).toHaveFocus();
    // The same heading, renamed under the focus, would say nothing.
    const focused = vi.fn();
    title.addEventListener("focus", focused);
    view.rerender(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    expect(title).toHaveFocus();
    expect(title).toHaveTextContent("done");
    expect(focused).toHaveBeenCalledTimes(1);
  });

  it("leaves focus where it is when something else on the screen holds it", () => {
    const view = render(<SessionCompleteScreen {...screenProps()} />);
    const details = screen.getByText("Session details");
    details.focus();
    expect(document.activeElement).toBe(details);
    view.rerender(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    expect(document.activeElement).toBe(details);
  });

  it("lands the new bests a beat after the screen, unless motion is reduced", () => {
    /* framer writes a mark's starting values inline as it mounts. */
    const landing = () =>
      (
        screen
          .getByRole("heading", { name: /New bests/ })
          .closest("section")
          ?.getAttribute("style") ?? ""
      ).includes("opacity: 0");
    motionPref.reduce = false;
    const view = render(<SessionCompleteScreen {...screenProps()} />);
    expect(landing()).toBe(true);
    view.unmount();

    motionPref.reduce = true;
    render(<SessionCompleteScreen {...screenProps()} />);
    expect(
      screen.getByRole("heading", { name: /New bests/ })
    ).toBeInTheDocument();
    expect(landing()).toBe(false);
  });
});

/* DS4 call 3: the saved screen is the full-screen reward for a first, a
   new best, a streak milestone or a finished plan, and the calm summary
   for anything else. */
describe("SessionCompleteScreen — the reward and the summary (DS4)", () => {
  const register = () =>
    document
      .querySelector("[data-finish-register]")!
      .getAttribute("data-finish-register");
  const line = () => document.querySelector("[data-finish-line]");

  it("heads the saved session with what was done, never the save", () => {
    render(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    expect(
      screen.getByRole("heading", { name: "Push done" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /saved/i })).toBeNull();
  });

  it("makes a new best the reward: its lift on the flat page, and the sentence in gold", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          moments: [
            { kind: "pr", exercise: "Bench Press", weightKg: 80, reps: 8 },
          ],
        })}
      />
    );
    expect(register()).toBe("reward");
    // No light behind the object (DESIGN_GUIDE §14o): the gold is the
    // line's figure.
    expect(
      document.querySelector("[data-finish-object]")!.firstElementChild
    ).not.toHaveAttribute("aria-hidden");
    expect(document.body.innerHTML).not.toMatch(/finish-glow|radial-gradient/);
    expect(line()).toHaveTextContent(
      "You benched 80 kg × 8, a new best by 2.5 kg."
    );
    expect(
      line()!.querySelector("span.text-achievement-strong")
    ).toHaveTextContent("80 kg × 8");
    expect(
      document.querySelector("[data-finish-object] [data-lead-drawing]")
    ).toHaveAttribute("data-lead-drawing", "Bench Press");
  });

  /* The owner, on his phone: the figure read bigger than the session it
     counts. A finish sets it smaller than the display register's 96 px
     (`.ds-display-finish`, 64 px on a phone). */
  it("sets the figure at the finish's own size", () => {
    render(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    expect(document.querySelector("[data-finish-figure]")).toHaveClass(
      "ds-display-figure",
      "ds-display-finish"
    );
  });

  const pr = (exercise: string, weightKg: number, reps = 8) =>
    ({ kind: "pr", exercise, weightKg, reps }) as const;
  const row = {
    ...bench,
    name: "Barbell Row",
    exerciseId: "barbell-row",
    instanceId: "i-row",
    movementCategory: "horizontal_pull",
  } as unknown as ProgramExercise;
  const rowBest = {
    ...benchBest,
    weight: 60,
    previousBest: { weight: 57.5, reps: 8, date: "2026-09-20" },
    bestBeforeSession: { weight: 57.5, reps: 8, date: "2026-09-20" },
  } as unknown as SetPR;
  const twoLifts = {
    exercises: [bench, row],
    setLogs: [
      [{ reps: 8, weight: 80, completed: true, type: "working" as const }],
      [{ reps: 8, weight: 60, completed: true, type: "working" as const }],
    ],
    prResults: new Map([
      ["Bench Press:8rm", benchBest],
      ["Barbell Row:8rm", rowBest],
    ]),
  };

  it("says a session's one new best once, in the line, not again in a list", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, moments: [pr("Bench Press", 80)] })}
      />
    );
    expect(line()).toHaveTextContent(
      "You benched 80 kg × 8, a new best by 2.5 kg."
    );
    expect(screen.queryByRole("heading", { name: /New bests/ })).toBeNull();
    expect(screen.queryByText(/Was 77\.5 kg/)).toBeNull();
    // The badge it earned is still the first thing under the first screen.
    expect(screen.getByTestId("session-badge")).toBeInTheDocument();
  });

  it("says a first-ever best once too, with nothing to compare it with", () => {
    const firstBest = {
      ...benchBest,
      previousBest: null,
      bestBeforeSession: null,
    } as unknown as SetPR;
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          prResults: new Map([["Bench Press:8rm", firstBest]]),
          moments: [pr("Bench Press", 80)],
        })}
      />
    );
    expect(line()).toHaveTextContent("You benched 80 kg × 8, a new best.");
    expect(screen.queryByRole("heading", { name: /New bests/ })).toBeNull();
    expect(screen.queryByText(/Was /)).toBeNull();
  });

  /* Owner, 22 November 2026: the card is read by anyone, so its sentence
     names no one; the finish screen keeps "You". */
  it("hands the share card the line without you", async () => {
    shareCard.data = null;
    render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, moments: [pr("Bench Press", 80)] })}
      />
    );
    expect(line()).toHaveTextContent("You benched 80 kg × 8");
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(shareCard.data).not.toBeNull());
    expect(String(shareCard.data!.line).replace(/\u00A0/g, " ")).toBe(
      "Benched 80 kg × 8, a new best by 2.5 kg."
    );
  });

  it("lists two new bests under the line, the line's own included", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          ...twoLifts,
          moments: [pr("Bench Press", 80), pr("Barbell Row", 60)],
        })}
      />
    );
    expect(line()).toHaveTextContent("You benched 80 kg × 8");
    const heading = screen.getByRole("heading", { name: /New bests/ });
    expect(heading).toHaveTextContent("2");
    const list = heading.closest("section")!;
    expect(list).toHaveTextContent("Bench Press");
    expect(list).toHaveTextContent("Barbell Row");
  });

  it("lists the one best when the line is about something else", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          moments: [{ kind: "streak", days: 30 }, pr("Bench Press", 80)],
        })}
      />
    );
    expect(line()).toHaveTextContent("You’ve trained 30 days in a row.");
    expect(
      screen.getByRole("heading", { name: /New bests/ })
    ).toBeInTheDocument();
    expect(screen.getByText(/Was/)).toHaveTextContent("Was 77.5 kg × 8");
  });

  it("keeps a routine session calm: no light, no pulse ceremony, no confetti, its next session", async () => {
    confetti.mockClear();
    hapticMock.mockClear();
    motionPref.reduce = false;
    render(
      <SessionCompleteScreen {...screenProps({ saved: true, moments: [] })} />
    );
    expect(register()).toBe("summary");
    expect(document.body.innerHTML).not.toMatch(/finish-glow|radial-gradient/);
    expect(document.querySelector("[data-finish-celebration]")).toBeNull();
    expect(line()!.querySelector("[class*='-strong']")).toBeNull();
    expect(line()).toHaveTextContent("Next: Legs · Squat focus");
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(confetti).not.toHaveBeenCalled();
    expect(hapticMock).not.toHaveBeenCalled();
  });

  it("reveals the first lift medal only after sync and keeps the same medal on rerenders", () => {
    const view = (saveStatus: "queued" | "synced" | "needs-attention") => (
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          moments: [{ kind: "firstSession" }],
          saveStatus,
          savedWorkoutId: "first-lift",
        })}
      />
    );
    const { container, rerender } = render(view("queued"));
    const medal = () => container.querySelector(".first-lift-award");
    expect(medal()).toBeNull();
    rerender(view("needs-attention"));
    expect(medal()).toBeNull();
    rerender(view("synced"));
    const awarded = medal();
    expect(awarded).not.toBeNull();
    rerender(view("synced"));
    expect(medal()).toBe(awarded);
  });

  it("plays the kinetic pulse ring and haptic for a first without canvas confetti, and skips both under Reduce Motion", async () => {
    confetti.mockClear();
    hapticMock.mockClear();
    motionPref.reduce = true;
    const view = render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, moments: [{ kind: "firstSession" }] })}
      />
    );
    expect(line()).toHaveTextContent("You finished your first workout!");
    expect(document.querySelector("[data-finish-celebration]")).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(confetti).not.toHaveBeenCalled();
    expect(hapticMock).not.toHaveBeenCalled();
    view.unmount();

    motionPref.reduce = false;
    render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, moments: [{ kind: "firstSession" }] })}
      />
    );
    expect(document.querySelector("[data-finish-celebration]")).toHaveAttribute(
      "data-finish-celebration",
      "lifting"
    );
    await waitFor(() => expect(hapticMock).toHaveBeenCalledWith("finish"));
    expect(confetti).not.toHaveBeenCalled();
  });

  it("cancels its pending finish haptic when the screen closes before it fires", async () => {
    confetti.mockClear();
    hapticMock.mockClear();
    motionPref.reduce = false;
    const view = render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, moments: [{ kind: "firstSession" }] })}
      />
    );
    view.unmount();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(hapticMock).not.toHaveBeenCalled();
    expect(confetti).not.toHaveBeenCalled();
  });

  it("rewards a runner's first workout as a first, though its post claims none", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, moments: [], firstOfSport: true })}
      />
    );
    expect(register()).toBe("reward");
    expect(line()).toHaveTextContent("You finished your first workout!");
  });

  it("gives a streak milestone the flame's purple and no pulse ceremony or confetti", async () => {
    confetti.mockClear();
    hapticMock.mockClear();
    motionPref.reduce = false;
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          moments: [{ kind: "streak", days: 7 }],
        })}
      />
    );
    expect(document.body.innerHTML).not.toMatch(/finish-glow|radial-gradient/);
    expect(document.querySelector("[data-finish-celebration]")).toBeNull();
    expect(line()).toHaveTextContent(
      "You’ve trained 7 days in a row. 14 is next."
    );
    expect(line()!.querySelector(".text-lifting-strong")).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(confetti).not.toHaveBeenCalled();
    expect(hapticMock).not.toHaveBeenCalled();
  });

  it("still says what comes next when a reward takes the first screen's line", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          moments: [
            { kind: "pr", exercise: "Bench Press", weightKg: 80, reps: 8 },
          ],
        })}
      />
    );
    expect(register()).toBe("reward");
    expect(screen.getAllByText("Next: Legs · Squat focus")).toHaveLength(1);
  });

  it("dates its share card by the session's start, and hands it a bodyweight session's reps", async () => {
    shareCard.data = null;
    // Recorded late: started yesterday evening, the screen opened today.
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(19, 0, 0, 0);
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          startedAt: yesterday.getTime(),
          exercises: [{ ...bench, name: "Pull-up" }],
          setLogs: [
            [{ reps: 12, weight: 0, completed: true, type: "working" }],
          ],
          prResults: new Map(),
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(shareCard.data).not.toBeNull());
    expect(shareCard.data!.date).toBe(
      finishKicker(undefined, yesterday.getTime())
    );
    expect(shareCard.data!.totalVolumeKg).toBe(0);
    expect(shareCard.data!.totalReps).toBe(12);
  });

  it("offers no reward before the save", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({ moments: [{ kind: "firstSession" }] })}
      />
    );
    expect(register()).toBe("summary");
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  });
});

/* App1 Q30: a finished lift gets what a finished run gets, a recovery-food
   link, the props prompt and sharing to a Circle, and like the run it
   offers them only for a saved session: the screen opens before its save. */
describe("SessionCompleteScreen — what a finished run gets (App1 Q30)", () => {
  it("offers none of the three before the save", async () => {
    const logFood = vi.fn();
    render(
      <SessionCompleteScreen
        {...screenProps({ planWeek: true, onLogFood: logFood })}
      />
    );
    await screen.findByRole("button", { name: "Save workout" });
    expect(screen.queryByTestId("props-prompt")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Log recovery food" })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    expect(screen.queryByText("Share to circle")).toBeNull();
  });

  it("opens the food log from the saved screen, under View workout", () => {
    const logFood = vi.fn();
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          onLogFood: logFood,
          onViewWorkout: () => {},
        })}
      />
    );
    const food = screen.getByRole("button", { name: "Log recovery food" });
    expect(
      follows(screen.getByRole("button", { name: "View workout" }), food)
    ).toBe(true);
    // Done stays last.
    expect(follows(food, screen.getByRole("button", { name: "Done" }))).toBe(
      true
    );
    fireEvent.click(food);
    expect(logFood).toHaveBeenCalledTimes(1);
  });

  it("asks for props once saved, as the account that trained", async () => {
    const view = render(<SessionCompleteScreen {...screenProps()} />);
    expect(screen.queryByTestId("props-prompt")).toBeNull();
    view.rerender(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    expect(await screen.findByTestId("props-prompt")).toHaveTextContent("u1");
  });

  it("keeps the saved screen when the props prompt cannot load", async () => {
    kudos.fails = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    expect(
      await screen.findByText(
        "Remind you before your next session?",
        {},
        { timeout: 5_000 }
      )
    ).toBeInTheDocument();
    expect(screen.queryByTestId("props-prompt")).toBeNull();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    error.mockRestore();
  });

  it("shares a saved programme day to a Circle from under its card", async () => {
    render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, planWeek: true })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    const circle = await screen.findByRole("button", {
      name: "Share to circle",
    });
    expect(circle.closest("[data-testid='share-extras']")).not.toBeNull();
    fireEvent.click(circle);
    // The card's sheet closes, and the Circle's opens as the lifter.
    expect(await screen.findByTestId("circle-sheet")).toHaveTextContent("u1");
    expect(screen.queryByTestId("share-extras")).toBeNull();
  });

  it("offers no Circle share for a session outside the plan", async () => {
    shareCard.data = null;
    render(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(shareCard.data).not.toBeNull());
    expect(screen.queryByText("Share to circle")).toBeNull();
  });
});

describe("no league rank banner on workout completion", () => {
  it("keeps the finish screen focused on the workout without a league line", () => {
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          saveStatus: "synced",
          savedWorkoutId: "w1",
        })}
      />
    );
    expect(screen.queryByText(/league/i)).toBeNull();
  });
});

/* The week on the first screen (owner, 29 November 2026): Home's seven
   segments under the figure and line, with what comes next as their
   caption, in "Next: …"'s place on a routine session and under the
   reward's line on a reward. "Your week so far" no longer repeats it. */
describe("SessionCompleteScreen — the week on the first screen", () => {
  /** The week holding the session, its lift saved today. */
  function ready(): SessionWeekRead {
    const today = liftSessionDay(undefined);
    return {
      status: "ready",
      week: sessionWeek({
        weekKey: localWeekKey(parseLocalDate(today)),
        today,
        profile: { uid: "u1" } as UserProfile,
        programState: null,
        workouts: [{ id: "w1", date: today }],
        runs: [],
      }),
      lifts: [],
      plan: null,
    };
  }
  const line = () => document.querySelector("[data-finish-line]");
  const week = () => document.querySelector("[data-finish-week]");
  const firstScreen = () =>
    document.querySelector("[data-finish-register]") as HTMLElement;

  it("reads the week only once saved, for the day the lift started", () => {
    weekRead.current = ready();
    const started = new Date();
    started.setHours(0, 5, 0, 0);
    const view = render(
      <SessionCompleteScreen
        {...screenProps({ startedAt: started.getTime() })}
      />
    );
    expect(weekRead.days.every((d) => d === null)).toBe(true);
    expect(week()).toBeNull();
    view.rerender(
      <SessionCompleteScreen
        {...screenProps({ saved: true, startedAt: started.getTime() })}
      />
    );
    expect(weekRead.days.at(-1)).toBe(liftSessionDay(started.getTime()));
  });

  it("puts the week where the next session's line was, and the line under it", () => {
    weekRead.current = ready();
    render(
      <SessionCompleteScreen {...screenProps({ saved: true, moments: [] })} />
    );
    expect(firstScreen()).toHaveAttribute("data-finish-register", "summary");
    expect(line()).toBeNull();
    expect(firstScreen()).toContainElement(week() as HTMLElement);
    expect(week()).toHaveAttribute("data-finish-week", "ready");
    const next = screen.getByText("Next: Legs · Squat focus");
    expect(week()).toContainElement(next);
    expect(screen.getAllByText("Next: Legs · Squat focus")).toHaveLength(1);
    expect(
      screen.getByRole("list", { name: "This week so far" })
    ).toHaveTextContent(/Lifts\s*1\s*of\s*3/);
    expect(screen.queryByText("Your week so far")).toBeNull();
  });

  it("keeps a reward's line above the week, and says what comes next once", () => {
    weekRead.current = ready();
    render(
      <SessionCompleteScreen
        {...screenProps({
          saved: true,
          moments: [
            { kind: "pr", exercise: "Bench Press", weightKg: 80, reps: 8 },
          ],
        })}
      />
    );
    expect(firstScreen()).toHaveAttribute("data-finish-register", "reward");
    expect(line()).toHaveTextContent("You benched 80 kg × 8");
    expect(follows(line()!, week()!)).toBe(true);
    expect(firstScreen()).toContainElement(week() as HTMLElement);
    expect(week()).toContainElement(
      screen.getByText("Next: Legs · Squat focus")
    );
    expect(screen.getAllByText("Next: Legs · Squat focus")).toHaveLength(1);
  });

  it("holds the week's place while it is read, with nothing said twice", () => {
    weekRead.current = { status: "loading" };
    render(
      <SessionCompleteScreen {...screenProps({ saved: true, moments: [] })} />
    );
    expect(week()).toHaveAttribute("data-finish-week", "loading");
    expect(line()).toBeNull();
    expect(screen.getAllByText("Next: Legs · Squat focus")).toHaveLength(1);
  });

  it("says what comes next in the line when the week cannot be read", () => {
    weekRead.current = { status: "failed" };
    render(
      <SessionCompleteScreen {...screenProps({ saved: true, moments: [] })} />
    );
    expect(week()).toBeNull();
    expect(line()).toHaveTextContent("Next: Legs · Squat focus");
  });

  /* Hist7 call 2: the muscles' week is the saved week, the session's own
     saved copy left out by its id so its sets count once. */
  it("counts the saved lift once in its muscles' week", () => {
    const today = liftSessionDay(undefined);
    const done = (id: string) => ({
      id,
      date: today,
      exercises: [
        {
          exerciseId: "bench-press",
          exerciseName: "Bench Press",
          sets: [{ reps: 8, type: "working" }],
        },
      ],
    });
    const week = ready();
    if (week.status !== "ready") throw new Error("the week is ready");
    weekRead.current = {
      ...week,
      lifts: [done("w1"), done("w0")] as unknown as Workout[],
    };
    render(
      <SessionCompleteScreen
        {...screenProps({ saved: true, savedWorkoutId: "w1" })}
      />
    );
    expect(
      screen.getByRole("heading", { name: "This session, in your week" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Chest: 1 main set this session\. 2 this week, /)
    ).toBeInTheDocument();
  });

  it("says the session alone when the saved lift has no id to leave out", () => {
    weekRead.current = ready();
    render(<SessionCompleteScreen {...screenProps({ saved: true })} />);
    expect(
      screen.getByRole("heading", { name: "This session" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Chest: 1 main set this session.")
    ).toBeInTheDocument();
  });
});
