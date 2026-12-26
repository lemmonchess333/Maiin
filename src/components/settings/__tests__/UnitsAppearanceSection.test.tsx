/**
 * The distance-unit toggle — the last piece of the miles arc, and the only
 * one a user can see.
 *
 * It shipped last deliberately. The field, the conversion layer and every
 * display surface landed first, across seven changes, because a toggle
 * exposed before them would have handed a user a half-converted app: a
 * distance in miles beside a pace per kilometre, or a spoken cue naming a
 * unit the screen disagreed with. This suite pins what the control does,
 * not how the conversions work — those are pinned where they live.
 *
 * Each unit is a two-way switch that shows both options. They were rows
 * whose value in capitals ("KM") flipped when the row was tapped, with
 * nothing to say it would.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  within,
} from "@testing-library/react";
import UnitsAppearanceSection from "../UnitsAppearanceSection";
import type { UserProfile } from "@/lib/auth";
import type { ThemePreference } from "@/lib/themePreference";
import { makeProfile } from "@/test/nutritionFixtures";

const track = vi.fn();
vi.mock("@/lib/settingsAnalytics", () => ({
  track: (...args: unknown[]) => track(...args),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

function renderSection(
  overrides: Partial<UserProfile> = {},
  theme: ThemePreference = "system"
) {
  const toggleUnit = vi.fn();
  const selectTheme = vi.fn();
  const toggleHideWeightNumber = vi.fn();
  render(
    <UnitsAppearanceSection
      inline
      profile={makeProfile(overrides)}
      toggleUnit={toggleUnit}
      theme={theme}
      selectTheme={selectTheme}
      toggleHideWeightNumber={toggleHideWeightNumber}
    />
  );
  return { toggleUnit, selectTheme, toggleHideWeightNumber };
}

/** One option of one of the page's two-way switches. */
function option(group: string, name: string) {
  return within(screen.getByRole("radiogroup", { name: group })).getByRole(
    "radio",
    { name }
  );
}

beforeEach(() => {
  track.mockReset();
  cleanup();
});

describe("distance & pace unit toggle", () => {
  it("shows km chosen for a metric profile and mi for an imperial one", () => {
    renderSection({ preferredDistanceUnit: "km" });
    expect(option("Distance unit", "km")).toHaveAttribute(
      "aria-checked",
      "true"
    );
    cleanup();
    renderSection({ preferredDistanceUnit: "mi" });
    expect(option("Distance unit", "mi")).toHaveAttribute(
      "aria-checked",
      "true"
    );
  });

  it("flips the profile field, passing the CURRENT value", () => {
    /* The handler derives the next value from the current one, so passing
       the post-flip value would make the control a no-op that looks like
       it works. */
    const { toggleUnit } = renderSection({ preferredDistanceUnit: "km" });
    fireEvent.click(option("Distance unit", "mi"));
    expect(toggleUnit).toHaveBeenCalledWith("preferredDistanceUnit", "km");
  });

  it("does nothing when the option already chosen is tapped", () => {
    /* The handler flips, so a tap on the chosen option must not reach it:
       tapping "km" while on km would otherwise switch to miles. */
    const { toggleUnit } = renderSection({ preferredDistanceUnit: "km" });
    fireEvent.click(option("Distance unit", "km"));
    expect(toggleUnit).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("names what it actually changes", () => {
    /* "Distance & pace" rather than "Distance": the pace converts the
       opposite way and is the half a user is most likely to be surprised
       by. The example above shows the figures move, and the line under the
       group names what it cannot show, the spoken cues —
       because those all move too, and a user who flips this should not
       have to discover that mid-run. */
    renderSection();
    expect(screen.getByText("Distance & pace")).toBeTruthy();
    expect(
      screen.getByText(
        "Only how figures read. Your sessions stay the same, and spoken cues follow Distance & pace."
      )
    ).toBeTruthy();
  });

  it("reports itself distinctly from the HEIGHT toggle", () => {
    /* Height emitted `distance_unit` from the day it was written. Harmless
       while nothing else could claim the name — but a real distance
       toggle can, and two controls sharing one telemetry key is a
       dashboard that quietly averages them together. */
    renderSection({ preferredDistanceUnit: "km", preferredHeightUnit: "cm" });
    fireEvent.click(option("Distance unit", "mi"));
    expect(track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "run_distance_unit",
      value: "mi",
    });

    track.mockReset();
    fireEvent.click(option("Height unit", "ft"));
    expect(track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "height_unit",
      value: "ft",
    });
  });

  it("reports the value the user PICKED, not the one they left", () => {
    // Matches the convention the sibling toggles document.
    renderSection({ preferredDistanceUnit: "mi" });
    fireEvent.click(option("Distance unit", "km"));
    expect(track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "run_distance_unit",
      value: "km",
    });
  });
});

