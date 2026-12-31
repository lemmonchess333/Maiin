import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StartCountdown from "../StartCountdown";
import { WALK_BREAKS_AT_START } from "@/lib/runSessionAbout";

describe("the 3-2-1 before a run", () => {
  it("carries a line about the run when it has one, and is still the tap that skips it", () => {
    const { rerender } = render(
      <StartCountdown seconds={3} onSkip={() => {}} />
    );
    expect(screen.getByRole("button", { name: "Start now" })).toBeVisible();
    rerender(
      <StartCountdown
        seconds={3}
        note={WALK_BREAKS_AT_START}
        onSkip={() => {}}
      />
    );
    expect(screen.getByText(WALK_BREAKS_AT_START)).toBeVisible();
    expect(
      screen.getByRole("button", { name: /^Start now\. Walk breaks/ })
    ).toBeVisible();
  });
});
