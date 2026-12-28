/**
 * HeroDrillDownSheet — training-aware fuel story + honest Pro gate.
 *
 * Pins that the drill-down explains WHY today's grams differ using the exact
 * delta the nutrition engine already computed (Pro), shows an honest
 * capability gate for free users (never claims an unapplied change), and opens
 * the contextual ProModal only after the BottomSheet has closed (no nested
 * focus traps).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import HeroDrillDownSheet from "../HeroDrillDownSheet";
import { setCalorieRingMode } from "@/hooks/useCalorieRingMode";
import { groupRe } from "@/test/localeGrouping";
import { THEME } from "@/lib/theme";
import { group } from "@/test/localeGrouping";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import type { TrainingFuelAdjustment } from "@/hooks/useEffectiveTargets";

let mockIsPro = false;
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: mockIsPro }),
}));

// Micro reference targets read profile.sex via useAuth — stub it.
const auth = vi.hoisted(() => ({
  profile: { sex: "male" } as { sex?: "male" | "female" },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: auth.profile }),
  useUid: () => null,
}));

// Stub ProModal so we can assert it mounts with the right feature key without
// dragging in its heavy dependency tree.
vi.mock("@/components/ProModal", () => ({
  default: ({ featureKey }: { featureKey?: string }) => (
    <div data-testid="pro-modal" data-feature={featureKey} />
  ),
}));

afterEach(() => {
  cleanup();
  mockIsPro = false;
});

const fuel = (o: Partial<TrainingFuelAdjustment>): TrainingFuelAdjustment => ({
  intensity: "HARD",
  eligible: true,
  applied: true,
  carbDeltaG: 0,
  fatDeltaG: 0,
  proteinDeltaG: 0,
  proCarbDeltaG: 40,
  ...o,
});

function targets(o: Partial<EffectiveTargets> = {}): EffectiveTargets {
  return {
    baseTarget: 2500,
    dayType: "lift",
    isRunDay: false,
    actualBurn: 0,
    actualLiftBurn: 0,
    actualRunBurn: 0,
    hasCompletedActivity: false,
    finalTarget: 2500,
    everydayTarget: 2500,
    adaptiveSource: "formula",
    learnedMaintenance: null,
    showWarmup: false,
    warmupFraction: 0,
    adaptiveStalled: false,
    warmupNeed: null,
    personalTarget: null,
    protein: 180,
    carbs: 300,
    fat: 60,
    annotation: "Hard session",
    fuelLabel: null,
    caption: null,
    targetTooAggressive: false,
    targetInfeasible: false,
    minFeasibleKcal: 0,
    taperActive: false,
    calorieMove: null,
    trainingFuel: fuel({ eligible: false, applied: false }),
    ...o,
  };
}

const totals = {
  calories: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
  fiber: 0,
  sugar: 0,
  sodium: 0,
};

// Controlled wrapper so onOpenChange(false) actually closes the sheet (the
// queued-paywall flow depends on the `open` prop flipping to false).
function Harness({ dailyTargets }: { dailyTargets: EffectiveTargets }) {
  const [open, setOpen] = useState(true);
  return (
    <HeroDrillDownSheet
      open={open}
      onOpenChange={setOpen}
      selectedDate="2026-07-13"
      isToday
      dailyTotals={totals}
      dailyTargets={dailyTargets}
    />
  );
}

describe("HeroDrillDownSheet — training-aware fuel", () => {
  it("rest day: no training-fuel section", () => {
    render(<Harness dailyTargets={targets()} />);
    expect(screen.queryByLabelText("Training-aware fuel")).toBeNull();
  });

  it("Pro hard day: shows the exact -fat / +carbs delta", () => {
    mockIsPro = true;
    render(
      <Harness
        dailyTargets={targets({
          trainingFuel: fuel({
            carbDeltaG: 40,
            fatDeltaG: 18,
            proteinDeltaG: 0,
          }),
        })}
      />
    );
    const section = screen.getByLabelText("Training-aware fuel");
    expect(section.textContent).toContain("−18g fat");
    expect(section.textContent).toContain("+40g carbs");
    expect(
      screen.queryByRole("button", { name: /training-aware macros/i })
    ).toBeNull();
  });

  it("Pro constrained day: fat→protein protection copy, no fake carb claim", () => {
    mockIsPro = true;
    render(
      <Harness
        dailyTargets={targets({
          targetTooAggressive: true,
          trainingFuel: fuel({
            carbDeltaG: 0,
            fatDeltaG: 12,
            proteinDeltaG: 9,
          }),
        })}
      />
    );
    const section = screen.getByLabelText("Training-aware fuel");
    expect(section.textContent).toContain("−12g fat");
    expect(section.textContent).toContain("+9g protein");
    expect(section.textContent).not.toContain("+0g carbs");
  });

  it("free hard day: capability copy that never claims the shift happened", () => {
    render(
      <Harness
        dailyTargets={targets({ trainingFuel: fuel({ applied: false }) })}
      />
    );
    const section = screen.getByLabelText("Training-aware fuel");
    expect(section.textContent).toMatch(/Pro shifts carbs up and fat down/i);
    expect(section.textContent).not.toMatch(/Today uses/i); // no applied-change claim
    expect(
      screen.getByRole("button", { name: /See training-aware macros/i })
    ).toBeInTheDocument();
  });

  it("free day whose split Pro would not move: nothing is sold", () => {
    render(
      <Harness
        dailyTargets={targets({
          trainingFuel: fuel({ applied: false, proCarbDeltaG: 0 }),
        })}
      />
    );
    expect(screen.queryByLabelText("Training-aware fuel")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /training-aware macros/i })
    ).toBeNull();
  });

  it("free carb-load day: the shift is theirs, so it is shown and nothing is sold", () => {
    render(
      <Harness
        dailyTargets={targets({
          finalTarget: 2917,
          calorieMove: { kcal: 139, usual: 2778, reason: "carb_load" },
          trainingFuel: fuel({
            intensity: "REST",
            carbDeltaG: 70,
            fatDeltaG: 31,
          }),
        })}
      />
    );
    expect(screen.getByTestId("calorie-move").textContent).toBe(
      `139 kcal over the usual ${group(2778)} kcal, to load carbs for the race.`
    );
    const section = screen.getByLabelText("Training-aware fuel");
    expect(section.textContent).toContain("+70g carbs");
    expect(section.textContent).not.toMatch(/Calories stay at/);
    expect(
      screen.queryByRole("button", { name: /training-aware macros/i })
    ).toBeNull();
  });

  it("free rest day in the taper: says why the target is lower, and does not call it a training day", () => {
    render(
      <Harness
        dailyTargets={targets({
          finalTarget: 2592,
          calorieMove: { kcal: -186, usual: 2778, reason: "taper" },
          trainingFuel: fuel({ intensity: "REST", applied: false }),
        })}
      />
    );
    expect(screen.getByTestId("calorie-move").textContent).toBe(
      `186 kcal under the usual ${group(2778)} kcal, because you run less in the taper.`
    );
    expect(screen.queryByLabelText("Training-aware fuel")).toBeNull();
  });

  it("free CTA opens ProModal (adaptive_macros) only after the sheet closes", async () => {
    render(
      <Harness
        dailyTargets={targets({ trainingFuel: fuel({ applied: false }) })}
      />
    );
    // Not mounted before the request — the paywall is queued until the
    // controlled `open` prop is observed false (no nested focus traps).
    expect(screen.queryByTestId("pro-modal")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: /See training-aware macros/i })
    );
    const modal = await waitFor(() => screen.getByTestId("pro-modal"));
    expect(modal.getAttribute("data-feature")).toBe("adaptive_macros");
  });

  it("Pro user never sees the paywall CTA", () => {
    mockIsPro = true;
    render(
      <Harness
        dailyTargets={targets({
          trainingFuel: fuel({ carbDeltaG: 20, fatDeltaG: 9 }),
        })}
      />
    );
    expect(
      screen.queryByRole("button", { name: /training-aware macros/i })
    ).toBeNull();
  });
});

/**
 * The macro bars must be drawn the way the macro that opened this sheet
 * is: following the left and logged switch, as the wheel does (`ringFill`
 * in `calorieRingFill.ts` has the rule and its reasons; owner, 23
 * November 2026, reversing Food11 call 5).
 *
 * This sheet was once the surface that broke it. The tile's bar emptied
 * in "left" and the sheet drew what was logged, so the SAME protein was a
 * 9.2%-full bar on the tile and an 88.7%-full bar here, one tap apart,
 * measured off the Food capture frames (Food10 call 1: the card and the
 * sheet never run opposite ways).
 *
 * Rendered, because the wiring is what broke: a helper's own suite stays
 * green when a component stops calling it.
 */
