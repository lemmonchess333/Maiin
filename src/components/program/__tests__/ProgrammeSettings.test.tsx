/**
 * Pgm4: ProgrammeSettings — the free programme editor, in two views.
 *
 * Pins the contract that replaced the onboarding-retake + the 6-step
 * ConfigurePlanModal wizard + the ProgramSettingsPanel sheet:
 *   1. Plan-shaping edits run buildPlan + configurePlan with
 *      preserveHistory:true, and equipment/injuries are now EDITABLE
 *      (sourced from the form, not threaded read-only from profile).
 *   2. The engine toggles live-save via updateSettings (no rebuild).
 *   3. Reset calls regenerateProgram.
 *   4. The save action is gated until a field actually changes.
 *   5. Neither save nor reset runs before the programme has loaded
 *      (`readiness`), since both are built on it.
 *
 * The lifting fields live in ONE view, Settings → Lift plan, and the
 * reset is at its foot. A second view, for a Programme page that showed
 * the setup and edited nothing, went with that page in Trim1 call 2.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  within,
  act,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({
    open,
    title,
    children,
  }: {
    open: boolean;
    title: string | null;
    children: React.ReactNode;
  }) =>
    open ? (
      <div role="dialog" aria-label={title ?? undefined}>
        {title && <h2>{title}</h2>}
        {children}
      </div>
    ) : null,
}));

import ProgrammeSettings from "../ProgrammeSettings";
import type { UserProfile } from "@/lib/auth";
import { toast } from "@/lib/toast";
import { PLAN_SAVES_TOO_OFTEN } from "@/lib/callableErrors";
import {
  NO_EQUIPMENT_BEGINNER_BAR_NOTE,
  NO_EQUIPMENT_PULL_NOTE,
} from "@/features/program/noEquipment";
import type { ProgramState } from "@/features/program/programTypes";
import type { ProgramReadiness } from "@/features/program/useProgram";
import type { DatedRun } from "@/features/program/layoffDetection";
import { buildPlan } from "@/features/program/planBuilder";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import { SPORT_CHANGE } from "@/test/journeyScreens";
import { EXERCISE_WARNING } from "@/lib/exerciseWarning";

const configureSpy = vi.fn(async (..._args: unknown[]) => ({ data: {} }));
vi.mock("firebase/functions", () => ({
  httpsCallable: () => configureSpy,
}));
vi.mock("@/lib/firebase", () => ({
  functions: {},
  db: {},
  auth: { currentUser: { uid: "u-1" } },
  storage: {},
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
// The real builder, watched: a save's plan is built by it as in the app.
vi.mock("@/features/program/planBuilder", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("@/features/program/planBuilder")>();
  return { ...real, buildPlan: vi.fn(real.buildPlan) };
});

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: "u-1",
    displayName: "Test",
    email: "t@example.com",
    primaryGoal: "hypertrophy",
    experience: "intermediate",
    weeklyWorkoutsTarget: 4,
    preferredSplit: "ppl",
    equipment: "full_gym",
    injuries: [],
    runMode: "freeform",
    weeklyRunDaysTarget: 2,
    program: { goal: "recomp" },
    ...overrides,
  } as UserProfile;
}

const programState = {
  workouts: [] as ProgramState["workouts"],
  settings: { autoProgression: true, smallPlates: false },
} as ProgramState;

/** Where the page sent the user. */
function LocationProbe() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

/** What `useProgram` hands the page; by default the programme has loaded. */
type Programme = {
  readiness?: ProgramReadiness;
  programState?: ProgramState | null;
  recentRuns?: readonly DatedRun[] | null;
};

function setup(
  profileOverrides: Partial<UserProfile> = {},
  stateOverride?: ProgramState,
  programme: Programme = {}
) {
  const updateSettings = vi.fn();
  const regenerateProgram = vi.fn();
  const onOpenWeeklyLayout = vi.fn();
  const refreshProfile = vi.fn().mockResolvedValue(undefined);
  const profile = makeProfile(profileOverrides);
  const page = ({
    readiness = "ready",
    programState: loaded = stateOverride ?? programState,
    recentRuns = null,
  }: Programme) => (
    <MemoryRouter>
      <ProgrammeSettings
        recentRuns={recentRuns}
        profile={profile}
        programState={loaded}
        readiness={readiness}
        updateSettings={updateSettings}
        regenerateProgram={regenerateProgram}
        refreshProfile={refreshProfile}
        onOpenWeeklyLayout={onOpenWeeklyLayout}
      />
      <LocationProbe />
    </MemoryRouter>
  );
  const { rerender } = render(page(programme));
  return {
    updateSettings,
    regenerateProgram,
    refreshProfile,
    onOpenWeeklyLayout,
    /** The programme arrives, as `useProgram` re-renders the page with it. */
    load: (next: Programme) => rerender(page(next)),
  };
}

/** Open a SettingsRow picker sheet and choose an option inside it. */
function pickFocus(label: string) {
  fireEvent.click(screen.getByRole("button", { name: /^Training focus/i }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Training focus" })).getByText(
      label
    )
  );
}

function pickExperience(label: string) {
  fireEvent.click(screen.getByRole("button", { name: /^Experience/i }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Experience" })).getByRole(
      "button",
      { name: new RegExp(`^${label}`, "i") }
    )
  );
}

function pickEquipment(label: string) {
  fireEvent.click(screen.getByRole("button", { name: /^Equipment access/i }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Equipment access" })).getByText(
      label
    )
  );
}

