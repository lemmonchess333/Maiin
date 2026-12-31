/**
 * The activity level offer on Food (whole-app grill Q31): the card, and
 * where it is drawn. The web never reads steps and never shows it; on the
 * phone it shows for any account on the formula's target, with no
 * number of its own and outside a race taper, under the diary, today only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import type { StepActivityOffer as Offer } from "@/lib/stepActivity";
import { groupText } from "@/test/localeGrouping";

const h = vi.hoisted(() => ({
  native: true,
  profile: {} as Record<string, unknown>,
  hookCalls: 0,
  offer: null as unknown,
  nextTarget: null as number | null,
  accept: vi.fn(() => Promise.resolve()),
  keep: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/lib/platform", () => ({ isNativePlatform: () => h.native }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u1" }, profile: h.profile }),
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useStepActivityOffer", () => ({
  useStepActivityOffer: () => {
    h.hookCalls += 1;
    return {
      offer: h.offer,
      nextTarget: h.nextTarget,
      accept: h.accept,
      keep: h.keep,
    };
  },
}));

import { StepActivityOffer } from "../StepActivityOfferCard";

const UP: Offer = {
  weekKey: "2026-11-02",
  averageSteps: 11240,
  daysCounted: 7,
  from: "light",
  to: "active",
  direction: "up",
};

const FORMULA = {
  finalTarget: 2380,
  everydayTarget: 2380,
  adaptiveSource: "formula",
  taperActive: false,
  calorieMove: null,
  protein: 150,
  carbs: 250,
  fat: 70,
  showWarmup: false,
  warmupFraction: 1,
  adaptiveStalled: false,
  warmupNeed: null,
  personalTarget: null,
} as unknown as EffectiveTargets;

beforeEach(() => {
  h.native = true;
  h.profile = {};
  h.hookCalls = 0;
  h.offer = UP;
  h.nextTarget = 2710;
  h.accept.mockClear();
  h.keep.mockClear();
});

describe("the activity level offer", () => {
  it("says the steps, the level the target assumes, and the target it sets", () => {
    render(<StepActivityOffer targets={FORMULA} />);
    expect(
      screen.getByRole("region", { name: "Your steps say Active" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `You averaged ${groupText(11240)} steps a day last week. Your target assumes Light.`
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `Active sets your target to ${groupText(2710)} kcal, up from ${groupText(2380)} kcal.`
      )
    ).toBeInTheDocument();
  });

  it("takes the level in one tap, or keeps the old one", async () => {
    render(<StepActivityOffer targets={FORMULA} />);
    fireEvent.click(screen.getByRole("button", { name: "Use Active" }));
    await waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Keep Light" }));
    await waitFor(() => expect(h.keep).toHaveBeenCalledTimes(1));
  });

  it("draws nothing while there is no offer", () => {
    h.offer = null;
    h.nextTarget = null;
    const { container } = render(<StepActivityOffer targets={FORMULA} />);
    // Anchored: the reader ran, and found nothing to say.
    expect(h.hookCalls).toBeGreaterThan(0);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("where it reads steps at all", () => {
  it("never on the web, which has no Apple Health", () => {
    h.native = false;
    const { container } = render(<StepActivityOffer targets={FORMULA} />);
    expect(container).toBeEmptyDOMElement();
    expect(h.hookCalls).toBe(0);
    // The same targets on the phone do read.
    h.native = true;
    render(<StepActivityOffer targets={FORMULA} />);
    expect(h.hookCalls).toBeGreaterThan(0);
  });

  it("not for a learned or manual target, or a taper", () => {
    const cases: Array<[string, () => void, EffectiveTargets]> = [
      [
        "learned",
        () => {},
        { ...FORMULA, adaptiveSource: "learned" } as EffectiveTargets,
      ],
      ["manual", () => (h.profile = { customCalorieTarget: 1900 }), FORMULA],
      ["taper", () => {}, { ...FORMULA, taperActive: true }],
    ];
    for (const [name, arrange, targets] of cases) {
      h.profile = {};
      h.hookCalls = 0;
      arrange();
      const { container, unmount } = render(
        <StepActivityOffer targets={targets} />
      );
      expect(container, name).toBeEmptyDOMElement();
      expect(h.hookCalls, name).toBe(0);
      unmount();
    }
  });

  it("shows a fallback only when the phone has no step target to offer", () => {
    const view = () => (
      <StepActivityOffer targets={FORMULA}>Other suggestion</StepActivityOffer>
    );
    const { rerender } = render(view());
    expect(screen.getByText("Your steps say Active")).toBeVisible();
    expect(screen.queryByText("Other suggestion")).toBeNull();
    h.offer = null;
    rerender(view());
    expect(screen.getByText("Other suggestion")).toBeVisible();
    h.native = false;
    rerender(view());
    expect(screen.getByText("Other suggestion")).toBeVisible();
  });

  /* Under the day's card on Food, and only today's: it speaks of now.
     Food.dayHero.test.tsx draws the page and finds the offer there; this
     holds the order the three stand in, and that each is mounted once. */
  it("is drawn by Food today alone", () => {
    const page = readFileSync(
      join(process.cwd(), "src/pages/Food.tsx"),
      "utf8"
    );
    /* Under the plan's offer and the race build's: one question at a time. */
    expect(page.replace(/\s+/g, " ")).toContain(
      "if (!isToday) return children; return ( <PlanLevelOffer targets={targets}> <RaceCutOffer targets={targets}> <StepActivityOffer targets={targets}>{children}</StepActivityOffer>"
    );
    expect(page.replace(/\s+/g, " ")).toContain(
      "<DiaryPrompt isToday={isToday} targets={dailyTargets}> <FoodProOffer"
    );
    expect(page.match(/<StepActivityOffer\b/g)).toHaveLength(1);
  });
});
