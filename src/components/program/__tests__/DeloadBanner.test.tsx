/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ComponentProps } from "react";
import { act, render, screen, fireEvent } from "@testing-library/react";

// framer-motion → render the actual element synchronously so tests
// can observe the banner DOM without waiting on AnimatePresence.
vi.mock("framer-motion", () => {
  const motionProxy = new Proxy(
    {},
    {
      get: (_t: any, prop: string) => (props: any) => {
        const {
          initial: _i,
          animate: _a,
          exit: _e,
          transition: _t2,
          ...rest
        } = props;
        const Tag = prop === "create" ? "div" : prop;
        return <Tag {...rest} />;
      },
    }
  );
  return {
    m: motionProxy,
    motion: motionProxy,
    LazyMotion: ({ children }: any) => <>{children}</>,
    domAnimation: {},
    domMax: {},
    AnimatePresence: ({ children }: any) => <>{children}</>,
  };
});

vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => false,
}));

// The sheet, drawn in place while it is open.
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({ open, children }: any) =>
    open ? <div role="dialog">{children}</div> : null,
}));

vi.mock("@/lib/haptic", () => ({
  haptic: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/logger", () => ({ logger: mocks.logger }));

import DeloadBanner from "../DeloadBanner";

/** The offer is one row; its reason and its answers are in the sheet. */
const openOffer = () =>
  fireEvent.click(
    screen.getByRole("button", { name: "Consider a lighter week" })
  );
const notThisWeek = () => {
  openOffer();
  fireEvent.click(screen.getByRole("button", { name: "Not this week" }));
};

describe("DeloadBanner", () => {
  beforeEach(() => {
    mocks.logger.log.mockClear();
    window.localStorage.clear();
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  it("does not render when visible is false (deloadRecommended off)", () => {
    render(<DeloadBanner visible={false} weekKey="w14" />);
    expect(screen.queryByText(/Consider a lighter week/i)).toBeNull();
  });

  it("renders the locked copy when visible and not dismissed", () => {
    render(<DeloadBanner visible weekKey="w14" />);
    expect(screen.getByText(/Consider a lighter week/i)).toBeInTheDocument();
    openOffer();
    expect(
      screen.getByRole("button", { name: "Not this week" })
    ).toBeInTheDocument();
  });

  it("says the reason it is given, and never one reason for all (Q11)", () => {
    /* It said "Your running load has been high, with signs of reduced
       recovery" whichever of the engine's three reasons fired, and in
       whichever sport. The words come from the one decision now
       (`lighterWeekOffer`), which names the reason and the sport. */
    const reason =
      "You lifted 30% more than your usual week, and your recovery score is low. A lighter week halves your sets, at the same weights.";
    const { unmount } = render(
      <DeloadBanner visible weekKey="w14" reason={reason} />
    );
    openOffer();
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(screen.queryByText(/running load/i)).toBeNull();
    expect(screen.queryByText(/deload/i)).toBeNull();
    unmount();
    // Without a reason the offer is its title and answers alone.
    render(<DeloadBanner visible weekKey="w14" />);
    openOffer();
    expect(
      screen.getByRole("button", { name: "Not this week" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/running load/i)).toBeNull();
  });

  it("fires programme_deload_banner_viewed exactly once on first visible render", () => {
    render(<DeloadBanner visible weekKey="w14" />);
    const viewed = mocks.logger.log.mock.calls.filter((c) =>
      String(c[0]).includes("programme_deload_banner_viewed")
    );
    expect(viewed).toHaveLength(1);
  });

  it("fires programme_deload_banner_action with action='dismissed' on dismiss tap", () => {
    render(<DeloadBanner visible weekKey="w14" />);
    notThisWeek();
    const dismissed = mocks.logger.log.mock.calls.filter(
      (c) =>
        String(c[0]).includes("programme_deload_banner_action") &&
        (c[1] as Record<string, unknown>)?.action === "dismissed"
    );
    expect(dismissed).toHaveLength(1);
  });

  it("persists dismissal in localStorage per-week and stays hidden on re-mount", () => {
    const { unmount } = render(<DeloadBanner visible weekKey="w14" />);
    notThisWeek();
    unmount();

    render(<DeloadBanner visible weekKey="w14" />);
    expect(screen.queryByText(/Consider a lighter week/i)).toBeNull();
  });

  it("reopens on a new weekKey even if the prior week was dismissed", () => {
    const { unmount } = render(<DeloadBanner visible weekKey="w14" />);
    notThisWeek();
    unmount();

    render(<DeloadBanner visible weekKey="w15" />);
    expect(screen.getByText(/Consider a lighter week/i)).toBeInTheDocument();
  });

  it("takes its dismissal from the page when the page owns it", () => {
    // Train owns it (one advice notice at a time), so dismissing goes
    // through the page's handler and the page's answer decides.
    const onDismiss = vi.fn();
    const { rerender } = render(
      <DeloadBanner
        visible
        weekKey="w14"
        dismissed={false}
        onDismiss={onDismiss}
      />
    );
    notThisWeek();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    // Still up: the page has not said so yet.
    expect(screen.getByText(/Consider a lighter week/i)).toBeInTheDocument();
    rerender(
      <DeloadBanner visible weekKey="w14" dismissed onDismiss={onDismiss} />
    );
    expect(screen.queryByText(/Consider a lighter week/i)).toBeNull();
  });

  // PROGRAM-DELOAD-01 — the Apply CTA v1 reserved.

  it("shows the Apply CTA only when onApply is provided", () => {
    const { unmount } = render(<DeloadBanner visible weekKey="w14" />);
    openOffer();
    expect(
      screen.queryByRole("button", { name: /Take a lighter week/i })
    ).toBeNull();
    unmount();

    render(
      <DeloadBanner
        visible
        weekKey="w14"
        onApply={() => Promise.resolve(true)}
      />
    );
    openOffer();
    expect(
      screen.getByRole("button", { name: /Take a lighter week/i })
    ).toBeInTheDocument();
  });

  it("fires action='applied' only when onApply resolves true", async () => {
    let resolveWith = false;
    const onApply = vi.fn(() => Promise.resolve(resolveWith));
    render(<DeloadBanner visible weekKey="w14" onApply={onApply} />);
    const applied = () =>
      mocks.logger.log.mock.calls.filter(
        (c) =>
          String(c[0]).includes("programme_deload_banner_action") &&
          (c[1] as Record<string, unknown>)?.action === "applied"
      );
    const take = async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Take a lighter week/i })
      );
      await act(async () => {});
    };

    // A failed apply fires nothing, and the sheet stays for another try.
    openOffer();
    await take();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(applied()).toHaveLength(0);

    resolveWith = true;
    await take();
    expect(onApply).toHaveBeenCalledTimes(2);
    expect(applied()).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("deloadActive renders the calm active state: no Apply, no Dismiss, overrides dismissal", () => {
    // Dismiss the recommendation first…
    const { unmount } = render(<DeloadBanner visible weekKey="w14" />);
    notThisWeek();
    unmount();

    // …then an applied deload still shows the active confirmation.
    render(
      <DeloadBanner
        visible
        weekKey="w14"
        deloadActive
        onApply={() => Promise.resolve(true)}
      />
    );
    expect(screen.getByText(/^Lighter week$/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Take a lighter week/i })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Consider a lighter week" })
    ).toBeNull();
  });

  it("active copy describes the one recipe: fewer sets, same weights", () => {
    render(<DeloadBanner visible weekKey="w20" deloadActive />);
    expect(
      screen.getByText(/Fewer sets this week, at the same weights/i)
    ).toBeInTheDocument();
    // Three sets become two: no lighter week takes half.
    expect(screen.queryByText(/half the sets/i)).toBeNull();
    expect(screen.queryByText(/lighter weights/i)).toBeNull();
  });

  it("an ACTIVE deload confirms even when nothing recommends one", () => {
    /**
     * The automatic week-4 deload sets `programState.currentPhase ===
     * "deload"` server-side without the week's performance doc
     * recommending anything. Before 2026-08-10 the gate was
     * `visible && (…)`, so the active confirmation was a strict SUBSET of
     * the recommendation and those users saw nothing at all — not the
     * banner, not the tier-split copy LIFT-EV-03 wrote for them.
     */
    render(<DeloadBanner visible={false} weekKey="w4" deloadActive />);
    expect(screen.getByText(/^Lighter week$/)).toBeTruthy();
  });
});

/**
 * The active copy must name the RUN half too.
 *
 * Since the deload grew a run half (#1930) the confirmation described
 * only the lift recipe, while the athlete's Tuesday tempo had quietly
 * become a shorter one. The applied rule requires a reduction to "state
 * whether sets, reps, load, exercise stress, or schedule changed"; a run
 * swap changes exercise stress.
 *
 * Same shape as LIFT-EV-03, already resolved once for the lift recipe —
 * the run half reintroduced it on a new axis.
 *
 * The count is zero for the AUTOMATIC week-4 deload, which goes through
 * `advanceWeek` and never touches runDays. Silence is correct there, so
 * the same component ends up truthful about whichever deload the athlete
 * is actually in.
 */
describe("DeloadBanner — the active copy names the run half", () => {
  it("adds the run clause when the deload stepped runs down", () => {
    render(<DeloadBanner visible weekKey="w30" deloadActive runsEased={3} />);
    expect(
      screen.getByText(/3 runs are a step shorter too/i)
    ).toBeInTheDocument();
    // and the lift half is still described
    expect(screen.getByText(/at the same weights/i)).toBeInTheDocument();
  });

  it("says ONE run, singular", () => {
    render(<DeloadBanner visible weekKey="w31" deloadActive runsEased={1} />);
    expect(
      screen.getByText(/One run is a step shorter too/i)
    ).toBeInTheDocument();
  });

  it("stays silent for a lift-only deload", () => {
    /* The automatic week-4 path. Mentioning runs here would be the
       mirror-image lie of the one this fixes. */
    render(<DeloadBanner visible weekKey="w32" deloadActive runsEased={0} />);
    expect(screen.queryByText(/step shorter/i)).toBeNull();
    expect(screen.getByText(/at the same weights/i)).toBeInTheDocument();
  });

  it("stays silent when the count is not supplied at all", () => {
    // Every other DeloadBanner call site omits the prop; none of them
    // should start claiming a run change.
    render(<DeloadBanner visible weekKey="w33" deloadActive />);
    expect(screen.queryByText(/step shorter/i)).toBeNull();
  });

  it("never appears on the RECOMMENDATION state", () => {
    // Nothing has been applied yet, so there is no run change to report.
    render(
      <DeloadBanner
        visible
        weekKey="w34"
        runsEased={3}
        onApply={async () => true}
      />
    );
    expect(screen.queryByText(/step shorter/i)).toBeNull();
  });
});

/** The race's final weeks say what each is for (Lift4 (10)), in the words
 *  Train's week label uses. */
describe("DeloadBanner — the race's final weeks", () => {
  it("names the taper", () => {
    render(
      <DeloadBanner
        visible={false}
        weekKey="w40"
        deloadActive
        raceWeek="taper"
      />
    );
    expect(screen.getByRole("region", { name: "Taper" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Fewer sets this week, at the same weights, so you start the race fresh."
      )
    ).toBeInTheDocument();
  });

  it("names race week and when to lift in it", () => {
    render(
      <DeloadBanner
        visible={false}
        weekKey="w41"
        deloadActive
        raceWeek="race"
      />
    );
    expect(
      screen.getByRole("region", { name: "Race week" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "One short session this week, with nothing heavy for your legs, at least three days before the race."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Fewer sets/)).toBeNull();
  });

  it("says how long the legs have nothing heavy after a long race", () => {
    const { rerender } = render(
      <DeloadBanner
        visible={false}
        weekKey="w42"
        deloadActive
        raceWeek="after"
        legFree="Nothing heavy for your legs in the five days after a marathon."
      />
    );
    expect(
      screen.getByText(
        "Fewer sets this week while you recover from the race. Nothing heavy for your legs in the five days after a marathon. The full plan is back next week."
      )
    ).toBeInTheDocument();
    rerender(
      <DeloadBanner
        visible={false}
        weekKey="w42"
        deloadActive
        raceWeek="after"
      />
    );
    expect(
      screen.getByText(
        "Fewer sets this week while you recover from the race. The full plan is back next week."
      )
    ).toBeInTheDocument();
  });

  it("says the legs are lighter in a taper soon after a long race", () => {
    render(
      <DeloadBanner
        visible={false}
        weekKey="w43"
        deloadActive
        raceWeek="taper"
        legsBack
      />
    );
    expect(
      screen.getByText(
        "Fewer sets this week so you start the race fresh, with your leg lifts a little lighter after your last race."
      )
    ).toBeInTheDocument();
  });

  it("says when the light days before an early-week race are", () => {
    const taper = (legsBack: boolean) => (
      <DeloadBanner
        visible={false}
        weekKey="w43"
        deloadActive
        raceWeek="taper"
        legsBack={legsBack}
        legFree="Leg lifts in the five days before the race are at about half weight."
      />
    );
    const { rerender } = render(taper(false));
    expect(
      screen.getByText(
        "Fewer sets this week, so you start the race fresh. Leg lifts in the five days before the race are at about half weight."
      )
    ).toBeInTheDocument();
    rerender(taper(true));
    expect(
      screen.getByText(
        "Fewer sets this week so you start the race fresh, with your leg lifts a little lighter after your last race. Leg lifts in the five days before the race are at about half weight."
      )
    ).toBeInTheDocument();
  });

  it("does not promise a run-only plan its full week while the runs stay easy", () => {
    const week = (runsStayEasy: boolean) => (
      <DeloadBanner
        visible={false}
        weekKey="w42"
        deloadActive
        raceWeek="after"
        sport="run"
        runsStayEasy={runsStayEasy}
      />
    );
    const { rerender } = render(week(true));
    expect(
      screen.getByText(
        "Recovery this week after the race, and next week is easy too."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/full plan is back/)).toBeNull();
    rerender(week(false));
    expect(
      screen.getByText(/The full plan is back next week\./)
    ).toBeInTheDocument();
  });

  it("calls a run-only week the taper it is for a race two weeks off", () => {
    const week = (nextRaceIn: number | null) => (
      <DeloadBanner
        visible={false}
        weekKey="w42"
        deloadActive
        raceWeek="after"
        sport="run"
        nextRaceIn={nextRaceIn}
      />
    );
    const { rerender } = render(week(2));
    expect(screen.getByRole("region", { name: "Taper" })).toBeInTheDocument();
    rerender(week(null));
    expect(
      screen.getByRole("region", { name: "Recovery" })
    ).toBeInTheDocument();
  });

  it("says why nothing is left to lift on the race's rest days", () => {
    for (const raceWeek of ["race", "taper"] as const) {
      const { unmount } = render(
        <DeloadBanner
          visible={false}
          weekKey="w41"
          deloadActive
          raceWeek={raceWeek}
          raceRest
        />
      );
      expect(
        screen.getByRole("region", {
          name: raceWeek === "race" ? "Race week" : "Taper",
        })
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "No lifting in the two days before your race, or on the day, so your legs are fresh for it."
        )
      ).toBeInTheDocument();
      unmount();
    }
  });

  it("names the week after", () => {
    render(
      <DeloadBanner
        visible={false}
        weekKey="w42"
        deloadActive
        raceWeek="after"
      />
    );
    expect(
      screen.getByRole("region", { name: "Recovery" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/while you recover from the race/)
    ).toBeInTheDocument();
  });

  it("claims no more of the race than the plan knows", () => {
    const week = (lastRace: "past" | "not-run") => (
      <DeloadBanner
        visible={false}
        weekKey="w42"
        deloadActive
        raceWeek="after"
        lastRace={lastRace}
      />
    );
    const { rerender } = render(week("past"));
    expect(
      screen.getByText(
        "Fewer sets this week, after your race day. The full plan is back next week."
      )
    ).toBeInTheDocument();
    rerender(week("not-run"));
    expect(
      screen.getByRole("region", { name: "Lighter week" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Fewer sets this week. The full plan is back next week.")
    ).toBeInTheDocument();
  });

  it("leaves the suggestion as it is", () => {
    render(<DeloadBanner visible weekKey="w43" raceWeek="taper" />);
    expect(screen.getByText(/Consider a lighter week/i)).toBeInTheDocument();
    expect(screen.queryByText(/race/i)).toBeNull();
  });
});

describe("DeloadBanner, a run plan's first week back (A2)", () => {
  const banner = (props: Partial<ComponentProps<typeof DeloadBanner>>) =>
    render(
      <DeloadBanner
        visible={false}
        weekKey="w50"
        deloadActive
        sport="run"
        returning
        {...props}
      />
    );

  it("says the week is easy because of the break, not a taper", () => {
    banner({ raceWeek: "taper" });
    expect(
      screen.getByRole("region", { name: "First week back" })
    ).toHaveTextContent(
      "No hard sessions this week, and the plan builds again from here."
    );
  });

  it("gives way to race week and to the days before the race", () => {
    const { unmount } = banner({ raceWeek: "race" });
    expect(
      screen.getByRole("region", { name: "Race week" })
    ).toBeInTheDocument();
    unmount();
    banner({ raceWeek: "taper", raceRest: true });
    expect(screen.getByRole("region", { name: "Taper" })).toBeInTheDocument();
  });
});