function pickInjuries(...labels: string[]) {
  fireEvent.click(screen.getByRole("button", { name: /^Injuries/i }));
  const dialog = screen.getByRole("dialog", { name: "Injuries" });
  for (const label of labels) {
    fireEvent.click(within(dialog).getByText(label));
  }
  fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
}

beforeEach(() => {
  cleanup();
  configureSpy.mockClear();
  vi.mocked(buildPlan).mockClear();
});

describe("ProgrammeSettings — the week's layout", () => {
  const row = () => screen.getByRole("button", { name: /^Weekly layout/ });
  const DAY = "2026-10-05";

  it.each([
    [4, 3, "4 lifts · 3 runs"],
    [5, 3, "5 lifts · 3 runs · 1 double day"],
    [2, 1, "2 lifts · 1 run · 4 rest days"],
    [6, 0, "6 lifts · 1 rest day"],
  ])(
    "counts %i lift days and %i run days as Train does",
    (lifts, runs, line) => {
      setup({
        weeklyWorkoutsTarget: lifts,
        ...(runs > 0
          ? {
              runMode: "race_prep",
              weeklyRunDaysTarget: runs,
              raceGoal: { distance: "10k", targetDate: DAY },
            }
          : {}),
      } as Partial<UserProfile>);
      expect(row()).toHaveTextContent(new RegExp(`^Weekly layout${line}$`));
    }
  );
});

describe("ProgrammeSettings — the lifting editor (Section-Split)", () => {
  it("shows lifting controls and the reset, and no nutrition or running", () => {
    setup({});
    // Lifting-shaping controls are present as compact iOS Settings rows & schedule controls.
    expect(screen.getByText("Training focus")).toBeInTheDocument();
    expect(screen.getByText("Lift days per week")).toBeInTheDocument();
    expect(screen.getByText("Equipment access")).toBeInTheDocument();
    expect(screen.getByText("Injuries")).toBeInTheDocument();
    // Out-of-scope sections are gone.
    expect(screen.queryByText("Nutrition phase")).not.toBeInTheDocument();
    expect(screen.queryByText("Running")).not.toBeInTheDocument();
    // The reset closes the editor (Trim1 call 2). It was the foot of a
    // Programme page that held nothing else of its own.
    expect(
      screen.getByRole("button", { name: /reset programme/i })
    ).toBeInTheDocument();
  });

  it("names each control once, with no group title stacked over it", () => {
    setup({});
    // "Goal" over "Training focus" read as two tiers of one heading.
    for (const outer of ["Goal", "Weekly plan", "Constraints"])
      expect(screen.queryByRole("heading", { name: outer })).toBeNull();
    expect(
      screen.getByRole("button", { name: /Training focus.*Build muscle/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Lift days per week" })
    ).toBeInTheDocument();
    // The toggles have no headings of their own, so their group keeps one.
    expect(
      screen.getByRole("heading", { name: "Advanced" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("These save as you switch them.")
    ).toBeInTheDocument();
  });

  it("D14: no run controls in the lift editor — the run plan has its own page", () => {
    setup({
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: "2027-01-01" },
    });
    expect(
      screen.queryByLabelText(/run days per week/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Long-run volume")).not.toBeInTheDocument();
    expect(screen.queryByText("Intensity")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/target date/i)).not.toBeInTheDocument();
  });

  it("a rebuild builds this week's race runs from the recent runs", async () => {
    // A running starting point climbs this week from what was done; left
    // out, the save built the week as if every run had been followed.
    const recentRuns: DatedRun[] = [
      { date: "2026-11-03", distance: 5000, duration: 1800 },
    ];
    setup(
      {
        runMode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2027-03-01" },
      },
      undefined,
      { recentRuns }
    );
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(vi.mocked(buildPlan)).toHaveBeenCalledWith(
      expect.objectContaining({ recentRuns })
    );
  });

  it("D14: a rebuild threads the SAVED race plan through unchanged", async () => {
    // Whole, with the race link and goal time: configurePlan stores the goal
    // it is sent in place of the one there.
    const raceGoal = {
      distance: "half" as const,
      targetDate: "2027-03-01",
      eventName: "The Big Half",
      eventSpaceId: "the-big-half",
      targetTimeS: 6300,
    };
    setup({
      runMode: "race_prep",
      raceGoal,
      weeklyRunDaysTarget: 3,
      runVolume: "lighter",
      runDifficulty: "harder",
    });
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const arg = configureSpy.mock.calls[0][0] as {
      profileUpdates?: Record<string, unknown>;
    };
    expect(arg.profileUpdates?.runMode).toBe("race_prep");
    expect(arg.profileUpdates?.raceGoal).toEqual(raceGoal);
  });

  it("a save refused for coming too often says to wait, and keeps the change", async () => {
    configureSpy.mockRejectedValueOnce(
      Object.assign(
        new Error("Too many attempts. Try again in a few minutes."),
        {
          code: "functions/resource-exhausted",
        }
      )
    );
    setup({});
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^save$/i }));
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(PLAN_SAVES_TOO_OFTEN)
    );
    expect(
      screen.getByRole("button", { name: /save changes/i })
    ).toBeInTheDocument();
  });

  it.each([
    [
      "says what changed, in the server's words",
      Object.assign(
        new Error(
          "Your programme changed while you were editing. Review the latest plan and try again."
        ),
        { code: "functions/failed-precondition" }
      ),
      "Your programme changed while you were editing. Review the latest plan and try again.",
    ],
    [
      "never shows a deletion lock's message, which names the account",
      Object.assign(
        new Error(
          "Account u-123 has an in-progress deletion. Writes are frozen until the deletion completes or is cancelled."
        ),
        {
          code: "functions/failed-precondition",
          details: { errorCode: "account-deleting", uid: "u-123" },
        }
      ),
      "Your programme changed. Reopen settings to review the latest plan before saving.",
    ],
  ])("a save refused as out of date %s", async (_label, err, shown) => {
    configureSpy.mockRejectedValueOnce(err);
    setup({});
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(shown));
  });

  it("a lift edit still saves via configurePlan (rebuild path intact)", async () => {
    const { refreshProfile } = setup({});
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(refreshProfile).toHaveBeenCalledTimes(1));
    const arg = configureSpy.mock.calls[0][0] as {
      profileUpdates?: Record<string, unknown>;
    };
    // Running is preserved (threaded unchanged) — freeform, no race goal.
    expect(arg.profileUpdates?.runMode ?? "freeform").toBe("freeform");
  });
});

