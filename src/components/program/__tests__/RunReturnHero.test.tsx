/**
 * RunReturnHero: the free runner's welcome back.
 *
 * What a later edit could quietly break:
 *   1. It offers two things. "Start easy run" starts one; "Not now"
 *      restores the ordinary session and starts nothing.
 *   2. It states the gap and nothing else: no missed-run count, no streak,
 *      no loss framing, for the person who has just come back.
 *   3. On a run-walk ladder it starts the plan's own session, and from three
 *      weeks away asks first where to pick up (E2).
 *   4. Each opening reports one answer, paired with the coordinator's
 *      `return_surface_shown` for the `run-return` surface.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { RUN_RETURN } from "@/test/journeyScreens";

const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/lifecycleAnalytics", () => ({ track }));
const unlockSpeech = vi.hoisted(() => vi.fn());
vi.mock("@/lib/speechUnlock", () => ({ unlockSpeech }));

import RunReturnHero from "../RunReturnHero";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import {
  APPLIED,
  type ProgramOutcome,
} from "@/features/program/programOutcome";
import { starterRunPlan } from "@/features/program/starterWeek";

/** A paragraph by its whole text: the hero sets its numerals in their own
 *  font (`InlineNumerals`), so the words and the figure are separate nodes. */
const paragraph = (text: string | RegExp) =>
  screen.getByText((_, el) => {
    if (el?.tagName !== "P") return false;
    const content = el.textContent ?? "";
    return typeof text === "string" ? content === text : text.test(content);
  });

const TODAY = "2026-10-08";
const WEEK = "2026-10-05";
const profile = { uid: "u", runMode: "starter" } as UserProfile;
const starterOn = (stage: number, leftOff?: number) =>
  ({
    runDays: [],
    runPlan: starterRunPlan(stage, WEEK, "2026-09-07", { leftOff }),
  }) as unknown as ProgramState;

function setup(
  daysAway = 24,
  programState: ProgramState | null = null,
  returnToStage = vi.fn(async () => APPLIED as ProgramOutcome)
) {
  const onClose = vi.fn();
  const onStart = vi.fn();
  const hero = (state: ProgramState | null) => (
    <RunReturnHero
      onClose={onClose}
      onStart={onStart}
      daysAway={daysAway}
      profile={profile}
      programState={state}
      todayKey={TODAY}
      returnToStage={returnToStage}
    />
  );
  const { rerender } = render(hero(programState));
  return {
    onClose,
    onStart,
    returnToStage,
    planIs: (state: ProgramState) => rerender(hero(state)),
  };
}

beforeEach(() => {
  track.mockClear();
  unlockSpeech.mockClear();
});

