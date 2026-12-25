/** @vitest-environment jsdom */
/** B7: the time trial an easy run offers is a choice on the day, by name. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { nameWithOffer, offeredTrial } from "@/lib/offeredTrial";
import OfferedTrialButton from "../OfferedTrialButton";

const easy: ScheduledRunDay = {
  id: "2026-10-05-3",
  dayIndex: 3,
  templateId: "easy_40",
  type: "easy",
  completed: false,
  trainingBasis: {
    originalTemplateId: "time_trial_5k",
    confirmedAt: "2026-10-05",
    reason: "trialOffer",
  },
};

describe("an easy run that offers a time trial", () => {
  it("names both, and swaps the trial in and back out", () => {
    expect(nameWithOffer("Easy 40", easy)).toBe("Easy 40 or 5K time trial");
    const onSwap = vi.fn();
    const { rerender } = render(
      <OfferedTrialButton run={easy} onSwap={onSwap} />
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Run the trial instead" })
    );
    expect(onSwap).toHaveBeenCalledWith("2026-10-05-3", "time_trial_5k");
    const taken = {
      ...easy,
      templateId: "time_trial_5k",
      userOverride: "time_trial_5k",
    };
    expect(nameWithOffer("5K time trial", taken)).toBe("5K time trial");
    rerender(<OfferedTrialButton run={taken} onSwap={onSwap} />);
    fireEvent.click(screen.getByRole("button", { name: "Run easy instead" }));
    expect(onSwap).toHaveBeenLastCalledWith(
      "2026-10-05-3",
      expect.stringMatching(/^easy_\d+$/)
    );
  });

  /* "Run easy instead" was one way: the trial's button and its name both left
     the day. */
  it("offers the trial again once they go back to the easy run", () => {
    const swapped = (templateId: string) => ({
      ...easy,
      templateId,
      userOverride: templateId,
    });
    const toTrial = offeredTrial(easy)!.swapTo;
    const toEasy = offeredTrial(swapped(toTrial))!.swapTo;
    const back = offeredTrial(swapped(toEasy));
    expect(back).toMatchObject({
      taken: false,
      swapTo: "time_trial_5k",
      label: "Run the trial instead",
    });
    expect(nameWithOffer("Easy 40", swapped(toEasy))).toBe(
      "Easy 40 or 5K time trial"
    );
  });

  it("is nothing on a run done, skipped, swapped for another or of the plan's own", () => {
    for (const run of [
      { ...easy, completed: true },
      { ...easy, status: "skipped" as const },
      { ...easy, userOverride: "tempo_20" },
      { ...easy, trainingBasis: undefined },
      null,
    ])
      expect(offeredTrial(run)).toBeNull();
  });
});