describe("ProgrammeSettings — save gating", () => {
  it("save is hidden until a field changes, then enabled", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: /save changes/i })
    ).not.toBeInTheDocument();

    pickFocus("Get stronger");
    const saveNow = screen.getByRole("button", { name: /save changes/i });
    expect(saveNow).not.toBeDisabled();
  });
});

describe("ProgrammeSettings — rebuild path", () => {
  it("Save → confirm → configurePlan called with preserveHistory and EDITABLE equipment/injuries", async () => {
    setup();

    // Change focus, equipment, and add an injury — all rebuild-class.
    pickFocus("Get stronger");
    pickEquipment("Home gym");
    pickInjuries("Knee");

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    // Confirmation modal Save
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.primaryGoal).toBe("strength");
    // equipment + injuries now flow from the form (the capability gap closed)
    expect(payload.profileUpdates.equipment).toBe("home_gym");
    expect(payload.profileUpdates.injuries).toEqual(["knee"]);
  });

  it("changing another field preserves the derived nutrition phase unchanged", async () => {
    setup(); // program.goal = "recomp"
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: { program?: { goal: string } };
    };
    // Phase threads through untouched — the lift edit didn't disturb it.
    expect(payload.profileUpdates.program).toEqual({ goal: "recomp" });
  });
});