describe("HeroDrillDownSheet — bars follow the switch, as the card does", () => {
  /** Inline widths of the three MACRO bars.
   *
   *  Scoped to the "Macros" section deliberately. The micronutrient rows
   *  below it use the same `h-1.5` bar and are their own rule: fiber is
   *  a goal and sugar and sodium are limits.
   *
   *  Read from `document`, not render's `container`: `BottomSheet` portals
   *  its content to the body, which is why every other test here uses
   *  `screen`. */
  function barWidths(): string[] {
    const heading = Array.from(document.querySelectorAll("h2, h3")).find(
      (el) => el.textContent?.trim() === "Macros"
    );
    const section = heading?.closest("section");
    if (!section) return [];
    return Array.from(section.querySelectorAll<HTMLElement>("div"))
      .filter(
        (el) =>
          el.style.width.endsWith("%") &&
          (el.parentElement?.className ?? "").includes("h-1.5")
      )
      .map((el) => el.style.width);
  }

  /* Rendered directly rather than through `Harness`, which hardcodes
     all-zero totals: at nothing logged a bar that follows the rule and
     one stuck at zero look the same. Partial amounts are what make the
     assertion mean something. */
  function renderAt(mode: "left" | "eaten") {
    window.localStorage.setItem("tropos.food.calorieRingMode", mode);
    return render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-13"
        isToday
        dailyTotals={{
          calories: 1000,
          protein: 56,
          carbs: 110,
          fat: 30,
          fiber: 12,
          sugar: 20,
          sodium: 900,
        }}
        dailyTargets={targets({
          protein: 140,
          carbs: 273,
          fat: 61,
        } as Partial<EffectiveTargets>)}
      />
    );
  }

  it("draws what is logged in both LOGGED and LEFT modes", () => {
    const { unmount } = renderAt("eaten");
    // 56 of 140g, 110 of 273g, 30 of 61g.
    expect(barWidths()).toEqual(["40%", "40%", "49%"]);
    unmount();

    renderAt("left");
    expect(barWidths()).toEqual(["40%", "40%", "49%"]);
  });

  it("says what each bar is out of, and prints no percentage", () => {
    renderAt("left");
    expect(screen.getByText("56g of 140g")).toBeInTheDocument();
    expect(screen.getByText("30g of 61g")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\d%/);
  });

  it("says what is left under each bar in LOGGED mode", () => {
    renderAt("eaten");
    expect(screen.getByText("84g left")).toBeInTheDocument();
    expect(screen.getByText("31g left")).toBeInTheDocument();
  });

  /** A colour as the DOM gives an inline style back. */
  function cssColour(colour: string) {
    const probe = document.createElement("div");
    probe.style.background = colour;
    return probe.style.background;
  }

  /** The calorie bar and what its fill is, in per cent. */
  function calorieBar() {
    // The first block of the sheet, its figure over its bar.
    const section = document.querySelector("section")!;
    const fill = section.querySelector<HTMLElement>(".h-2 > div")!;
    return { section, fill, pct: Number.parseFloat(fill.style.width) };
  }

  it.each([
    ["eaten", 1000, 45],
    ["left", 1000, 45],
  ] as const)(
    "draws the calorie bar the same way (%s: %i of 2,200 is %i%%)",
    (mode, calories, pct) => {
      window.localStorage.setItem("tropos.food.calorieRingMode", mode);
      render(
        <HeroDrillDownSheet
          open
          onOpenChange={() => {}}
          selectedDate="2026-07-13"
          isToday
          dailyTotals={{ ...totals, calories }}
          dailyTargets={targets({ finalTarget: 2200 })}
        />
      );
      expect(calorieBar().pct).toBe(pct);
    }
  );

  it("past the target in LEFT mode stays full in the deeper overshoot orange", () => {
    window.localStorage.setItem("tropos.food.calorieRingMode", "left");
    render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-13"
        isToday
        dailyTotals={{ ...totals, calories: 2750 }}
        dailyTargets={targets({ finalTarget: 2200 })}
      />
    );
    const bar = calorieBar();
    expect(bar.pct).toBe(100);
    expect(bar.fill.style.background).toBe(cssColour(THEME.calorieRing.deep));
    expect(bar.section).toHaveTextContent(new RegExp(`550\\s*kcal over`));
  });
});

