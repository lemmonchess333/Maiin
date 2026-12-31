import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import RunPlanPurpose from "../RunPlanPurpose";
import { TIMED_LONG_RUN_WHY } from "@/lib/returnRunWhy";
import { runSessionAbout } from "@/lib/runSessionAbout";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { ScheduledRunDay } from "@/features/program/programTypes";

describe("current run planning explanation", () => {
  const source: ScheduledRunDay = {
    id: "a",
    dayIndex: 6,
    date: "2026-09-12",
    templateId: "tempo_20",
    type: "tempo",
    status: "planned",
  };
  const neighbour: ScheduledRunDay = {
    id: "b",
    dayIndex: 0,
    date: "2026-09-13",
    templateId: "long_10k",
    type: "long",
    status: "planned",
  };
  it("refreshes its explanation after a move or easier-session choice", () => {
    const { rerender } = render(
      <RunPlanPurpose
        purpose="Build sustained effort."
        run={source}
        runDays={[source, neighbour]}
      />
    );
    fireEvent.click(screen.getByText("Why this run"));
    expect(
      screen.getByText(/Another demanding run is planned for Sunday/)
    ).toBeVisible();
    rerender(
      <RunPlanPurpose
        purpose="Build sustained effort."
        run={{ ...source, date: "2026-09-10", dayIndex: 4 }}
        runDays={[neighbour]}
      />
    );
    expect(screen.queryByText(/Another demanding run/)).toBeNull();
    rerender(
      <RunPlanPurpose
        purpose="Easy running."
        run={{ ...source, userOverride: "easy_30" }}
        runDays={[neighbour]}
      />
    );
    expect(screen.queryByText(/Another demanding run/)).toBeNull();
  });
  it("B7: an easy run in Keep fit names the trial it can be", () => {
    render(
      <RunPlanPurpose
        purpose="Easy running."
        run={{
          ...source,
          templateId: "easy_40",
          type: "easy",
          trainingBasis: {
            originalTemplateId: "time_trial_5k",
            confirmedAt: "2026-09-07",
            reason: "trialOffer",
          },
        }}
        runDays={[]}
      />
    );
    fireEvent.click(screen.getByText("Why this run"));
    expect(
      screen.getByText(/^A 5K time trial, or this easy run: you choose/)
    ).toBeVisible();
    expect(screen.queryByText(/run plan settings/)).toBeNull();
  });
  it("B2: an easy run in a time trial's place offers the trial", () => {
    render(
      <RunPlanPurpose
        purpose="Easy running."
        run={{
          ...source,
          templateId: "easy_40",
          type: "easy",
          trainingBasis: {
            originalTemplateId: "time_trial_5k",
            confirmedAt: "2026-09-07",
            reason: "trial",
          },
        }}
        runDays={[source]}
      />
    );
    fireEvent.click(screen.getByText("Why this run"));
    expect(
      screen.getByText(
        "Easy for now. If you feel ready, this can be a 3K time trial, which can set your paces."
      )
    ).toBeVisible();
    expect(screen.queryByText(/review this in your run plan/)).toBeNull();
  });
  it("C1: a long run by time says it is by time until a saved run gives the pace", () => {
    render(
      <RunPlanPurpose
        purpose={TIMED_LONG_RUN_WHY}
        about={runSessionAbout(
          RUN_TEMPLATES.find((t) => t.id === "long_time_90")!,
          { timedForNow: true }
        )}
        run={{
          ...neighbour,
          templateId: "long_time_90",
          trainingBasis: {
            originalTemplateId: "long_16k",
            confirmedAt: "2026-09-07",
            reason: "timed",
          },
        }}
        runDays={[neighbour]}
      />
    );
    fireEvent.click(screen.getByText("Why this run"));
    expect(
      screen.getByText(
        "This long run is by time until a saved run gives us your pace."
      )
    ).toBeVisible();
    expect(
      screen.getByText(/by time\. Go as far as the time takes you/)
    ).toBeVisible();
    expect(screen.queryByText(/Shorter for now/)).toBeNull();
    // An ultra's words, for the same session in its block.
    expect(screen.queryByText(/climb/i)).toBeNull();
  });
  it("Run21 (3): says what the session is, how it should feel, why and what to do", () => {
    const tempo = runSessionAbout(
      RUN_TEMPLATES.find((t) => t.id === "tempo_20")!
    );
    const { rerender } = render(
      <RunPlanPurpose
        purpose="Build sustained effort."
        about={tempo}
        run={source}
        runDays={[source]}
      />
    );
    fireEvent.click(screen.getByText("Why this run"));
    const terms = screen.getAllByRole("term").map((el) => el.textContent);
    expect(terms).toEqual([
      "What it is",
      "How it should feel",
      "Why it’s in your week",
      "If it feels wrong",
      "Coaches also call this",
    ]);
    expect(screen.getByText("A threshold run.")).toBeVisible();
    expect(screen.getByText(/^Comfortably hard: a few words/)).toBeVisible();
    expect(screen.getByText("Build sustained effort.")).toBeVisible();
    // No plan to give a reason: the other three lines still show.
    rerender(<RunPlanPurpose about={tempo} run={source} runDays={[source]} />);
    expect(screen.getAllByRole("term").map((el) => el.textContent)).toEqual([
      "What it is",
      "How it should feel",
      "If it feels wrong",
      "Coaches also call this",
    ]);
  });

  /* R5, R6: a run the starting point holds shorter says the plan builds
     from it, not that it was cut to fit. */
  it("says a run held short by the starting point builds from it", () => {
    const run: ScheduledRunDay = {
      id: "r",
      dayIndex: 0,
      date: "2026-11-08",
      templateId: "easy_20",
      type: "easy",
      trainingBasis: {
        originalTemplateId: "long_12k",
        confirmedAt: "2026-11-01",
        reason: "longest",
      },
    };
    render(<RunPlanPurpose run={run} runDays={[run]} />);
    fireEvent.click(screen.getByText("Why this run"));
    expect(
      screen.getByText(
        /^Shorter for now: the plan builds a step a week from the running you gave\./
      )
    ).toBeVisible();
  });

  /* Eng1 call 13: a long run held to the runs done, with no starting
     point, says it builds after each week run. */
  it("says a long run held to the runs done builds after each week run", () => {
    const run: ScheduledRunDay = {
      id: "h",
      dayIndex: 0,
      date: "2026-11-08",
      templateId: "long_14k",
      type: "long",
      trainingBasis: {
        originalTemplateId: "long_18k",
        confirmedAt: "2026-11-02",
        reason: "runs",
      },
    };
    render(<RunPlanPurpose run={run} runDays={[run]} />);
    fireEvent.click(screen.getByText("Why this run"));
    expect(
      screen.getByText(
        /^Shorter for now: the long run builds a step after each week you run\. You can review this in your run plan settings\./
      )
    ).toBeVisible();
  });

  it("does not render an empty disclosure", () => {
    render(<RunPlanPurpose run={undefined} runDays={[]} />);
    expect(screen.queryByText("Why this run")).toBeNull();
  });
});