describe("ProgrammeSettings — session length (Lift4 (5))", () => {
  it("edits the session length beside the lift days, and saves it with the plan", async () => {
    setup({ liftTimeBudgetMinutes: 60 });
    const lengths = screen.getByRole("radiogroup", {
      name: "Minutes per lift session",
    });
    expect(
      within(lengths).getByRole("radio", { name: "60 min" })
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(lengths).getByRole("radio", { name: "45 min" }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    // The confirm says what a re-fit does before it happens.
    expect(
      screen.getByText(/sets are refitted to sessions of about 45 minutes/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.liftTimeBudgetMinutes).toBe(45);
  });

  it("reads an older 90-minute answer as 75+", () => {
    setup({ liftTimeBudgetMinutes: 90 });
    expect(screen.getByRole("radio", { name: "75+ min" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
  });
});

describe("ProgrammeSettings — what do you have? (Lift4 (11))", () => {
  it("offers a barbell and a rack beside a home gym, and saves it with the plan", async () => {
    setup({ equipment: "full_gym" });
    // A full gym has barbells.
    expect(
      screen.queryByRole("switch", { name: "A barbell and a rack" })
    ).toBeNull();
    pickEquipment("Home gym");
    const bar = screen.getByRole("switch", { name: "A barbell and a rack" });
    expect(bar).toHaveAttribute("aria-checked", "false");
    fireEvent.click(bar);
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    // The confirm's recap names it.
    expect(
      within(screen.getByRole("alertdialog")).getByText("A barbell and a rack")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.equipment).toBe("home_gym");
    expect(payload.profileUpdates.barbellAtHome).toBe(true);
  });

  it("shows the answer the person gave", () => {
    setup({ equipment: "home_gym", barbellAtHome: true });
    expect(
      screen.getByRole("switch", { name: "A barbell and a rack" })
    ).toHaveAttribute("aria-checked", "true");
  });

  it("asks about a pull-up bar at home, keeps an older plan's, and saves an answer", async () => {
    // An older Minimal plan, never asked: it has its pull-ups, so yes.
    setup({ equipment: "minimal" });
    const bar = screen.getByRole("switch", { name: "A pull-up bar" });
    expect(bar).toHaveAttribute("aria-checked", "true");
    fireEvent.click(bar);
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(
      within(screen.getByRole("alertdialog")).getByText("A pull-up bar")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.pullUpBar).toBe(false);
  });

  it("starts a newly chosen setup from its own bar answer, and asks a gym nothing", () => {
    setup({ equipment: "full_gym" });
    expect(screen.queryByRole("switch", { name: "A pull-up bar" })).toBeNull();
    pickEquipment("Home gym");
    expect(
      screen.getByRole("switch", { name: "A pull-up bar" })
    ).toHaveAttribute("aria-checked", "true");
    pickEquipment("Minimal");
    expect(
      screen.getByRole("switch", { name: "A pull-up bar" })
    ).toHaveAttribute("aria-checked", "false");
    // No equipment asks too, off until turned on, and says what that means.
    pickEquipment("No equipment");
    expect(
      screen.getByRole("switch", { name: "A pull-up bar" })
    ).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(NO_EQUIPMENT_PULL_NOTE)).toBeInTheDocument();
  });

  it("drops the no-pull note once a bar gives the plan its pull", () => {
    setup({ equipment: "no_equipment", experience: "intermediate" });
    const bar = screen.getByRole("switch", { name: "A pull-up bar" });
    expect(bar).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(NO_EQUIPMENT_PULL_NOTE)).toBeInTheDocument();
    fireEvent.click(bar);
    expect(screen.queryByText(NO_EQUIPMENT_PULL_NOTE)).toBeNull();
    expect(screen.queryByText(NO_EQUIPMENT_BEGINNER_BAR_NOTE)).toBeNull();
  });

  it("tells a beginner with a bar why the plan still has no pull-ups", () => {
    setup({
      equipment: "no_equipment",
      experience: "beginner",
      pullUpBar: true,
    });
    expect(
      screen.getByRole("switch", { name: "A pull-up bar" })
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByText(NO_EQUIPMENT_BEGINNER_BAR_NOTE)
    ).toBeInTheDocument();
    expect(screen.queryByText(NO_EQUIPMENT_PULL_NOTE)).toBeNull();
  });

  it("saves how many pull-ups they can do, and swaps the plan's (H5)", async () => {
    setup({ equipment: "full_gym", experience: "intermediate" });
    fireEvent.click(
      within(
        screen.getByRole("radiogroup", {
          name: "How many pull-ups can you do?",
        })
      ).getByRole("radio", { name: "None" })
    );
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    const recap = within(screen.getByRole("alertdialog"));
    expect(recap.getByText("Pull-ups you can do")).toBeInTheDocument();
    // The pull lifts do change, so it doesn't say every workout stays.
    expect(
      recap.getByText(
        /Your pull-ups change to match your answer, and your other exercises stay\./
      )
    ).toBeInTheDocument();
    expect(recap.queryByText(/keep your current workouts/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.pullUps).toBe(0);
  });

  it("asks no equipment only about a bar, and saves it with the plan", async () => {
    setup({ equipment: "home_gym", barbellAtHome: true });
    pickEquipment("No equipment");
    // With no equipment there is no barbell to have.
    expect(
      screen.queryByRole("switch", { name: "A barbell and a rack" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "A pull-up bar" }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    const recap = within(screen.getByRole("alertdialog"));
    expect(recap.getByText("No equipment")).toBeInTheDocument();
    expect(recap.queryByText("A barbell and a rack")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.equipment).toBe("no_equipment");
    expect(payload.profileUpdates.pullUpBar).toBe(true);
  });
});

describe("ProgrammeSettings — toggles live-save without rebuild", () => {
  it("asks about small plates, off until turned on, in Microloading's place (Lift4 (6))", () => {
    const { updateSettings } = setup();
    expect(screen.queryByText(/microloading/i)).toBeNull();
    const plates = screen.getByRole("switch", { name: /i have small plates/i });
    expect(plates).toHaveAttribute("aria-checked", "false");
    fireEvent.click(plates);
    expect(updateSettings).toHaveBeenCalledWith({ smallPlates: true });
    // It steps a belt too (Pgm8 L6), and says so.
    expect(
      screen.getByText(
        "Barbell lifts and weight on a belt go up 1.25 kg at a time instead of 2.5 kg."
      )
    ).toBeInTheDocument();
  });

  it("toggling auto-progression calls updateSettings, not configurePlan", () => {
    const { updateSettings } = setup();
    fireEvent.click(screen.getByRole("switch", { name: /auto progression/i }));
    expect(updateSettings).toHaveBeenCalledWith({ autoProgression: false });
    expect(configureSpy).not.toHaveBeenCalled();
  });
});

describe("ProgrammeSettings — the reset, at the editor's foot", () => {
  /* Trim1 call 2. A Programme page held the reset under a summary of the
     setup and four rows that opened other pages. Settings lists Lift plan
     and Run plan itself now, so the page is gone and the reset is here. */
  it("comes after the form and whatever the page adds to it", () => {
    render(
      <MemoryRouter>
        <ProgrammeSettings
          recentRuns={null}
          profile={makeProfile()}
          programState={programState}
          readiness="ready"
          updateSettings={vi.fn()}
          regenerateProgram={vi.fn()}
          refreshProfile={vi.fn().mockResolvedValue(undefined)}
          onOpenWeeklyLayout={vi.fn()}
          afterForm={<p>The page's own addition</p>}
        />
      </MemoryRouter>
    );
    const advanced = screen.getByRole("heading", { name: "Advanced" });
    const added = screen.getByText("The page's own addition");
    const reset = screen.getByRole("button", { name: /reset programme/i });
    const follows = (a: Node, b: Node) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(follows(advanced, added)).toBeTruthy();
    expect(follows(added, reset)).toBeTruthy();
  });

  it("has no page of rows that only open other pages", () => {
    setup({});
    expect(screen.queryByText("Current setup")).not.toBeInTheDocument();
    for (const name of [/^lift plan/i, /^run plan/i, /^nutrition phase/i]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("Reset → confirm → regenerateProgram", () => {
    const { regenerateProgram } = setup({});
    fireEvent.click(screen.getByRole("button", { name: /reset programme/i }));
    expect(
      within(screen.getByRole("alertdialog")).getByText(
        /logged workouts and runs stay in progress/i
      )
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^reset$/i }));
    expect(regenerateProgram).toHaveBeenCalledTimes(1);
    // The lifts only: a run plan stays where it is (H9).
    expect(regenerateProgram).toHaveBeenCalledWith();
  });

  it("Reset says the run plan stays where it is, when there is one", () => {
    const raceGoal = { distance: "half" as const, targetDate: "2099-06-07" };
    setup({ runMode: "race_prep", raceGoal }, {
      ...programState,
      runPlan: { mode: "race_prep", raceGoal, currentWeek: 9, totalWeeks: 16 },
    } as ProgramState);
    expect(
      screen.getByText(/your run plan stays where it is/i)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /reset programme/i }));
    const dialog = within(screen.getByRole("alertdialog"));
    expect(
      dialog.getByText(/lifting starts again at week 1/i)
    ).toBeInTheDocument();
    expect(
      dialog.getByText(/your run plan stays where it is/i)
    ).toBeInTheDocument();
  });

  it("Reset says nothing of a run plan when there is none", () => {
    setup({});
    fireEvent.click(screen.getByRole("button", { name: /reset programme/i }));
    const dialog = within(screen.getByRole("alertdialog"));
    expect(dialog.getByText(/you start again at week 1/i)).toBeInTheDocument();
    expect(screen.queryByText(/run plan stays/i)).toBeNull();
  });

  it("the confirmation is named, takes focus, and Escape cancels it", async () => {
    const { regenerateProgram } = setup({});
    fireEvent.click(screen.getByRole("button", { name: /reset programme/i }));
    const dialog = screen.getByRole("alertdialog", {
      name: "Reset programme?",
    });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    // The safe button first: Enter on arrival does not reset.
    expect(document.activeElement).toHaveTextContent("Cancel");
    fireEvent.keyDown(document, { key: "Escape" });
    // Gone once its exit animation has run.
    await vi.waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull()
    );
    expect(regenerateProgram).not.toHaveBeenCalled();
  });

  it("a reset that fails says so, rather than nothing", async () => {
    const { regenerateProgram } = setup({});
    regenerateProgram.mockRejectedValueOnce(
      Object.assign(new Error("Missing or insufficient permissions."), {
        code: "permission-denied",
      })
    );
    fireEvent.click(screen.getByRole("button", { name: /reset programme/i }));
    fireEvent.click(screen.getByRole("button", { name: /^reset$/i }));
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t reset your programme. Try again."
      )
    );
    expect(toast.success).not.toHaveBeenCalledWith("Programme reset");
  });
});

describe("ProgrammeSettings — waits for the programme it is built on", () => {
  /* As in the Run plan editor: `useProgram` paints before the server has
     answered, with `programState` null (or the cached copy) and
     `readiness` "pending". Save changes was live then, and its confirm
     built a plan from no programme and sent `baseProgramState: null`,
     which the server refuses as a conflict while a programme exists; the
     reset rebuilt from null the same way. */
  const LOADED = {
    goal: "recomp",
    currentPhase: "build",
    weekNumber: 5,
    splitType: "upper_lower",
    workouts: [],
    updatedAt: 1,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
  } as unknown as ProgramState;
  const LOAD_FAILED =
    "Couldn’t load your programme. Reopen this page to try again.";

  it("Save changes waits while the programme loads, then saves on it", async () => {
    const page = setup({}, undefined, {
      readiness: "pending",
      programState: null,
    });
    pickFocus("Get stronger");

    // The anchor: the Save under test is on screen, named, and loading.
    const waiting = screen.getByRole("button", { name: "Save changes" });
    expect(waiting).toHaveAttribute("aria-busy", "true");
    expect(waiting).toBeDisabled();
    fireEvent.click(waiting);
    await act(async () => {});
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(configureSpy).not.toHaveBeenCalled();

    page.load({ readiness: "ready", programState: LOADED });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Save",
      })
    );
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalled());
    expect(configureSpy).toHaveBeenCalledTimes(1);
    // Built on the programme that loaded and committed against it: its
    // week carries over, where a plan from nothing starts at 1.
    const payload = configureSpy.mock.calls[0][0] as {
      baseProgramState: unknown;
      programState: { weekNumber: number };
    };
    expect(payload.baseProgramState).toEqual(LOADED);
    expect(payload).not.toHaveProperty("supportsTrainingPause");
    expect(payload.programState.weekNumber).toBe(5);
  });

  it("marks the lift editor's save when the original run plan is paused", async () => {
    const paused: ProgramState = {
      ...LOADED,
      runPlan: {
        mode: "rolling",
        rollingGoal: "build_10k",
        pause: {
          kind: "ill",
          since: localDateString(),
          askedWeek: localWeekKey(),
        },
      },
    };
    setup({}, undefined, { programState: paused });
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    fireEvent.click(await screen.findByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0];
    expect(payload).toMatchObject({
      baseProgramState: paused,
      supportsTrainingPause: true,
    });
    expect(payload).not.toHaveProperty("programState.supportsTrainingPause");
  });

  it("a failed load says so, and Save changes opens nothing", () => {
    setup({}, undefined, { readiness: "failed", programState: null });
    pickFocus("Get stronger");

    const save = screen.getByRole("button", { name: "Save changes" });
    expect(save).toHaveAccessibleDescription(LOAD_FAILED);
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(configureSpy).not.toHaveBeenCalled();
  });

  it("Reset waits while the programme loads, then resets", async () => {
    const page = setup({}, undefined, {
      readiness: "pending",
      programState: null,
    });
    fireEvent.click(screen.getByRole("button", { name: /reset programme/i }));

    const dialog = screen.getByRole("alertdialog");
    const waiting = within(dialog).getByRole("button", { name: "Reset" });
    expect(waiting).toHaveAttribute("aria-busy", "true");
    expect(waiting).toBeDisabled();
    // Cancel never waits.
    expect(
      within(dialog).getByRole("button", { name: "Cancel" })
    ).toBeEnabled();
    fireEvent.click(waiting);
    await act(async () => {});
    expect(page.regenerateProgram).not.toHaveBeenCalled();

    page.load({ readiness: "ready", programState: LOADED });
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Reset",
      })
    );
    await vi.waitFor(() =>
      expect(page.regenerateProgram).toHaveBeenCalledTimes(1)
    );
  });

  it("a failed load says so in the reset dialog, and Reset does nothing", async () => {
    const { regenerateProgram } = setup({}, undefined, {
      readiness: "failed",
      programState: null,
    });
    fireEvent.click(screen.getByRole("button", { name: /reset programme/i }));

    const reset = within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Reset",
    });
    expect(reset).toHaveAccessibleDescription(LOAD_FAILED);
    expect(reset).toBeDisabled();
    fireEvent.click(reset);
    await act(async () => {});
    expect(regenerateProgram).not.toHaveBeenCalled();
  });
});