describe("HeroDrillDownSheet — counts the way the card does (Food10 (1))", () => {
  /* The headline led with what was logged in both modes, so in left mode
     "64%" of what was left sat beside the calories eaten. */
  const day = { ...totals, calories: 993, protein: 73 };
  function open() {
    render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-13"
        isToday
        dailyTotals={day}
        dailyTargets={targets()}
      />
    );
  }
  afterEach(() => setCalorieRingMode("left"));

  it("leads with what is left while the card shows what is left", () => {
    setCalorieRingMode("left");
    open();
    const text = document.body.textContent ?? "";
    expect(text).toMatch(new RegExp(`${groupRe(1507)}\\s*kcal left`));
    expect(text).toMatch(new RegExp(`993 of ${groupRe(2500)} kcal logged`));
    expect(text).toMatch(/107g left/);
    expect(text).toMatch(/73g of 180g/);
  });

  it("leads with what is logged while the card shows what is logged", () => {
    setCalorieRingMode("eaten");
    open();
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/993\s*kcal logged/);
    expect(text).toMatch(/73g of 180g107g left/);
  });
});

describe("HeroDrillDownSheet — other nutrients keep each unit's treatment", () => {
  /* Grams are the food surface's house style, unspaced; milligrams are
     not grams, so they take the app's spaced unit and are grouped. The
     rows shared one template that glued whichever unit it was handed, so
     sodium read "2300mg" two rows under fiber's "38g". */
  it("writes fiber in grams unspaced and sodium in spaced, grouped milligrams", () => {
    render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-13"
        isToday
        dailyTotals={{ ...totals, fiber: 18, sodium: 1840 }}
        dailyTargets={targets()}
      />
    );
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/18g of 38g/);
    expect(text).toMatch(/20g to goal/);
    expect(text).toMatch(
      new RegExp(`${groupRe(1840)} mg of ${groupRe(2300)} mg`)
    );
    expect(text).toMatch(/460 mg left/);
    expect(text).not.toMatch(/\dmg\b/);
  });

  it("says so when no food carries a figure, on any day, and keeps the target", () => {
    render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-13"
        isToday
        dailyTotals={{ ...totals, fiber: 18, sugar: 12, sodium: 0 }}
        dailyTargets={targets()}
      />
    );
    expect(
      screen.getByText(/^Not on these foods · 2.?300 mg limit$/)
    ).toBeInTheDocument();
    // Nothing that reads as a measurement of the day.
    expect(document.body.textContent).not.toMatch(/2.?300 mg left/);
  });

  /* Setup stores no `sex` for Prefer not to say (owner, 22 November 2026),
     and the fibre goal is the midpoint of 38 and 25, rounded to 32 g, not
     a man's 38 g. */
  it("sets fibre's goal at 32 g with no sex stored", () => {
    auth.profile = {};
    try {
      render(
        <HeroDrillDownSheet
          open
          onOpenChange={() => {}}
          selectedDate="2026-07-13"
          isToday
          dailyTotals={{ ...totals, fiber: 18 }}
          dailyTargets={targets()}
        />
      );
      const text = document.body.textContent ?? "";
      expect(text).toMatch(/18g of 32g/);
      expect(text).toMatch(/14g to goal/);
    } finally {
      auth.profile = { sex: "male" };
    }
  });
});

