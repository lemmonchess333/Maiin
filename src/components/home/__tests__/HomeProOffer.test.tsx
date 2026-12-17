/**
 * Home's one Pro offer: the old free week's countdown, or the strip for a
 * free account, never both, and nothing when neither is due.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HomeProOffer from "../HomeProOffer";

afterEach(cleanup);

function draw(props: Partial<Parameters<typeof HomeProOffer>[0]> = {}) {
  const onOpenProModal = vi.fn();
  const onSnoozeStrip = vi.fn();
  const view = render(
    <MemoryRouter>
      <HomeProOffer
        trialDaysLeft={null}
        showStrip={false}
        stripOffersTrial={false}
        stripTrialEligible={false}
        onSnoozeStrip={onSnoozeStrip}
        onOpenProModal={onOpenProModal}
        {...props}
      />
    </MemoryRouter>
  );
  return { ...view, onOpenProModal, onSnoozeStrip };
}

describe("HomeProOffer", () => {
  it("draws nothing when no offer is due", () => {
    const { container } = draw();
    expect(container).toBeEmptyDOMElement();
  });

  it("draws the countdown alone in the old free week, even if the strip were asked for", () => {
    draw({ trialDaysLeft: 5, showStrip: true, stripOffersTrial: true });
    expect(
      screen.getByRole("button", { name: /Pro trial · 5 days left/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/personal target is ready/)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Hide upgrade banner for a month" })
    ).not.toBeInTheDocument();
  });

  it("opens the sheet in the free week's last two days", () => {
    const { onOpenProModal } = draw({ trialDaysLeft: 2 });
    fireEvent.click(
      screen.getByRole("button", { name: /Last 2 days of trial/ })
    );
    expect(onOpenProModal).toHaveBeenCalledTimes(1);
  });

  it("says 'Trial ends today' when 0 days remain and 'Trial ends tomorrow' when 1 day remains", () => {
    draw({ trialDaysLeft: 0 });
    expect(
      screen.getByRole("button", { name: /Trial ends today/ })
    ).toBeInTheDocument();
    cleanup();
    draw({ trialDaysLeft: 1 });
    expect(
      screen.getByRole("button", { name: /Trial ends tomorrow/ })
    ).toBeInTheDocument();
  });

  it("offers the trial once the personal target is ready, and snoozes for a month", () => {
    const { onSnoozeStrip } = draw({
      showStrip: true,
      stripOffersTrial: true,
      stripTrialEligible: true,
    });
    expect(
      screen.getByText("Your personal target is ready: try Pro free for 7 days")
    ).toBeInTheDocument();
    expect(screen.getByText("Start trial")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Hide upgrade banner for a month" })
    );
    expect(onSnoozeStrip).toHaveBeenCalledTimes(1);
  });

  it("offers the plans to an account that has had its trial", () => {
    draw({ showStrip: true });
    expect(screen.getByText("Upgrade to Pro")).toBeInTheDocument();
    expect(screen.getByText("See plans")).toBeInTheDocument();
  });
});