describe("ProgrammeSettings — injuries mutual exclusion", () => {
  it("selecting a specific injury clears 'none', and selecting 'none' clears the rest", () => {
    setup({ injuries: ["none"] });
    // pick knee -> none should drop, save payload reflects it
    pickInjuries("Knee", "Shoulder");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    return vi.waitFor(() => {
      const payload = configureSpy.mock.calls[0][0] as {
        profileUpdates: { injuries: string[] };
      };
      expect(payload.profileUpdates.injuries).toEqual(
        expect.arrayContaining(["knee", "shoulder"])
      );
      expect(payload.profileUpdates.injuries).not.toContain("none");
    });
  });

  it("shows No injuries as picked when none are saved, and tapping it changes nothing", () => {
    setup({ injuries: [] });
    fireEvent.click(screen.getByRole("button", { name: /^Injuries/i }));
    const none = within(
      screen.getByRole("dialog", { name: "Injuries" })
    ).getByRole("button", { name: /No injuries/ });
    expect(none).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(none);
    expect(none).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /save changes/i })).toBeNull();
  });
});

describe("ProgrammeSettings — the exercise warning", () => {
  it("stays visible on the page and sits under the injury choices inside the Injuries sheet", () => {
    // The Terms send people to "the warnings in the app"; Lift plan is
    // where injuries are changed after setup.
    setup();
    expect(screen.getByText(EXERCISE_WARNING)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Injuries/i }));
    const dialog = screen.getByRole("dialog", { name: "Injuries" });
    const warning = within(dialog).getByText(EXERCISE_WARNING);
    const options = within(dialog).getAllByText(
      /^(No injuries|Lower back|Shoulder|Knee|Elbow)$/
    );
    for (const option of options) {
      expect(
        option.compareDocumentPosition(warning) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
    expect(options.length).toBeGreaterThanOrEqual(5);
  });
});