describe("HeroDrillDownSheet — the way to the week", () => {
  /* The weekly reading (days on target, protein, the weekend) lives on
     Analytics' Food page; this row is the way there from a day. */
  it("offers the last 7 days and hands the tap to the page", () => {
    const onOpenWeek = vi.fn();
    render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-13"
        isToday
        dailyTotals={totals}
        dailyTargets={targets()}
        onOpenWeek={onOpenWeek}
      />
    );
    // Not "This week": that is Monday to Sunday everywhere (App1 Q13).
    fireEvent.click(screen.getByRole("button", { name: /^Last 7 days/ }));
    expect(onOpenWeek).toHaveBeenCalledTimes(1);
  });

  it("draws no row when the page gives it nowhere to go", () => {
    render(<Harness dailyTargets={targets()} />);
    expect(screen.getByText("Macros")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Last 7 days/ })).toBeNull();
  });
});

describe("HeroDrillDownSheet — layout polish and activity burn summary", () => {
  it("places Macros before Training-aware fuel and uses a single lock icon on the free card", () => {
    render(
      <Harness
        dailyTargets={targets({ trainingFuel: fuel({ applied: false }) })}
      />
    );
    const macrosHeading = screen.getByText("Macros");
    const fuelSection = screen.getByLabelText("Training-aware fuel");
    expect(
      macrosHeading.compareDocumentPosition(fuelSection) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // Only the Pro badge carries a lock icon; the CTA button does not duplicate it.
    const cta = screen.getByRole("button", {
      name: /See training-aware macros/i,
    });
    expect(cta.querySelector("svg")).toBeNull();
    expect(fuelSection.querySelectorAll("svg")).toHaveLength(1);
  });

  it("formats Sugar and Sodium limits with a clean (limit) caption", () => {
    render(<Harness dailyTargets={targets()} />);
    expect(screen.getAllByText("(limit)")).toHaveLength(2);
  });

  it("shows a single activity row without a duplicate Burned total when only Lifting has burn", () => {
    render(
      <Harness
        dailyTargets={targets({
          actualLiftBurn: 9,
          actualRunBurn: 0,
          actualBurn: 9,
          hasCompletedActivity: true,
        })}
      />
    );
    expect(screen.getByText("Lifting")).toBeInTheDocument();
    expect(screen.queryByText("Running")).toBeNull();
    expect(screen.queryByText("Burned")).toBeNull();
  });

  it("shows Lifting, Running, and the Burned total when both sports have burn", () => {
    render(
      <Harness
        dailyTargets={targets({
          actualLiftBurn: 180,
          actualRunBurn: 420,
          actualBurn: 600,
          hasCompletedActivity: true,
        })}
      />
    );
    expect(screen.getByText("Lifting")).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(screen.getByText("Burned")).toBeInTheDocument();
  });

  it("shows the Week pace calorie bank when at least two completed days are logged and hides it with fewer", () => {
    const oneDay = [
      {
        key: "2026-07-13",
        isToday: false,
        isSelected: false,
        isFuture: false,
        isSelectable: true,
        eaten: 2100,
        target: 2500,
        progress: 0.84,
        over: 0,
        beforeJoined: false,
      },
      {
        key: "2026-07-15",
        isToday: true,
        isSelected: true,
        isFuture: false,
        isSelectable: true,
        eaten: 900,
        target: 2500,
        progress: 0.36,
        over: 0,
        beforeJoined: false,
      },
    ];
    const { rerender } = render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-15"
        isToday
        dailyTotals={totals}
        dailyTargets={targets()}
        weekDays={oneDay}
      />
    );
    expect(screen.queryByTestId("weekly-calorie-bank")).toBeNull();

    rerender(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-15"
        isToday
        dailyTotals={totals}
        dailyTargets={targets()}
        weekDays={[
          oneDay[0],
          {
            key: "2026-07-14",
            isToday: false,
            isSelected: false,
            isFuture: false,
            isSelectable: true,
            eaten: 2300,
            target: 2500,
            progress: 0.92,
            over: 0,
            beforeJoined: false,
          },
          oneDay[1],
        ]}
      />
    );
    const bank = screen.getByTestId("weekly-calorie-bank");
    expect(bank).toHaveTextContent(/Week pace/i);
    expect(bank).toHaveTextContent(/600 kcal under/i);
    expect(bank).toHaveTextContent(/2 logged days/i);
  });
});

