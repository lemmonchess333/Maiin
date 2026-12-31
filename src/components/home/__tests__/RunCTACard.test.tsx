/**
 * Home's run card stands on a photograph of its kind of run
 * (`homePhotos.ts`): a tempo, intervals, a long run and a race each have
 * their own, and an easy or a free run takes one of the easy set.
 */
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RunCTACard from "../RunCTACard";
import type { ScheduledRunDay } from "@/features/program/runScheduler";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import { track as trackPaywall } from "@/lib/paywallAnalytics";
import { runStartTarget } from "@/lib/todaySession";

const account = vi.hoisted(() => ({
  profile: { hasUsedTrial: true } as Record<string, unknown>,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: account.profile }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/homeAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/paywallAnalytics", () => ({ track: vi.fn() }));

afterEach(cleanup);

function runDay(templateId: string, type: ScheduledRunDay["type"]) {
  return {
    id: `runday_${templateId}`,
    dayIndex: 2,
    templateId,
    type,
    completed: false,
    status: "planned",
    date: "2026-05-12",
    weekKey: "2026-05-10",
  } as ScheduledRunDay;
}

const photo = (container: HTMLElement) =>
  container.querySelector("img")?.getAttribute("src");

describe("RunCTACard — the run's photograph", () => {
  // The set is the dark theme's; the light one has bright partners for some
  // (`SessionHero.photo.test.tsx`).
  beforeEach(() => document.documentElement.classList.add("dark"));
  afterEach(() => document.documentElement.classList.remove("dark"));

  it("distinguishes Home Start from Resume in the activation path", () => {
    const navigate = vi.fn();
    render(
      <RunCTACard
        unit="km"
        todayRun={null}
        startTarget={runStartTarget(null)}
        navigate={navigate}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(trackHomeEvent).toHaveBeenCalledWith("home_card_tapped", {
      card: "today_run",
      action: "start",
    });
    cleanup();
    vi.mocked(trackHomeEvent).mockClear();
    render(
      <RunCTACard
        unit="km"
        todayRun={null}
        startTarget={runStartTarget(null)}
        navigate={navigate}
        inProgress={{
          sport: "run",
          name: "Free run",
          sets: null,
          elapsedSeconds: 60,
          resumeTarget: "/run?resume=1",
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Resume run" }));
    expect(trackHomeEvent).toHaveBeenCalledWith("home_card_tapped", {
      card: "today_run",
      action: "resume",
    });
    expect(navigate).toHaveBeenLastCalledWith("/run?resume=1");
  });

  it("uses todayKey for the Train preview deep link", () => {
    const navigate = vi.fn();
    render(
      <RunCTACard
        unit="km"
        todayKey="2026-12-16"
        todayRun={runDay("easy_30", "easy")}
        startTarget={runStartTarget(runDay("easy_30", "easy"))}
        navigate={navigate}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Open Easy 30 in Train" })
    );
    expect(navigate).toHaveBeenCalledWith("/program?tab=run&rday=2026-12-16");
  });

  it.each([
    ["tempo_20", "tempo", /home-run-tempo/],
    ["5k_pace_6x800", "intervals", /home-run-intervals/],
    ["long_16k", "long", /home-run-long-forest/],
    ["10k_race", "race", /home-run-race-day/],
    [
      "easy_30",
      "easy",
      /home-run-(city-night|street-crew|stone-steps|night-crew)/,
    ],
  ] as const)("stands %s on its own kind of photograph", (id, type, src) => {
    const { container } = render(
      <RunCTACard
        unit="km"
        todayRun={runDay(id, type)}
        startTarget={runStartTarget(runDay(id, type))}
        navigate={vi.fn()}
      />
    );
    expect(photo(container)).toMatch(src);
  });

  it("gives a free run one of the easy runs' photographs", () => {
    const { container } = render(
      <RunCTACard
        unit="km"
        todayRun={null}
        startTarget={runStartTarget(null)}
        navigate={vi.fn()}
      />
    );
    expect(photo(container)).toMatch(
      /home-run-(city-night|street-crew|stone-steps|night-crew)/
    );
  });

  it("keeps the photograph from screen readers", () => {
    render(
      <RunCTACard
        unit="km"
        todayRun={runDay("easy_30", "easy")}
        startTarget={runStartTarget(runDay("easy_30", "easy"))}
        navigate={vi.fn()}
      />
    );
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("RunCTACard — a free run already done today", () => {
  const card = (extra: Partial<ComponentProps<typeof RunCTACard>> = {}) => {
    const navigate = vi.fn();
    render(
      <RunCTACard
        unit="km"
        todayRun={null}
        startTarget={runStartTarget(null)}
        navigate={navigate}
        doneRun={{ target: "/run/r1", distanceM: 7900, duration: 2760 }}
        freeLine={{
          title: "7.9 km this week",
          detail: "26.9 km last week",
          mark: "run",
        }}
        {...extra}
      />
    );
    return navigate;
  };

  it("is that run, with its time, done, and opens it", () => {
    const navigate = card();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "7.9 km run"
    );
    // Figures are set in their own spans (`InlineNumerals`).
    expect(document.body).toHaveTextContent("46 min");
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start run" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "View your 7.9 km run" })
    );
    expect(navigate).toHaveBeenCalledWith("/run/r1");
  });

  it("keeps a smaller way to start another", () => {
    const navigate = card();
    const another = screen.getByRole("button", { name: "Start another run" });
    expect(another).not.toHaveClass("w-full");
    fireEvent.click(another);
    expect(navigate).toHaveBeenCalledWith(runStartTarget(null));
  });

  it("only says it is done where a lift leads", () => {
    card({ variant: "compact" });
    expect(document.body).toHaveTextContent("7.9 km run");
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Start another run" })
    ).toBeNull();
  });
});

describe("RunCTACard — race day", () => {
  it("says Start race, on the hero and beside a lift", () => {
    const race = {
      unit: "km" as const,
      todayRun: runDay("10k_race", "race"),
      startTarget: runStartTarget(runDay("10k_race", "race")),
      startLabel: "Start race",
      navigate: vi.fn(),
    };
    render(<RunCTACard {...race} />);
    expect(
      screen.getByRole("button", { name: "Start race" })
    ).toHaveTextContent("Start race");
    cleanup();
    render(<RunCTACard {...race} variant="compact" />);
    expect(
      screen.getByRole("button", { name: "Start race" })
    ).toBeInTheDocument();
  });
});

/* Deep dive D15: the hero says the rest the run will play, a share of the
   repeat at the runner's own interval pace. */
describe("RunCTACard — a planned run that waits on Pro (Q85)", () => {
  const show = (variant: "hero" | "compact", navigate = vi.fn()) => {
    render(
      <RunCTACard
        unit="km"
        todayRun={runDay("long_16k", "long")}
        locked
        dose="16 km · about 100 min"
        startTarget={runStartTarget(null)}
        navigate={navigate}
        variant={variant}
        readiness={null}
      />
    );
    return navigate;
  };

  it.each(["hero", "compact"] as const)(
    "names the run and offers a free run and Pro on the %s card",
    (variant) => {
      const navigate = show(variant);
      expect(
        screen.getByRole("button", { name: "Open Long 16K in Train" })
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Start run" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Free run" }));
      expect(navigate).toHaveBeenLastCalledWith(runStartTarget(null));
      const pro = screen.getByRole("button", { name: "See Pro" });
      expect(pro.querySelector("svg.lucide-lock")).not.toBeNull();
      fireEvent.click(pro);
      expect(navigate).toHaveBeenLastCalledWith("/upgrade?from=race_plan");
      expect(trackPaywall).toHaveBeenCalledWith("paywall_cta_clicked", {
        source: "race_plan",
      });
    }
  );

  it.each(["hero", "compact"] as const)(
    "says on the %s card why it does not start",
    (variant) => {
      show(variant);
      expect(
        screen.getByText("Your race plan is part of Pro")
      ).toBeInTheDocument();
      // Said of a lapsed Pro member too, who may have had no free week.
      expect(document.body).not.toHaveTextContent(/free week/i);
    }
  );

  it("names the trial while the account has one, as Train does", () => {
    account.profile = { hasUsedTrial: false };
    show("hero");
    expect(
      screen.getByRole("button", { name: "Try Pro free" })
    ).toBeInTheDocument();
    account.profile = { hasUsedTrial: true };
  });
});

describe("RunCTACard — an interval session's rest", () => {
  const heroLine = (intervalPaceSPerKm: number | null) => {
    render(
      <RunCTACard
        unit="km"
        todayRun={runDay("4x1k", "intervals")}
        startTarget={runStartTarget(runDay("4x1k", "intervals"))}
        navigate={vi.fn()}
        intervalPaceSPerKm={intervalPaceSPerKm}
      />
    );
    const line = screen.getByText(/easy between$/).textContent;
    cleanup();
    return line;
  };

  it("is the template's 90 seconds without a confirmed pace", () => {
    expect(heroLine(null)).toBe("4 × 1K · 90 s easy between");
  });

  it("is the runner's own rest at their pace", () => {
    expect(heroLine(397)).toBe("4 × 1K · 4½ min easy between");
    expect(heroLine(240)).toBe("4 × 1K · 3 min easy between");
  });

  /* "4×1K Intervals" over "4 × 1K" said it twice and took two lines. */
  it("is named without its repeats, which its line says, with its shape drawn", () => {
    const { container } = render(
      <RunCTACard
        unit="km"
        todayRun={runDay("4x1k", "intervals")}
        startTarget={runStartTarget(runDay("4x1k", "intervals"))}
        navigate={vi.fn()}
      />
    );
    expect(screen.getByRole("heading", { name: "Intervals" })).toBeVisible();
    const shape = container.querySelector("[data-run-shape]")!;
    expect(shape).toHaveAttribute("aria-hidden", "true");
    // Four repeats and the three rests between them.
    expect(shape.children).toHaveLength(7);
    // Its full name is still what opens it in Train.
    expect(
      screen.getByRole("button", { name: "Open 4×1K Intervals in Train" })
    ).toBeInTheDocument();
  });

  it.each([
    ["hills_8x60s", "gap-[2px]"],
    ["hills_10x60s", "gap-[1px]"],
    ["12x200", "gap-[1px]"],
  ])("draws %s with bars wider than the gaps between them", (id, gap) => {
    const { container } = render(
      <RunCTACard
        unit="km"
        todayRun={runDay(id, "intervals")}
        startTarget={runStartTarget(runDay(id, "intervals"))}
        navigate={vi.fn()}
      />
    );
    const shape = container.querySelector("[data-run-shape]")!;
    expect(shape).toHaveClass(gap, "w-[62px]");
    const bars = shape.children.length;
    const px = Number(/\d/.exec(gap)![0]);
    expect((62 - (bars - 1) * px) / bars).toBeGreaterThan(px);
  });

  it("names the run being recorded when it is not the planned one", () => {
    const under = (name: string) => {
      cleanup();
      return render(
        <RunCTACard
          unit="km"
          dose="about 55 min"
          todayRun={runDay("4x1k", "intervals")}
          startTarget={runStartTarget(runDay("4x1k", "intervals"))}
          navigate={vi.fn()}
          inProgress={{
            sport: "run",
            name,
            sets: null,
            elapsedSeconds: 9,
            resumeTarget: "/run?resume=1",
          }}
        />
      ).container;
    };
    const planned = under("4×1K Intervals");
    expect(screen.getByRole("heading", { name: "Intervals" })).toBeVisible();
    expect(planned.querySelector("[data-run-shape]")).not.toBeNull();

    const easier = under("Easy 60 min");
    expect(screen.getByRole("heading", { name: "Easy 60 min" })).toBeVisible();
    expect(easier.querySelector("[data-run-shape]")).toBeNull();
    expect(easier).not.toHaveTextContent(/easy between|about 55 min/);
  });

  it("drops the trial an easy run offers once that run is being recorded", () => {
    const offers = {
      ...runDay("easy_40", "easy"),
      trainingBasis: {
        originalTemplateId: "time_trial_5k",
        confirmedAt: "2026-12-01",
        reason: "trialOffer" as const,
      },
    };
    const card = (recording: boolean) => (
      <RunCTACard
        unit="km"
        dose="40 min"
        todayRun={offers}
        startTarget={runStartTarget(offers)}
        navigate={vi.fn()}
        inProgress={
          recording
            ? {
                sport: "run",
                name: "Easy 40",
                sets: null,
                elapsedSeconds: 9,
                resumeTarget: "/run?resume=1",
              }
            : undefined
        }
      />
    );
    const { container, rerender } = render(card(false));
    expect(
      screen.getByRole("heading", { name: "Easy 40 or 5K time trial" })
    ).toBeVisible();
    expect(container).toHaveTextContent("40 min");
    rerender(card(true));
    expect(screen.getByRole("heading", { name: "Easy 40" })).toBeVisible();
    // Once recording starts the live clock replaces the planned duration.
    expect(container).not.toHaveTextContent(/time trial|40 min/);
    expect(container).toHaveTextContent("in progress");
    expect(container).toHaveTextContent("0:09");
    expect(screen.getByRole("button", { name: "Resume run" })).toBeVisible();
  });

  /* The owner's phone, 30 December 2026: the run under way drew a panel of
     its own inside the day's second card, twice the card's height, and the
     card went two-toned round it when pressed. */
  it("the day's second card says a run under way in its own three lines", () => {
    const navigate = vi.fn();
    const { container } = render(
      <RunCTACard
        unit="km"
        variant="compact"
        dose="20 min"
        todayRun={runDay("easy_20", "easy")}
        startTarget="/run"
        navigate={navigate}
        inProgress={{
          sport: "run",
          name: "Easy 20",
          sets: null,
          elapsedSeconds: 72,
          resumeTarget: "/run?resume=1",
        }}
      />
    );
    expect(screen.queryByRole("group")).toBeNull();
    expect(container).toHaveTextContent("In progress");
    expect(container).toHaveTextContent("Easy 20");
    expect(container).toHaveTextContent("1:12");
    expect(container).not.toHaveTextContent(/Also today|20 min/);
    // Pressing the card moves it a hair; its colour stays one.
    expect(container.innerHTML).not.toMatch(/active:bg-/);
    fireEvent.click(screen.getByRole("button", { name: "Resume Easy 20" }));
    expect(navigate).toHaveBeenLastCalledWith("/run?resume=1");
  });

  it("keeps its full name where the line says something else", () => {
    render(
      <RunCTACard
        unit="km"
        locked
        todayRun={runDay("4x1k", "intervals")}
        startTarget="/run"
        navigate={vi.fn()}
      />
    );
    expect(
      screen.getByRole("heading", { name: "4×1K Intervals" })
    ).toBeInTheDocument();
  });
});

describe("RunCTACard — the button beside Start", () => {
  it("opens today in Train, and is the one way there a screen reader meets", () => {
    const navigate = vi.fn();
    render(
      <RunCTACard
        unit="km"
        todayRun={runDay("easy_30", "easy")}
        startTarget={runStartTarget(runDay("easy_30", "easy"))}
        navigate={navigate}
        todayKey="2026-12-25"
      />
    );
    // By role there is one: the photograph's own tap target is hidden.
    const open = screen.getByRole("button", { name: "Open Easy 30 in Train" });
    // Its disc is 44 px at every text size, so its icon is px too.
    expect(open.querySelector("svg")).toHaveClass("size-[20px]");
    fireEvent.click(open);
    expect(navigate).toHaveBeenCalledWith("/program?tab=run&rday=2026-12-25");
  });
});

describe("RunCTACard — bidirectional readiness strip", () => {
  it("shows leg-day-yesterday readiness and navigates to easierTarget on Go easier today", () => {
    const navigate = vi.fn();
    render(
      <RunCTACard
        unit="km"
        todayRun={runDay("tempo_20", "tempo")}
        startTarget={runStartTarget(runDay("tempo_20", "tempo"))}
        navigate={navigate}
        readiness={{
          today: {
            feel: null,
            setFeel: vi.fn(),
            readiness: {
              word: "Steady",
              line: "Leg day yesterday, before today’s hard run",
              reasons: [
                {
                  kind: "leg_day_yesterday",
                  weight: "mild",
                  text: "Leg day yesterday, before today’s hard run",
                },
              ],
              offerEasier: true,
            },
          },
          easierTarget: "/run?easier=1",
          easierSummary: "swap to an easy run",
        }}
      />
    );
    expect(screen.getByText("Steady")).toBeInTheDocument();
    expect(
      screen.getByText(/Leg day yesterday, before today’s hard run/)
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Go easier today · swap to an easy run",
      })
    );
    expect(navigate).toHaveBeenCalledWith("/run?easier=1");
  });
});