describe("ProgrammeSettings — split is a derived display (Pgm5 Q1)", () => {
  it("renders the current split as read-only text, not a selectable card", () => {
    // liftDays 4, programState has no splitType → chooseSplit(4) = upper_lower
    setup();
    expect(screen.getByText("Upper / Lower")).toBeInTheDocument();
    // No clickable split option remains — the picker is gone.
    expect(
      screen.queryByRole("button", {
        name: /full body|push \/ pull \/ legs|upper \/ lower/i,
      })
    ).not.toBeInTheDocument();
  });

  it("names the split from the days for one this build can't name", () => {
    // A newer app's split, read by this one: no "undefined", and the card
    // reads as the engine would build the saved days.
    setup({}, {
      ...programState,
      splitType: "a_newer_apps_split",
    } as unknown as ProgramState);
    expect(screen.getByText("Upper / Lower")).toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });

  it("threads the persisted preferredSplit through save (inert, not chosen)", async () => {
    setup(); // saved preferredSplit = "ppl"
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.preferredSplit).toBe("ppl");
  });
});

describe("ProgrammeSettings — save disclosure reflects structure-preservation (Pgm5 Q3)", () => {
  it("a lift-days change names the customization reset", () => {
    setup(); // saved liftDays 4
    fireEvent.click(screen.getByRole("radio", { name: "5" }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(
      screen.getByText(/rebuilds your weekly structure/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/added, removed, or reordered will be reset/i)
    ).toBeInTheDocument();
  });

  it("a content-only change reassures that workouts are kept", () => {
    setup();
    // Equipment is the content-only driver here: post-LIFT-EV-06 a GOAL
    // change with a real prescription shows the keep-or-represcribe choice
    // instead (its own describe below).
    pickEquipment("Home gym");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(screen.getByText(/keep your current workouts/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/rebuilds your weekly structure/i)
    ).not.toBeInTheDocument();
  });
});

describe("ProgrammeSettings — keep-or-represcribe on a same-frequency goal change (LIFT-EV-06)", () => {
  // A real 4-day prescription, so buildPlan's preserve branch runs and the
  // choice exists. Minimal exercises carrying the fields represcribe touches.
  const liftEx = (id: string, category: string) => ({
    name: id,
    exerciseId: id,
    movementCategory: category,
    sets: 3,
    baseSets: 3,
    reps: 10,
    baseReps: 10,
    repRangeMax: 12,
    weight: 60,
    progressionType: "double",
    lastSuccessfulWeight: 60,
    lastAttemptedWeight: 60,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
  });
  const liftState = {
    settings: { autoProgression: true, smallPlates: false },
    splitType: "upper_lower",
    weekNumber: 5,
    currentPhase: "progression",
    goal: "recomp",
    workouts: [
      {
        dayName: "Upper A",
        dayType: "upper",
        exercises: [liftEx("bench-press", "horizontal_push")],
      },
      {
        dayName: "Lower A",
        dayType: "lower",
        exercises: [liftEx("back-squat", "squat")],
      },
      {
        dayName: "Upper B",
        dayType: "upper",
        exercises: [liftEx("overhead-press", "vertical_push")],
      },
      {
        dayName: "Lower B",
        dayType: "lower",
        exercises: [liftEx("deadlift", "hinge")],
      },
    ],
  } as unknown as ProgramState;

  it("offers the choice with honest consequence copy, no silent default", () => {
    setup({}, liftState);
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    // Both explicit saves, plus cancel — the single "Save" is gone.
    expect(
      screen.getByRole("button", { name: /save and update sessions/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /save, keep current sessions/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^save$/i })).toBeNull();
    // Consequence copy names the new focus and its rep target.
    expect(screen.getByText(/New focus: Get stronger/i)).toBeInTheDocument();
  });

  it("'update sessions' sends the represcribed workouts through configurePlan", async () => {
    const { represcribeWorkouts } =
      await import("@/features/program/represcribe");
    setup({}, liftState);
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /save and update sessions/i })
    );
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      programState: { workouts: unknown };
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.primaryGoal).toBe("strength");
    // Exactly the training-block transform, applied to the preserved week.
    expect(payload.programState.workouts).toEqual(
      represcribeWorkouts(liftState.workouts, "strength", "intermediate")
    );
  });

  it("'keep current sessions' sends the workouts verbatim", async () => {
    setup({}, liftState);
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /save, keep current sessions/i })
    );
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      programState: { workouts: unknown };
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.primaryGoal).toBe("strength");
    expect(payload.programState.workouts).toEqual(liftState.workouts);
  });

  it("offers the choice when the level changes too, and re-aims at the new level", async () => {
    // A level change keeps the plan (Lift4 (12)), so the focus would go
    // nowhere without the choice.
    const { represcribeWorkouts } =
      await import("@/features/program/represcribe");
    setup({}, liftState);
    pickFocus("Get stronger");
    pickExperience("Advanced");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /save and update sessions/i })
    );
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      programState: { workouts: unknown };
    };
    expect(payload.programState.workouts).toEqual(
      represcribeWorkouts(liftState.workouts, "strength", "advanced")
    );
  });

  it("no choice when lift days change too — the rebuild arm owns that", () => {
    setup({}, liftState);
    pickFocus("Get stronger");
    fireEvent.click(screen.getByRole("radio", { name: "5" }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(
      screen.queryByRole("button", { name: /save and update sessions/i })
    ).toBeNull();
    expect(screen.getByRole("button", { name: /^save$/i })).toBeInTheDocument();
  });
});