describe("body weight unit scope", () => {
  it("leaves lifting loads alone", () => {
    const { toggleUnit } = renderSection({ preferredWeightUnit: "lbs" });
    fireEvent.click(option("Body weight unit", "kg"));
    expect(toggleUnit).toHaveBeenCalledWith("preferredWeightUnit", "lbs", "kg");
    expect(toggleUnit).not.toHaveBeenCalledWith(
      "liftingWeightUnit",
      expect.anything()
    );
    expect(screen.getByText("Body weight")).toBeInTheDocument();
  });

  it("offers stone as a third body weight option without changing lifting loads", () => {
    const { toggleUnit } = renderSection({
      preferredWeightUnit: "kg",
      liftingWeightUnit: "kg",
    });
    fireEvent.click(option("Body weight unit", "st"));
    expect(toggleUnit).toHaveBeenCalledWith("preferredWeightUnit", "kg", "st");
    expect(track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "weight_unit",
      value: "st",
    });
  });
});

/* Lift18: lifting loads have a switch of their own. It replaced the footer
   that said they were always in kg. */
describe("lifting load unit", () => {
  it("reads kg for a profile that has never set it, lb for one that has", () => {
    renderSection();
    expect(option("Lifting load unit", "kg")).toHaveAttribute(
      "aria-checked",
      "true"
    );
    cleanup();
    renderSection({ liftingWeightUnit: "lbs" });
    expect(option("Lifting load unit", "lb")).toHaveAttribute(
      "aria-checked",
      "true"
    );
  });

  it("is its own switch: a stone weigh-in can lift in kg", () => {
    renderSection({ preferredWeightUnit: "st", liftingWeightUnit: "kg" });
    expect(option("Body weight unit", "st")).toHaveAttribute(
      "aria-checked",
      "true"
    );
    expect(option("Lifting load unit", "kg")).toHaveAttribute(
      "aria-checked",
      "true"
    );
  });

  it("flips the profile field, passing the current value, and reports it", () => {
    const { toggleUnit } = renderSection();
    fireEvent.click(option("Lifting load unit", "lb"));
    expect(toggleUnit).toHaveBeenCalledWith("liftingWeightUnit", "kg");
    expect(track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "lifting_unit",
      value: "lbs",
    });
  });

  it("does nothing when the chosen unit is tapped", () => {
    const { toggleUnit } = renderSection({ liftingWeightUnit: "lbs" });
    fireEvent.click(option("Lifting load unit", "lb"));
    expect(toggleUnit).not.toHaveBeenCalled();
  });

  it("is told from body weight by its name, and no longer says loads are always kg", () => {
    renderSection();
    expect(screen.getByText("Lifting weight")).toBeInTheDocument();
    expect(screen.queryByText(/always in kg/)).not.toBeInTheDocument();
  });
});

/* The units seen on a workout (owner, 26 December 2026): the figures are the
   app's own formatters', and never the person's. */
describe("the example workout", () => {
  const said = () => screen.getByRole("status").textContent;

  it("reads in the units picked, each on its own", () => {
    renderSection();
    expect(said()).toBe("5.00 km at 5:00 /km, and 60 kg");
    cleanup();
    renderSection({ preferredDistanceUnit: "mi" });
    expect(said()).toBe("3.11 mi at 8:03 /mi, and 60 kg");
    cleanup();
    renderSection({ liftingWeightUnit: "lbs" });
    expect(said()).toBe("5.00 km at 5:00 /km, and 132.3 lb");
  });

  it("never holds the person's own weight, in any unit", () => {
    renderSection({ weightKg: 81.4, preferredWeightUnit: "kg" });
    const example = screen.getByRole("region", { name: "Example workout" });
    expect(example.textContent).not.toMatch(/81|179|12 st/);
  });

  it("is at rest as the page opens, and lights only the unit that changed", () => {
    const props = {
      inline: true,
      toggleUnit: vi.fn(),
      theme: "system" as const,
      selectTheme: vi.fn(),
      toggleHideWeightNumber: vi.fn(),
    };
    const { rerender, container } = render(
      <UnitsAppearanceSection {...props} profile={makeProfile({})} />
    );
    const lit = () =>
      [...container.querySelectorAll('[class*="unit-lit"]')].map(
        (el) => el.textContent
      );
    expect(lit()).toEqual([]);
    rerender(
      <UnitsAppearanceSection
        {...props}
        profile={makeProfile({ preferredDistanceUnit: "mi" })}
      />
    );
    expect(lit()).toEqual(["mi", "/mi"]);
  });
});

describe("appearance", () => {
  it("switches the theme from the option not chosen, and only then", () => {
    const { selectTheme } = renderSection({}, "dark");
    fireEvent.click(option("Theme", "Dark"));
    expect(selectTheme).not.toHaveBeenCalled();
    fireEvent.click(option("Theme", "Light"));
    expect(selectTheme).toHaveBeenCalledWith("light");
    expect(track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "theme",
      value: "light",
    });
  });

  it("offers System, which follows the phone", () => {
    const { selectTheme } = renderSection({}, "dark");
    fireEvent.click(option("Theme", "System"));
    expect(selectTheme).toHaveBeenCalledWith("system");
  });

  it("hides the weight number from its switch", () => {
    const { toggleHideWeightNumber } = renderSection({
      hideWeightNumber: false,
    });
    const control = screen.getByRole("switch", { name: "Hide weight number" });
    expect(control).toHaveAttribute("aria-checked", "false");
    fireEvent.click(control);
    expect(toggleHideWeightNumber).toHaveBeenCalledTimes(1);
  });
});