describe("HeroDrillDownSheet — vitamins & electrolytes", () => {
  it("expands on tap to show electrolytes, vitamins, and caffeine with honest provenance", () => {
    render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-13"
        isToday
        dailyTotals={totals}
        dailyTargets={targets()}
        meals={[
          {
            foodName: "Grilled salmon",
            totalCalories: 280,
          },
          {
            foodName: "Espresso",
            totalCalories: 5,
            totalMicros: { caffeine: 95 },
          },
        ]}
      />
    );

    const toggle = screen.getByRole("button", {
      name: /Vitamins & electrolytes/i,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Potassium")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Potassium")).toBeInTheDocument();
    expect(screen.getByText("Vitamin D")).toBeInTheDocument();
    expect(screen.getByText("Caffeine")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Combines scanned nutrition labels with standard estimates/i
      )
    ).toBeInTheDocument();
  });

  it("renders the partial-day toggle when passed and calls onToggle", () => {
    const onToggle = vi.fn();
    render(
      <HeroDrillDownSheet
        open
        onOpenChange={() => {}}
        selectedDate="2026-07-13"
        isToday
        dailyTotals={totals}
        dailyTargets={targets()}
        partialDay={{ marked: false, onToggle }}
      />
    );

    const btn = screen.getByRole("button", { name: "Mark as partial day" });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