/* Eng1 call 6: moving up a level offers once, in the save, to give the
   supporting lifts the new level's sets. Sets only, never a rebuild. */
describe("ProgrammeSettings — supporting sets when the level goes up (Eng1 call 6)", () => {
  /** A beginner's four-day plan, fitted to an hour, as setup builds it. */
  function beginner(): { profile: UserProfile; programState: ProgramState } {
    const plan = buildPlan({
      primaryGoal: "general",
      nutritionPhase: "recomp",
      experience: "beginner",
      liftDays: 4,
      preferredSplit: "upper_lower",
      runMode: "freeform",
      weeklyRunDays: 0,
      equipment: "full_gym",
      injuries: [],
      sessionMinutes: 60,
      bodyweightKg: 80,
      currentDate: localDateString(new Date()),
      preserveHistory: false,
    });
    vi.mocked(buildPlan).mockClear();
    return {
      profile: makeProfile({
        ...plan.profileUpdates,
        experience: "beginner",
      } as Partial<UserProfile>),
      programState: plan.programState,
    };
  }
  const accessorySets = (workouts: ProgramState["workouts"]) =>
    workouts.flatMap((d) =>
      d.exercises.filter((e) => e.isAccessory === true).map((e) => e.sets)
    );
  const lifts = (workouts: ProgramState["workouts"]) =>
    workouts.map((d) => d.exercises.map((e) => e.exerciseId));

  it("asks in the save, with what changes and what stays", () => {
    const { profile, programState: plan } = beginner();
    setup(profile, plan);
    pickExperience("Intermediate");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    const dialog = screen.getByRole("alertdialog");
    expect(
      within(dialog).getByText(
        /supporting lifts? to 3 sets, fitted to your 60 min sessions, or keep their sets/
      )
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /save and update sets/i })
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /save, keep sets/i })
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /^save$/i })
    ).toBeNull();
  });

  it("'update sets' gives the supporting lifts their sets, and nothing else moves", async () => {
    const { profile, programState: plan } = beginner();
    setup(profile, plan);
    pickExperience("Intermediate");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /save and update sets/i })
    );
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const sent = (
      configureSpy.mock.calls[0][0] as {
        programState: { workouts: ProgramState["workouts"] };
      }
    ).programState.workouts;
    expect(lifts(sent)).toEqual(lifts(plan.workouts));
    const before = accessorySets(plan.workouts);
    const after = accessorySets(sent);
    expect(after.every((n, k) => n >= before[k])).toBe(true);
    expect(after.some((n, k) => n > before[k])).toBe(true);
    expect(after.every((n) => n <= 3)).toBe(true);
    // The main lifts keep their sets: a level change re-aims their reps.
    const mains = (w: ProgramState["workouts"]) =>
      w.flatMap((d) =>
        d.exercises.filter((e) => e.isAccessory !== true).map((e) => e.sets)
      );
    expect(mains(sent)).toEqual(mains(plan.workouts));
  });

  it("'keep sets' saves the level and leaves every set as it was", async () => {
    const { profile, programState: plan } = beginner();
    setup(profile, plan);
    pickExperience("Intermediate");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.click(screen.getByRole("button", { name: /save, keep sets/i }));
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      programState: { workouts: ProgramState["workouts"] };
      profileUpdates: Record<string, unknown>;
    };
    expect(payload.profileUpdates.experience).toBe("intermediate");
    expect(accessorySets(payload.programState.workouts)).toEqual(
      accessorySets(plan.workouts)
    );
  });

  it("asks nothing when the level goes down, or with new lift days", () => {
    const { profile, programState: plan } = beginner();
    setup({ ...profile, experience: "intermediate" }, plan);
    pickExperience("Beginner");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(
      screen.queryByRole("button", { name: /save and update sets/i })
    ).toBeNull();
    cleanup();
    setup(profile, plan);
    pickExperience("Intermediate");
    fireEvent.click(screen.getByRole("radio", { name: "5" }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(
      screen.queryByRole("button", { name: /save and update sets/i })
    ).toBeNull();
  });
});