describe("RunReturnHero — what it offers", () => {
  it("starts the easy run, then closes", async () => {
    const { onClose, onStart } = setup();
    // The E2E journeys find the hero and its choices by these
    // (src/test/journeyScreens.ts).
    expect(
      screen.getByRole("region", { name: RUN_RETURN.region })
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      document.querySelector("[data-hero] img")?.getAttribute("src")
    ).toMatch(/return-mottolone/);
    fireEvent.click(screen.getByRole("button", { name: RUN_RETURN.easyRun }));
    expect(onStart).toHaveBeenCalledWith({
      templateId: "easy_20",
      planned: false,
    });
    // The run starts as the Run page opens, so its voice is unlocked here,
    // inside the tap, as the run card's Start does.
    expect(unlockSpeech).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("return_choice", {
      returnSurface: "run-return",
      choice: "easy_run",
    });
  });

  it("closes on Not now without starting anything", async () => {
    const { onClose, onStart } = setup();
    fireEvent.click(screen.getByRole("button", { name: RUN_RETURN.notNow }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onStart).not.toHaveBeenCalled();
    expect(unlockSpeech).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("return_choice", {
      returnSurface: "run-return",
      choice: "skip",
    });
  });

  it("offers exactly those two, the run first", () => {
    setup();
    const labels = screen
      .getAllByRole("button")
      .map((b) => b.textContent ?? "")
      .filter((t) => /easy run|not now/i.test(t));
    expect(labels).toEqual(["Start easy run", "Not now"]);
  });
});

describe("RunReturnHero — someone on a ladder of stages (E2)", () => {
  it("keeps the stage choices in the same Home scroll area", () => {
    const onStart = vi.fn();
    const onEasyRun = vi.fn();
    render(
      <RunReturnHero
        onClose={vi.fn()}
        onStart={onStart}
        onEasyRun={onEasyRun}
        firstName="Alex"
        daysAway={24}
        profile={profile}
        programState={starterOn(5)}
        todayKey={TODAY}
        returnToStage={vi.fn()}
      />
    );
    const heading = screen.getByRole("heading", { name: "Welcome back, Alex" });
    const area = screen.getByRole("region", { name: RUN_RETURN.region });
    expect(area).toContainElement(heading);
    expect(heading.closest(".overflow-y-auto")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(area).toContainElement(
      screen.getByRole("button", { name: RUN_RETURN.stagesBack })
    );
    expect(area).toContainElement(
      screen.getByRole("button", { name: RUN_RETURN.notNow })
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(onStart).not.toHaveBeenCalled();
    expect(onEasyRun).not.toHaveBeenCalled();
  });

  it("keeps the scheduled identity when the ladder offers today's session", () => {
    const { onStart } = setup(16, {
      ...starterOn(2),
      runDays: [
        {
          id: "stage-2",
          date: TODAY,
          weekKey: WEEK,
          dayIndex: 4,
          templateId: "run_walk_2",
          completed: false,
          type: "easy",
        },
      ],
    } as ProgramState);
    fireEvent.click(screen.getByRole("button", { name: "Start Run-walk 2" }));
    expect(onStart).toHaveBeenCalledWith({
      templateId: "run_walk_2",
      scheduledRunId: "stage-2",
      planned: true,
    });
  });

  it("picks up with the plan's own session after two weeks", async () => {
    const { onStart } = setup(16, starterOn(2));
    expect(
      paragraph("It’s been about 2 weeks since your last run.")
    ).toBeInTheDocument();
    expect(paragraph(/^Pick up with Run-walk 2\. /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start Run-walk 2" }));
    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith({
        templateId: "run_walk_2",
        planned: true,
      })
    );
  });

  it("asks where from after three, two stages back first, then offers the run", async () => {
    const { returnToStage, onClose, onStart, planIs } = setup(24, starterOn(5));
    const back = screen.getByRole("button", { name: RUN_RETURN.stagesBack });
    expect(back).toHaveTextContent("Run-walk 3");
    expect(
      screen.getByRole("button", { name: RUN_RETURN.leftOff })
    ).toHaveTextContent("Run-walk 5");
    fireEvent.click(back);
    await waitFor(() => expect(returnToStage).toHaveBeenCalledWith("back", 24));
    planIs(starterOn(3));
    fireEvent.click(
      await screen.findByRole("button", { name: "Start Run-walk 3" })
    );
    await waitFor(() => expect(onStart).toHaveBeenCalled());
    expect(track.mock.calls.map(([, p]) => p.choice)).toEqual(["stages_back"]);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("offers where they left off when the plan has already stepped back", async () => {
    const { returnToStage } = setup(40, starterOn(4, 6));
    expect(
      screen.getByRole("button", { name: RUN_RETURN.stagesBack })
    ).toHaveTextContent("Run-walk 4");
    const leftOff = screen.getByRole("button", { name: RUN_RETURN.leftOff });
    expect(leftOff).toHaveTextContent("Run-walk 6");
    fireEvent.click(leftOff);
    await waitFor(() =>
      expect(returnToStage).toHaveBeenCalledWith("left-off", 40)
    );
  });

  it("stays on the question when the stage couldn't be saved", async () => {
    const refused = vi.fn(
      async () => ({ status: "failed" }) as unknown as ProgramOutcome
    );
    const { onClose } = setup(24, starterOn(5), refused);
    fireEvent.click(
      screen.getByRole("button", { name: RUN_RETURN.stagesBack })
    );
    await waitFor(() => expect(refused).toHaveBeenCalled());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t save your choice"
    );
    expect(
      await screen.findByRole("button", { name: RUN_RETURN.leftOff })
    ).toBeInTheDocument();
    expect(track).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("RunReturnHero — what it says", () => {
  it("states the gap as a time, not a count", () => {
    setup(24);
    expect(
      paragraph("It’s been about 3 weeks since your last run.")
    ).toBeInTheDocument();
  });

  it("says months after a long break", () => {
    setup(130);
    expect(
      paragraph("It’s been about 4 months since your last run.")
    ).toBeInTheDocument();
  });

  it("says what the easy run is before it starts", () => {
    setup();
    expect(paragraph("20 min · Conversational pace")).toBeInTheDocument();
  });

  it("says the plan's own run where the plan has one", () => {
    // It said 20 minutes and started 20, where the plan's row for the day
    // said 30 (A2).
    setup(16, {
      runDays: [
        {
          id: "easy",
          dayIndex: 3,
          date: TODAY,
          weekKey: WEEK,
          type: "easy",
          templateId: "easy_30",
          completed: false,
        },
      ],
    } as unknown as ProgramState);
    expect(paragraph("30 min · Conversational pace")).toBeInTheDocument();
  });

  it("does not count misses, keep score or cheer", () => {
    setup();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/missed|streak|lost|behind|!/i);
  });
});

describe("RunReturnHero — today's choices", () => {
  it("does not present a continuous run as easier than a scheduled run-walk", () => {
    const onEasyRun = vi.fn();
    render(
      <RunReturnHero
        daysAway={16}
        todayKey={TODAY}
        planned={{ id: "run_walk_2", dose: null }}
        onEasyRun={onEasyRun}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByText("Take it easy")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start Run-walk 2" }));
    expect(onEasyRun).toHaveBeenCalledWith("run_walk_2");
  });

  function renderPlan() {
    const onEasyRun = vi.fn(),
      onClose = vi.fn();
    render(
      <RunReturnHero
        daysAway={16}
        firstName="Jamie"
        lastRunTemplateId="easy_30"
        todayKey="2026-12-23"
        planned={{ id: "easy_40", name: "Easy 40", dose: "40 min" }}
        onEasyRun={onEasyRun}
        onClose={onClose}
      />
    );
    return { onEasyRun, onClose };
  }

  it("starts today's planned run only after a preview", () => {
    const { onEasyRun, onClose } = renderPlan();
    expect(
      screen.getByRole("heading", { name: "Welcome back, Jamie" })
    ).toBeInTheDocument();
    expect(paragraph(/Your last run was Easy 30/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Today’s plan/ })
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Preview Easy 40" }));
    expect(onEasyRun).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(unlockSpeech).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start Easy 40" }));
    expect(onEasyRun).toHaveBeenCalledWith("easy_40");
    expect(unlockSpeech).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the same short run and photo from choice to preview and back", () => {
    const { onEasyRun } = renderPlan();
    const short = screen.getByRole("button", { name: /Take it easy/ });
    const src = short.querySelector("img")?.src;
    fireEvent.click(short);
    fireEvent.click(screen.getByRole("button", { name: "Preview Easy 20" }));
    expect(document.querySelector("img")?.src).toBe(src);
    expect(paragraph(/no distance to reach/)).toBeInTheDocument();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Back to choices" })[0]
    );
    expect(
      screen.getByRole("button", { name: /Take it easy/ })
    ).toHaveAttribute("aria-pressed", "true");
    expect(onEasyRun).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Preview Easy 20" }));
    fireEvent.click(screen.getByRole("button", { name: "Start Easy 20" }));
    expect(onEasyRun).toHaveBeenCalledWith("easy_20");
    expect(onEasyRun).toHaveBeenCalledTimes(1);
  });
  it("closing a preview starts nothing", () => {
    const { onClose, onEasyRun } = renderPlan();
    fireEvent.click(screen.getByRole("button", { name: "Preview Easy 40" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onEasyRun).not.toHaveBeenCalled();
    expect(unlockSpeech).not.toHaveBeenCalled();
  });
});
