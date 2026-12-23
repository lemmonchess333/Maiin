import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { PRO_PLANS, type ProPlan } from "@/lib/proPlans";
import RacePlanProNote from "../RacePlanProNote";

const prices = vi.hoisted(() => ({
  plans: null as ProPlan[] | null,
  asked: 0,
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { uid: "u1" } }) }));
vi.mock("@/hooks/useProPlanPrices", () => ({
  useProPlanPrices: () => {
    prices.asked += 1;
    return { plans: prices.plans, failed: false, retry: () => {} };
  },
}));

beforeEach(() => {
  prices.plans = PRO_PLANS;
  prices.asked = 0;
});
afterEach(cleanup);

const FREE =
  "The taper, race day and recovery are free. 5K and 10K plans are free throughout.";

describe("RacePlanProNote (whole-app grill Q85, Run27 (18))", () => {
  it("says the price and what is free to an account choosing a half, a marathon or an ultra", () => {
    for (const distance of ["half", "marathon", "50k", "50mi", "100k"]) {
      const { container } = render(
        <RacePlanProNote distance={distance} isPro={false} />
      );
      expect(container.textContent).toBe(
        `The first week is free. After that, plans for a half marathon or longer are part of Pro, £39.99 a year or £8.99 a month. ${FREE}`
      );
      cleanup();
    }
  });

  it("tells an account that has had its free week a new plan is Pro from its start", () => {
    const { container } = render(
      <RacePlanProNote distance="half" isPro={false} freeWeekUsed />
    );
    expect(container.textContent).toBe(
      `You’ve had your free week, so plans for a half marathon or longer are part of Pro, £39.99 a year or £8.99 a month. ${FREE}`
    );
  });

  it("leaves the price out until the App Store has answered, and prints its own", () => {
    prices.plans = null;
    const { container, rerender } = render(
      <RacePlanProNote distance="half" isPro={false} />
    );
    expect(container.textContent).toBe(
      `The first week is free. After that, plans for a half marathon or longer are part of Pro. ${FREE}`
    );
    prices.plans = PRO_PLANS.map((p) => ({
      ...p,
      price: p.id === "yearly" ? "$49.99" : "$9.99",
    }));
    rerender(<RacePlanProNote distance="marathon" isPro={false} />);
    expect(
      screen.getByText(/part of Pro, \$49\.99 a year or \$9\.99 a month\./)
    ).toBeInTheDocument();
  });

  it("says nothing for a 5K or 10K, or to Pro, and asks for no prices", () => {
    for (const [distance, isPro] of [
      ["5k", false],
      ["10k", false],
      ["marathon", true],
      ["50k", true],
    ] as const) {
      const { container } = render(
        <RacePlanProNote distance={distance} isPro={isPro} />
      );
      expect(container).toBeEmptyDOMElement();
      cleanup();
    }
    expect(prices.asked).toBe(0);
  });
});