/* TrainWk1 step 6 (the Train grill's Q33): lifting taken off the plan.
   One confirmation says what stays; the save sends a plan with no lift
   days, and nothing logged. Refused, with the reason, when lifting is the
   plan's one sport or a training block runs. */
describe("ProgrammeSettings — Stop lifting", () => {
  /** Someone who lifts three days and runs on a plan with no race date. */
  function hybrid(): { profile: UserProfile; programState: ProgramState } {
    const plan = buildPlan({
      primaryGoal: "hypertrophy",
      nutritionPhase: "recomp",
      experience: "intermediate",
      liftDays: 3,
      preferredSplit: "full_body",
      runMode: "freeform",
      rollingGoal: "keep_fit",
      weeklyRunDays: 3,
      equipment: "full_gym",
      injuries: [],
      currentDate: localDateString(new Date()),
      preserveHistory: false,
    });
    vi.mocked(buildPlan).mockClear();
    return {
      profile: makeProfile({
        ...plan.profileUpdates,
        runFrequency: "regular",
      } as Partial<UserProfile>),
      programState: plan.programState,
    };
  }

  it("asks once, says what stays, and saves a plan with no lift days", async () => {
    const { profile, programState: plan } = hybrid();
    const { refreshProfile } = setup(profile, plan);
    fireEvent.click(
      screen.getByRole("button", { name: SPORT_CHANGE.stopLifting })
    );
    const dialog = screen.getByRole("alertdialog", {
      name: SPORT_CHANGE.stopLiftingAsked,
    });
    expect(
      within(dialog).getByText(
        "Your saved workouts and best lifts stay in Progress."
      )
    ).toBeInTheDocument();
    expect(configureSpy).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stop lifting" })
    );
    await vi.waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = configureSpy.mock.calls[0][0] as {
      profileUpdates: Record<string, unknown>;
      programState: ProgramState;
      weekSchedule: { type: string }[];
    };
    expect(payload.profileUpdates.weeklyWorkoutsTarget).toBe(0);
    expect(payload.profileUpdates).not.toHaveProperty("athleteType");
    expect(payload.programState.workouts).toEqual([]);
    // The runs and their plan stay.
    expect(payload.programState.runPlan).toMatchObject({ mode: "rolling" });
    expect(
      payload.weekSchedule.filter((d) => d.type === "lift" || d.type === "both")
    ).toHaveLength(0);
    await vi.waitFor(() => expect(refreshProfile).toHaveBeenCalled());
  });

  it("Cancel sends nothing", async () => {
    const { profile, programState: plan } = hybrid();
    setup(profile, plan);
    fireEvent.click(screen.getByRole("button", { name: "Stop lifting" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      })
    );
    // The dialog was open (Cancel was pressed inside it), so its going is
    // the close, not the first poll.
    await vi.waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    );
    expect(configureSpy).not.toHaveBeenCalled();
  });

  it("says why lifting stays when it is the plan's one sport, once Stop lifting is tried", () => {
    const { profile, programState: plan } = hybrid();
    setup(
      {
        ...profile,
        runFrequency: "none",
        runMode: "freeform",
        weeklyRunDaysTarget: 0,
        weekSchedule: profile.weekSchedule?.map((d) => ({
          ...d,
          type: d.type === "run" ? "rest" : d.type === "both" ? "lift" : d.type,
        })),
      },
      { ...plan, runPlan: undefined, runDays: [] }
    );
    const sentence =
      "Your plan is lifting only. To stop lifting, add running first.";
    // Not said before it is asked: the foot shows Stop lifting as anyone's.
    expect(screen.queryByText(sentence)).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: SPORT_CHANGE.stopLifting })
    );
    // Tried: the sentence, said where the screen reader hears it, and no
    // confirmation for a change that can't be made.
    expect(screen.getByText(sentence).closest("[role=status]")).not.toBeNull();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(configureSpy).not.toHaveBeenCalled();
  });

  it("says why lifting stays while a training block runs", () => {
    const { profile, programState: plan } = hybrid();
    setup(profile, {
      ...plan,
      trainingBlock: { id: "b", owned: true, focus: "strength" },
    } as ProgramState);
    expect(
      screen.getByText(
        "Your training block is still on. To stop lifting, end it on Train first."
      )
    ).toBeInTheDocument();
  });
});
