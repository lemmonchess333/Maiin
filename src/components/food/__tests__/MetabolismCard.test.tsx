// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import MetabolismCard from "../MetabolismCard";

vi.mock("../WarmupWeighIn", () => ({
  default: () => <button type="button">Weigh in</button>,
}));

const targets = (over: Partial<EffectiveTargets>) =>
  ({
    showWarmup: true,
    warmupFraction: 0,
    warmupNeed: null,
    adaptiveStalled: false,
    ...over,
  }) as EffectiveTargets;

describe("MetabolismCard", () => {
  it("offers the weigh-in only when a weigh-in is what is missing", () => {
    const { unmount } = render(
      <MetabolismCard targets={targets({ warmupNeed: "firstWeighIn" })} />
    );
    expect(screen.getByText("It starts with a weigh-in.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Weigh in" })).toBeVisible();
    unmount();
    render(
      <MetabolismCard
        targets={targets({ warmupFraction: 0.2, warmupNeed: "food" })}
      />
    );
    expect(
      screen.getByText("It needs food logged on more days.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Weigh in" })).toBeNull();
  });

  it("draws nothing once the target has learned", () => {
    const { container } = render(
      <MetabolismCard targets={targets({ showWarmup: false })} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
