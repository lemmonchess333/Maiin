import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import {
  beforeAll,
  beforeEach,
  afterEach,
  describe,
  it,
  expect,
  vi,
} from "vitest";
import Onboarding from "../Onboarding";
import {
  saveOnboardingDraft,
  loadOnboardingDraft,
  HEALTH_CONSENT_STEP,
  ONBOARDING_MAX_STEP,
  type OnboardingDraft,
} from "@/lib/onboardingDraft";
import {
  DELETE_ACCOUNT_ANCHOR,
  HEALTH_CONSENT_COPY,
  HEALTH_CONSENT_DECLINED_COPY,
  HEALTH_DATA_CONSENT_VERSION,
} from "@/lib/healthConsent";
import * as planning from "@/lib/onboardingPlan";
import { USUAL_DAYS_COPY } from "@/lib/usualDaysCopy";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { OBJECTIONABLE_NAME_MESSAGE } from "@/lib/profanityFilter";
import { track } from "@/lib/lifecycleAnalytics";
import { loadWordFilter } from "@/lib/wordFilter";
import { EXERCISE_WARNING } from "@/lib/exerciseWarning";
import { BIRTH_YEAR_MESSAGES } from "@/lib/age";
import { SETUP, SETUP_OPTIONS, STARTER } from "@/test/journeyScreens";
import { setDeviceLanguage } from "@/test/deviceLanguage";
import { restoreRealTimers } from "@/test/fakeTimers";
import { groupText } from "@/test/localeGrouping";
import { mondayOf } from "@/test/runReturns";
import {
  NO_EQUIPMENT_EXERCISE_IDS,
  NO_EQUIPMENT_PULL_NOTE,
} from "@/features/program/noEquipment";
import type { WorkoutDay } from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
const { complete, refresh, signOut, wordFilterLoad } = vi.hoisted(() => ({
  complete: vi.fn(),
  refresh: vi.fn().mockResolvedValue(undefined),
  signOut: vi.fn().mockResolvedValue(undefined),
  // Held, the page is in the moment before the word filter has loaded.
  wordFilterLoad: { held: false },
}));
import { noteAnalyticsNoticeShown } from "@/lib/analyticsProvider";
import {
  USAGE_ANALYTICS_NOTICE,
  USAGE_ANALYTICS_OFF_NOTICE,
  USAGE_ANALYTICS_TURN_OFF,
  usageAnalyticsOnThisDevice,
} from "@/lib/usageAnalytics";
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "setup-test", email: "test@example.com" },
    refreshProfile: refresh,
    signOut,
  }),
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  auth: { currentUser: { uid: "setup-test" } },
}));
vi.mock("firebase/firestore");
vi.mock("firebase/functions", () => ({ httpsCallable: () => complete }));
vi.mock("@/lib/firestoreWrite", () => ({
  setDocGuarded: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/analyticsProvider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analyticsProvider")>()),
  noteAnalyticsNoticeShown: vi.fn(),
}));
vi.mock("@/hooks/useWordFilter", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useWordFilter")>();
  return {
    useWordFilter: (active?: boolean) => {
      const filter = actual.useWordFilter(active);
      return wordFilterLoad.held ? null : filter;
    },
  };
});
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
/* A race date about seven months ahead, from the clock: a literal here
   went into the past as the calendar moved, and every step that needs a
   race in the future stopped letting Continue through. */
const RACE_DATE = localDateString(addLocalDays(new Date(), 200));

const draft: OnboardingDraft = {
  step: 7,
  primaryGoal: "strength",
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "regular",
  runMode: "freeform",
  weeklyRunDays: 3,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  birthYearText: "1995",
  heightCm: 175,
  weightKg: 81.5,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "beginner",
  goalConfirmed: true,
  runConfirmed: true,
  displayName: "Test athlete",
  // Agreed on its step (Priv1 call 1).
  healthConsentVersion: HEALTH_DATA_CONSENT_VERSION,
};
function LocationProbe() {
  const location = useLocation();
  return (
    <output aria-label="Current route">
      {location.pathname}
      {location.search}
      {location.hash}
    </output>
  );
}
const open = () =>
  render(
    <MemoryRouter initialEntries={["/onboarding"]}>
      <Onboarding />
      <LocationProbe />
    </MemoryRouter>
  );
/* The word filter as a session that has reached the review holds it:
   setup starts loading it on the first step, and the review's button
   waits for it. Loaded once here, so no test depends on an earlier one
   having loaded it (unit-shuffle seed 5 ran "preserves the goal through
   kg, lb, stone, and kg" first, and its Start my plan never committed). */
beforeAll(async () => {
  await loadWordFilter();
});
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  wordFilterLoad.held = false;
  // Setup starts distances on the phone's own unit, and jsdom's is a US one.
  setDeviceLanguage("en-GB");
  // jsdom draws no layout: Start my plan scrolls to a name it still needs.
  Element.prototype.scrollIntoView = vi.fn();
  complete.mockResolvedValue({ data: { success: true } });
});
// A spy left on `buildOnboardingPlan` would be the real builder the next
// test's own spy calls through, so that spy would call itself.
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  vi.restoreAllMocks();
});
describe("onboarding chapters and commit", () => {
  it("requires goal, running intent and limitations, preserving explicit choices on reload", () => {
    open();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Run + strength" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Build muscle" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      screen.getByRole("region", { name: "Draft week" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // A runner starts on the ongoing plan, which has its own screen.
    expect(
      screen.getByRole("heading", { level: 1, name: "Your running plan" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // Equipment and experience are answers, not settings that arrive set:
    // neither alone releases the step.
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Full gym/ }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Some experience/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // The agreement to store health details comes before the limitations.
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    cleanup();
    open();
    expect(screen.getByRole("button", { name: "None" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(complete).not.toHaveBeenCalled();
  });
  /* Launch list, agent check 9: nobody under 18 gets through setup. The
     numbers screen is on every sport's path (onboardingFlow), and the
     review's Start my plan holds the same line, so an answer kept from an
     earlier visit cannot carry an under-18 year past it. */
  it.each(["lifting", "running", "both"] as const)(
    "refuses a year of birth under 18 on the numbers screen and at Start my plan (%s)",
    async (trainingActivity) => {
      const tooYoung = String(new Date().getFullYear() - 17);
      saveOnboardingDraft("setup-test", {
        ...draft,
        trainingActivity,
        activityConfirmed: true,
        step: 5,
      });
      open();
      expect(
        screen.getByRole("heading", { name: "Start with your numbers" })
      ).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Weight (kg)"), {
        target: { value: "81.5" },
      });
      fireEvent.change(screen.getByLabelText("Height (cm)"), {
        target: { value: "175" },
      });
      fireEvent.change(screen.getByLabelText(SETUP.birthYear), {
        target: { value: tooYoung },
      });
      expect(
        screen.getByText(BIRTH_YEAR_MESSAGES["too-young"])
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
      // The same answers with an adult's year go on: the year is what held it.
      fireEvent.change(screen.getByLabelText(SETUP.birthYear), {
        target: { value: "1995" },
      });
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
      cleanup();
      saveOnboardingDraft("setup-test", {
        ...draft,
        trainingActivity,
        activityConfirmed: true,
        step: 7,
        birthYearText: tooYoung,
      });
      open();
      fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
      expect(complete).not.toHaveBeenCalled();
    }
  );
  it("edits from review and commits the exact rendered plan once, including maintenance nutrition", async () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    expect(
      screen.queryByText("Next, choose how to sign in.")
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit lift sessions" }));
    fireEvent.click(screen.getByRole("radio", { name: "5" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    expect(screen.getByText("5 per week")).toBeInTheDocument();
    const preview = builder.mock.results.at(-1)!.value;
    let resolve!: (result: unknown) => void;
    complete.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    const commit = screen.getByRole("button", { name: "Start my plan" });
    fireEvent.click(commit);
    fireEvent.click(commit);
    // The account is read from the server first (A6: never over a plan).
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    fireEvent.click(commit);
    expect(complete).toHaveBeenCalledTimes(1);
    const payload = complete.mock.calls[0][0];
    // The server stamps the journey itself (App1); the app sends none.
    expect(payload).not.toHaveProperty("activationJourneyVersion");
    expect(payload.onboardingPlatform).toBe("web");
    expect(payload.profileData).not.toHaveProperty("activationJourneyVersion");
    expect(payload.programState).toBe(preview.programState);
    expect(payload.weekSchedule).toBe(preview.weekSchedule);
    expect(payload.profileData.weeklyRunDaysTarget).toBe(0);
    // No recent race was given, so no benchmark is written.
    expect(payload.profileData).not.toHaveProperty("runFitness");
    expect(payload.profileData.goalWeightKg).toBe(81.5);
    expect(payload.profileData.weeklyRateKg).toBe(0);
    // The plan's `program` is merged in, not assigned over the map: the
    // phase set beside the nutrition phase survives.
    expect(payload.profileData.program).toEqual({
      goal: preview.profileUpdates.program.goal,
      currentPhase: "base",
    });
    // Retired profile fields (App1 Q24) are not sent: the email is Auth's,
    // the streak is the streaks document's, and the day's carbs and fat
    // are worked out from the calorie target.
    for (const retired of [
      "email",
      "currentStreak",
      "longestStreak",
      "lastLogDate",
      "tdeeBase",
      "aiCalorieAdjustment",
      "targetCarbs",
      "targetFat",
    ])
      expect(payload.profileData).not.toHaveProperty(retired);
    resolve({ data: { success: true } });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    // The public profile seed leaves the photo alone: sign-up wrote the
    // Google or Apple photo there, and a null erased it. It leaves the name
    // to the server too, which has read it.
    await waitFor(() => expect(setDocGuarded).toHaveBeenCalledTimes(1));
    const [, seed, options] = vi.mocked(setDocGuarded).mock.calls[0];
    expect(seed).toMatchObject({ uid: "setup-test" });
    expect(seed).not.toHaveProperty("displayName");
    expect(seed).not.toHaveProperty("photoURL");
    expect(options).toEqual({ merge: true });
    expect(loadOnboardingDraft("setup-test", 7)).toBeNull();
    await waitFor(() =>
      expect(screen.getByLabelText("Current route")).toHaveTextContent(
        /^\/trial-offer$/
      )
    );
    builder.mockRestore();
  });
  it("shows a recoverable error and retains the intended answers after a failed commit", async () => {
    saveOnboardingDraft("setup-test", draft);
    complete.mockRejectedValue({ code: "functions/permission-denied" });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t save your plan"
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(loadOnboardingDraft("setup-test", 7)?.weightKg).toBe(81.5);
    expect(refresh).not.toHaveBeenCalled();
  });
  it("does not blame the connection when the server refuses an answer", async () => {
    saveOnboardingDraft("setup-test", draft);
    complete.mockRejectedValue({ code: "functions/invalid-argument" });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("one of your answers wasn’t accepted");
    expect(alert).not.toHaveTextContent("connection");
  });
  it("holds the plan while the display name is one the word filter flags", () => {
    // The name is public, so it meets the filter posts and comments do.
    saveOnboardingDraft("setup-test", { ...draft, displayName: "shit head" });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    expect(complete).not.toHaveBeenCalled();
    // Start goes back to where the name is asked, and says why there.
    expect(screen.getByText(OBJECTIONABLE_NAME_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText(SETUP.name)).toHaveFocus();
  });
  it("shows the server's own sentence when it refuses the display name", async () => {
    saveOnboardingDraft("setup-test", draft);
    complete.mockRejectedValue({
      code: "functions/failed-precondition",
      message: OBJECTIONABLE_NAME_MESSAGE,
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(OBJECTIONABLE_NAME_MESSAGE);
    expect(alert).not.toHaveTextContent("connection");
  });
  it("does not allow a typed past race date to be committed", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      runMode: "race_prep",
      raceTargetDate: "2020-01-01",
    });
    open();
    expect(
      screen.getByRole("button", { name: "Start my plan" })
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByLabelText(/Race target date/)).toHaveAttribute(
      "aria-invalid",
      "true"
    );
  });
});

describe("the review in the person's own units", () => {
  it("shows a height entered in feet and inches in feet and inches", () => {
    saveOnboardingDraft("setup-test", { ...draft, heightUnit: "ft" });
    open();
    expect(
      screen.getByText("81.5 kg · 5 ft 9 in · born 1995")
    ).toBeInTheDocument();
    expect(screen.queryByText(/175 cm/)).toBeNull();
  });
});

describe("session length (Lift4 (5))", () => {
  it("asks how long a session is on the days step and builds the plan to fit", () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit lift sessions" }));
    const lengths = screen.getByRole("radiogroup", {
      name: "Minutes per lift session",
    });
    expect(
      within(lengths).getByRole("radio", { name: "60 min" })
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(lengths).getByRole("radio", { name: "30 min" }));
    const built = builder.mock.calls.at(-1)!;
    expect(built[0].sessionMinutes).toBe(30);
    expect(builder.mock.results.at(-1)!.value.programState.sessionMinutes).toBe(
      30
    );
  });
});

describe("what do you have? (Lift4 (11))", () => {
  it("offers a barbell and a rack beside a home gym, and small plates to anyone", () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit setup" }));
    // A full gym has barbells: only the plates are asked.
    expect(screen.getByText("What do you have?")).toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "A barbell and a rack" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Small plates" }));
    // They step a belt too (Pgm8 L6), and the line under the switch says so.
    expect(
      screen.getByText(
        "Barbell lifts and weight on a belt go up 1.25 kg at a time instead of 2.5 kg."
      )
    ).toBeInTheDocument();
    expect(builder.mock.calls.at(-1)![0].smallPlates).toBe(true);
    expect(
      builder.mock.results.at(-1)!.value.programState.settings.smallPlates
    ).toBe(true);
    fireEvent.click(screen.getByText("Home gym"));
    fireEvent.click(
      screen.getByRole("switch", { name: "A barbell and a rack" })
    );
    expect(builder.mock.calls.at(-1)![0].barbellAtHome).toBe(true);
  });
});

describe("the legs while the runs build (Eng1 call 4, replacing Lift4 (10)'s default)", () => {
  const legTrim = () =>
    screen.queryByRole("switch", {
      name: "Lighten leg sessions while your runs build",
    });
  const withRace = (over: Partial<OnboardingDraft> = {}) =>
    saveOnboardingDraft("setup-test", {
      ...draft,
      runMode: "race_prep",
      raceTargetDate: RACE_DATE,
      ...over,
    });

  it("starts at yes for everyone with a race, and turning it off is kept", () => {
    withRace();
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(legTrim()).toHaveAttribute("aria-checked", "true");
    expect(builder.mock.results.at(-1)!.value.profileUpdates.raceLegTrim).toBe(
      true
    );
    fireEvent.click(legTrim()!);
    expect(legTrim()).toHaveAttribute("aria-checked", "false");
    expect(builder.mock.calls.at(-1)![0].raceLegTrim).toBe(false);
    expect(builder.mock.results.at(-1)!.value.profileUpdates.raceLegTrim).toBe(
      false
    );
  });

  it("starts at yes for Support my running too", () => {
    withRace({ primaryGoal: "running" });
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(legTrim()).toHaveAttribute("aria-checked", "true");
    expect(builder.mock.results.at(-1)!.value.profileUpdates.raceLegTrim).toBe(
      true
    );
  });

  it("is not asked without a race", () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    expect(legTrim()).toBeNull();
    expect(
      builder.mock.results.at(-1)!.value.profileUpdates.raceLegTrim
    ).toBeUndefined();
  });
});

/* Eng1 call 2: setup asks the days that usually suit them on one screen,
   the week's last ("Lay it out for me" the default). */
describe("the days that suit them", () => {
  const usual = () =>
    screen.getByRole("radiogroup", { name: USUAL_DAYS_COPY.title });
  const active = (schedule: { day: number; type: string }[]) =>
    schedule.filter((d) => d.type !== "rest").map((d) => d.day);

  it("starts at 'Lay it out for me', and picked days lay the week once they hold it", () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    expect(
      within(usual()).getByRole("radio", { name: USUAL_DAYS_COPY.layItOut })
    ).toHaveAttribute("aria-checked", "true");
    const laidOut = builder.mock.results.at(-1)!.value.weekSchedule;
    fireEvent.click(
      within(usual()).getByRole("radio", { name: USUAL_DAYS_COPY.pick })
    );
    fireEvent.click(screen.getByRole("button", { name: "Mon" }));
    fireEvent.click(screen.getByRole("button", { name: "Wed" }));
    // Three lifts and three runs need three days: until then the week
    // stays as laid out, and the step waits.
    expect(screen.getByText(USUAL_DAYS_COPY.fewest(3))).toBeInTheDocument();
    expect(builder.mock.results.at(-1)!.value.weekSchedule).toEqual(laidOut);
    expect(
      screen.getByRole("button", { name: "Back to review" })
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Fri" }));
    expect(builder.mock.calls.at(-1)![0].trainingDays).toEqual([1, 3, 5]);
    expect(active(builder.mock.results.at(-1)!.value.weekSchedule)).toEqual([
      1, 3, 5,
    ]);
    expect(
      screen.getByRole("button", { name: "Back to review" })
    ).not.toBeDisabled();
  });

  /* C3: a first plan never puts runs on two days in a row, so five days
     picked held three, and a weekend one, with nothing said. */
  it("says how many runs a new runner's days hold, with rest between", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      trainingActivity: "running",
      runFrequency: "new",
      weeklyRunDays: 2,
      runMode: "race_prep",
      raceDistance: "5k",
      raceTargetDate: localDateString(addLocalDays(new Date(), 90)),
      raceEntry: "own",
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    // The race has a screen of its own, and the days are asked on it.
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.queryByText(/back to back/)).toBeNull();
    fireEvent.click(
      within(usual()).getByRole("radio", { name: USUAL_DAYS_COPY.pick })
    );
    for (const day of ["Sat", "Sun"])
      fireEvent.click(screen.getByRole("button", { name: day }));
    expect(
      screen.getByText(
        "Saturday and Sunday are back to back, so that’s one run a week for now. Pick a weekday too."
      )
    ).toBeInTheDocument();
    fireEvent.click(
      within(usual()).getByRole("radio", { name: USUAL_DAYS_COPY.layItOut })
    );
    fireEvent.click(
      within(
        screen.getByRole("radiogroup", { name: "Runs per week" })
      ).getByRole("radio", { name: "5" })
    );
    expect(
      screen.getByText("Your first plan has 3 runs a week, with rest between.")
    ).toBeInTheDocument();
    // The draft week under it shows those runs, not the five days.
    expect(
      screen.getAllByRole("button", { name: /^\w{3}: run$/ })
    ).toHaveLength(3);
  });

  it("asks a lifter on the lift sessions screen", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      trainingActivity: "lifting",
      runFrequency: "none",
      weeklyRunDays: 0,
    });
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit lift sessions" }));
    fireEvent.click(
      within(usual()).getByRole("radio", { name: USUAL_DAYS_COPY.pick })
    );
    for (const day of ["Tue", "Thu", "Sat"])
      fireEvent.click(screen.getByRole("button", { name: day }));
    expect(active(builder.mock.results.at(-1)!.value.weekSchedule)).toEqual([
      2, 4, 6,
    ]);
  });
});

describe("activity-relevant setup", () => {
  it("creates a genuine free-running-only plan, skips lift setup and goes on to Home after the offer", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    expect(
      screen.getByRole("radio", { name: "Running first" })
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // DS12 call 2: Running first asks no lifting goal and no lifting week.
    expect(
      screen.queryByRole("radiogroup", { name: SETUP.goals })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: "Lift sessions per week" })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
    // Free running is a choice, no longer where a runner starts.
    fireEvent.click(screen.getByRole("radio", { name: "Just log runs" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // A runner is asked for the agreement before About you's numbers.
    expect(
      screen.getByRole("heading", { name: SETUP.healthDetails })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    expect(
      screen.getByRole("heading", { name: "Start with your numbers" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Equipment access" })
    ).not.toBeInTheDocument();
    // Height, weight and the year of birth all feed the calorie estimate,
    // so none of them may be taken from the control's starting position.
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Weight (kg)"), {
      target: { value: "81.5" },
    });
    fireEvent.change(screen.getByLabelText("Height (cm)"), {
      target: { value: "175" },
    });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(SETUP.birthYear), {
      target: { value: "1995" },
    });
    // The name is this step's too, and is never taken from the address.
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByText("Set your name to continue.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(SETUP.name), {
      target: { value: "Test runner" },
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      screen.getByRole("region", { name: "First run preview" })
    ).toHaveTextContent("Just log runs");
    expect(
      screen.queryByRole("region", { name: "First lift preview" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Next, choose how to sign in.")
    ).not.toBeInTheDocument();
    const openWeek = screen.getByRole("region", { name: "Your week" });
    expect(openWeek).toHaveTextContent("Just log runs");
    expect(openWeek).not.toHaveTextContent("0 lifts");
    expect(
      within(openWeek).getAllByRole("button", { name: /: open day$/ })
    ).toHaveLength(7);
    expect(
      within(openWeek).queryByRole("button", { name: /: rest$/ })
    ).not.toBeInTheDocument();
    fireEvent.click(
      within(openWeek).getByRole("button", { name: "Mon: open day" })
    );
    expect(openWeek).toHaveTextContent("Mon · Run when it suits you.");
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    const payload = complete.mock.calls[0][0];
    expect(payload.programState.workouts).toEqual([]);
    expect(payload.programState.runDays).toEqual([]);
    expect(
      payload.weekSchedule.every((day: { type: string }) => day.type === "rest")
    ).toBe(true);
    expect(payload.profileData).toMatchObject({
      weeklyWorkoutsTarget: 0,
      daysPerWeek: 0,
      runMode: "freeform",
      athleteType: "Runner",
    });
    await waitFor(() =>
      expect(screen.getByLabelText("Current route")).toHaveTextContent(
        /^\/trial-offer$/
      )
    );
  });
  it("restores the selected lift rhythm when changing activity from review, including reload", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      daysPerWeek: 5,
      trainingActivity: "both",
    });
    open();
    // DS12 call 2: the sport is its own first step, edited from its row.
    fireEvent.click(screen.getByRole("button", { name: "Edit training" }));
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    cleanup();
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Run + strength" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    expect(screen.getByText("5 per week")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit lift sessions" }));
    expect(screen.getByRole("radio", { name: "5" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
  });
  it("keeps a running-first hybrid review led by its run while preserving its lifts", async () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      primaryGoal: "running",
      trainingActivity: "both",
    });
    open();
    expect(
      screen.getByRole("region", { name: "First run preview" })
    ).toHaveTextContent("Just log runs");
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][0].programState.workouts).toHaveLength(3);
    await waitFor(() =>
      expect(screen.getByLabelText("Current route")).toHaveTextContent(
        /^\/trial-offer$/
      )
    );
  });
});

describe("inspect the generated week", () => {
  it("shows the actual exercises after an equipment change in the existing day preview", () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit setup" }));
    const original =
      builder.mock.results.at(-1)!.value.programState.workouts[0];
    fireEvent.click(screen.getByRole("button", { name: /^No equipment/ }));
    const updated = builder.mock.results.at(-1)!.value.programState.workouts[0];
    expect(
      updated.exercises.map((exercise: { name: string }) => exercise.name)
    ).not.toEqual(
      original.exercises.map((exercise: { name: string }) => exercise.name)
    );
    // The week rail is optional on this step now, so the journey starts by
    // opening it. Without this click the assertions below still pass —
    // jsdom keeps a closed <details>'s content in the DOM — which would
    // leave this test green over a preview no user can see.
    fireEvent.click(screen.getByText("See the exercises this builds"));
    fireEvent.click(screen.getByRole("button", { name: /Mon: lift/ }));
    const preview = screen.getByRole("region", { name: "Draft week" });
    // Monday's day is the 3-day week's first, named as Train names it.
    expect(updated.dayName).toMatch(/^Full Body — /);
    expect(
      within(preview).getByRole("heading", { name: "Full Body A" })
    ).toBeInTheDocument();
    for (const exercise of updated.exercises)
      expect(within(preview).getByText(exercise.name)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    // The review's week opens on the first lift, so no card repeats it.
    expect(screen.getByRole("region", { name: "Your week" })).toHaveTextContent(
      updated.exercises[0].name
    );
    expect(
      screen.queryByRole("region", { name: "First lift preview" })
    ).not.toBeInTheDocument();
    builder.mockRestore();
  });

  it("asks a home gym and Minimal about a pull-up bar, on for one and off for the other", () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit setup" }));
    expect(screen.queryByRole("switch", { name: "A pull-up bar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Home gym/ }));
    expect(
      screen.getByRole("switch", { name: "A pull-up bar" })
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: /^Minimal/ }));
    const bar = screen.getByRole("switch", { name: "A pull-up bar" });
    expect(bar).toHaveAttribute("aria-checked", "false");
    expect(builder.mock.calls.at(-1)![0]).toMatchObject({
      equipment: "minimal",
      pullUpBar: false,
    });
    fireEvent.click(bar);
    expect(builder.mock.calls.at(-1)![0]).toMatchObject({ pullUpBar: true });
    builder.mockRestore();
  });

  it("builds no equipment from what the floor allows, and asks only about a bar", () => {
    // Answers kept from a home gym don't follow the person to no equipment.
    saveOnboardingDraft("setup-test", {
      ...draft,
      equipment: "home_gym",
      barbellAtHome: true,
      smallPlates: true,
    });
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit setup" }));
    fireEvent.click(screen.getByRole("button", { name: /^No equipment/ }));
    // A doorway bar is the one thing to have: no barbell, no plates.
    expect(screen.getByText("What do you have?")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "A pull-up bar" })
    ).toHaveAttribute("aria-checked", "false");
    expect(
      screen.queryByRole("switch", { name: "A barbell and a rack" })
    ).toBeNull();
    expect(screen.queryByRole("switch", { name: "Small plates" })).toBeNull();
    // What it can't train, said under the bar switch.
    expect(screen.getByText(NO_EQUIPMENT_PULL_NOTE)).toBeInTheDocument();
    const week = builder.mock.results.at(-1)!.value.programState
      .workouts as WorkoutDay[];
    const ids = week.flatMap((day) => day.exercises.map((e) => e.exerciseId));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => !NO_EQUIPMENT_EXERCISE_IDS.has(id))).toEqual([]);
    expect(builder.mock.calls.at(-1)![0]).toMatchObject({
      equipment: "no_equipment",
      barbellAtHome: false,
      pullUpBar: false,
      smallPlates: false,
    });
    builder.mockRestore();
  });

  it("asks how many pull-ups with a bar at home, at any level, and plans an easier pull under five (H5)", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      experience: "beginner",
      daysPerWeek: 4,
      equipment: "home_gym",
      pullUpBar: true,
    });
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit setup" }));
    const question = () =>
      screen.queryByRole("radiogroup", {
        name: "How many pull-ups can you do?",
      });
    // A beginner's bar holds pull-ups too, once they say they can do them.
    expect(question()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Some experience/ }));
    const ids = () =>
      (
        builder.mock.results.at(-1)!.value.programState.workouts as WorkoutDay[]
      ).flatMap((day) => day.exercises.map((e) => e.exerciseId));
    expect(ids()).toContain("pull-ups");
    // Nothing is chosen for them.
    expect(
      within(question()!)
        .getAllByRole("radio")
        .some((radio) => radio.getAttribute("aria-checked") === "true")
    ).toBe(false);
    fireEvent.click(within(question()!).getByRole("radio", { name: "1 to 4" }));
    expect(builder.mock.calls.at(-1)![0]).toMatchObject({ pullUps: 1 });
    expect(ids()).not.toContain("pull-ups");
    expect(ids()).toContain("pull-up-negative");
    // A bar turned off takes the question and its answer away.
    fireEvent.click(screen.getByRole("switch", { name: SETUP.pullUpBar }));
    expect(question()).toBeNull();
    expect(builder.mock.calls.at(-1)![0].pullUps).toBeUndefined();
    builder.mockRestore();
  });

  it("gives no equipment its pull with a doorway bar, and drops the note", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      experience: "intermediate",
      daysPerWeek: 5,
      equipment: "no_equipment",
    });
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit setup" }));
    const bar = screen.getByRole("switch", { name: SETUP.pullUpBar });
    expect(bar).toHaveAttribute("aria-checked", "false");
    fireEvent.click(bar);
    expect(screen.queryByText(NO_EQUIPMENT_PULL_NOTE)).toBeNull();
    expect(builder.mock.calls.at(-1)![0]).toMatchObject({
      equipment: "no_equipment",
      pullUpBar: true,
    });
    const plan = builder.mock.results.at(-1)!.value.programState as {
      splitType: string;
      workouts: WorkoutDay[];
    };
    // Five days build no Pull day with no equipment, bar or no bar (the
    // owner's answer to the print); the bar's pull-ups go on other days.
    expect(plan.splitType).toBe("upper_lower_fb");
    expect(
      plan.workouts.some((day) =>
        day.exercises.some((e) => e.exerciseId === "pull-ups")
      )
    ).toBe(true);
    builder.mockRestore();
  });
});

/* Run21 (5): a run states its time, and a long run its distance, with
   minutes only at the runner's own confirmed pace. The first-run line said
   "80 min" for a 15 km long run, the template's 5:20 /km. */
describe("the first planned run's dose", () => {
  it.each([
    ["en-GB", "Long 15K", /15 km · /],
    ["en-US", "Long 9.3 mi", /9\.3 mi · /],
  ])(
    "states a long run's distance, not someone else's minutes (%s)",
    (language, name, distance) => {
      setDeviceLanguage(language);
      saveOnboardingDraft("setup-test", {
        ...draft,
        primaryGoal: "running",
        trainingActivity: "running",
      });
      const build = planning.buildOnboardingPlan;
      const builder = vi
        .spyOn(planning, "buildOnboardingPlan")
        .mockImplementation((...args) => {
          const plan = build(...args);
          const today = localDateString();
          return {
            ...plan,
            programState: {
              ...plan.programState,
              runDays: [
                {
                  id: "runday_first",
                  dayIndex: parseLocalDate(today).getDay(),
                  date: today,
                  weekKey: localWeekKey(parseLocalDate(today)),
                  templateId: "long_15k",
                  type: "long",
                  completed: false,
                  status: "planned",
                },
              ],
            },
          };
        });
      open();
      const preview = screen.getByRole("region", { name: "First run preview" });
      expect(preview).toHaveTextContent(name);
      expect(preview).toHaveTextContent(distance);
      expect(preview).not.toHaveTextContent(/\d+ min/);
      builder.mockRestore();
    }
  );
});

/* Everything the profile learns about a person has to come FROM them.
   Equipment, lifting experience, height, weight and the age range all
   arrived on a value with nothing gating the step, so tapping Continue
   through setup wrote a stranger's body and training history: a full-gym
   intermediate of 175 cm and 75 kg, aged 25-34. That is not a cosmetic
   default — equipment picks the exercises, experience sets the starting
   loads, and the other three are the whole calorie estimate. */
describe("answers the user has not given", () => {
  const reachSetup = () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Strength first" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Build muscle" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  };

  it("shows no equipment or experience as chosen on arrival", () => {
    reachSetup();
    expect(
      screen.getByRole("heading", { name: "Equipment access" })
    ).toBeInTheDocument();
    for (const name of [
      /Full gym/,
      /Home gym/,
      /Minimal/,
      /No equipment/,
      /New to lifting/,
      /Some experience/,
      /Experienced/,
    ]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-pressed",
        "false"
      );
    }
  });

  it("does not offer a starting suggestion to tap past", () => {
    // The copy apologised for the default rather than removing it, and it
    // is the sentence that would come back first if the gate were lost.
    reachSetup();
    expect(screen.queryByText(/Starting suggestion/i)).not.toBeInTheDocument();
  });

  it("says everything the sex answer sets (C3)", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 5 });
    open();
    expect(screen.getByRole("heading", { name: "Sex" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Sex" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Sets your calories, nutrition goals and first weights. Your runs are the same either way."
      )
    ).toBeInTheDocument();
  });

  it("leaves height and weight empty rather than pre-filled", () => {
    // A draft parked ON this step carries figures nobody confirmed, so the
    // boxes stay empty even though the numbers are in the draft.
    saveOnboardingDraft("setup-test", { ...draft, step: 5 });
    open();
    expect(
      screen.getByRole("heading", { name: "Start with your numbers" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Weight (kg)")).toHaveValue("");
    expect(screen.getByLabelText("Height (cm)")).toHaveValue("");
  });

  it("carries a resumed draft through without re-asking", () => {
    // A draft written before these gates existed has no flags on it. Read
    // as unanswered, it would send someone who has already finished setup
    // back through it — so "got past that step" counts as answered.
    saveOnboardingDraft("setup-test", { ...draft, step: 7 });
    open();
    expect(screen.getByRole("button", { name: "Start my plan" })).toBeEnabled();
  });
});

/* The unit distances and paces are read in: started from the phone's
   region, changed on the running step, and saved with the plan. */
describe("kilometres or miles", () => {
  const unit = (name: "km" | "mi") =>
    within(screen.getByRole("radiogroup", { name: "Distance unit" })).getByRole(
      "radio",
      { name }
    );
  const toRunning = () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
  };
  const toRace = () => {
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  };

  it.each([
    ["en-US", "mi"],
    ["en-GB", "km"],
    ["de-DE", "km"],
  ] as const)("a phone set to %s starts on %s", async (language, started) => {
    setDeviceLanguage(language);
    toRunning();
    expect(unit(started)).toBeChecked();
    cleanup();
    // Everyone is saved the unit they were shown, a lifter not asked too.
    localStorage.clear();
    saveOnboardingDraft("setup-test", draft);
    open();
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][0].profileData.preferredDistanceUnit).toBe(
      started
    );
  });

  it("asks once there is running to measure, and keeps the choice", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      screen.queryByRole("radiogroup", { name: "Distance unit" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
    fireEvent.click(unit("mi"));
    await waitFor(() =>
      expect(
        loadOnboardingDraft("setup-test", ONBOARDING_MAX_STEP)?.distanceUnit
      ).toBe("mi")
    );
    cleanup();
    open();
    expect(unit("mi")).toBeChecked();
    toRace();
    expect(screen.getByLabelText("Longest run, miles")).toBeInTheDocument();
  });

  it("reads what was already typed as the same distance in the other unit", () => {
    toRunning();
    toRace();
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    fireEvent.change(screen.getByLabelText("Minutes a week"), {
      target: { value: "200" },
    });
    fireEvent.change(screen.getByLabelText("Longest run, minutes"), {
      target: { value: "90" },
    });
    fireEvent.change(screen.getByLabelText("Longest run, km"), {
      target: { value: "16.1" },
    });
    fireEvent.change(screen.getByLabelText("Total climb (optional)"), {
      target: { value: "300" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(unit("mi"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByLabelText("Longest run, miles")).toHaveValue("10");
    expect(screen.getByLabelText("Total climb (optional)")).toHaveValue("984");
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  /** A kilometre in what a person reads: "15 km", "5:20 /km", "Long 15K".
   *  Not the unit's own choice, nor a race's name ("50K"). */
  const KILOMETRES = /[\d/] ?km|kilomet|Long \d+K/;
  const page = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

  it("keeps to miles while a US phone picks its running", () => {
    setDeviceLanguage("en-US");
    toRunning();
    fireEvent.click(screen.getByRole("radio", { name: "Ongoing plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // What each goal's weeks reach, on its card.
    expect(page()).toContain("Easy weeks up to a long run of 6.2 mi, with");
    expect(page()).toContain("Up to a long run of 5.0 mi, with");
    expect(page()).toContain("Up to a long run of 7.5 mi, with");
    // The draft week, its long run named and measured the same way.
    fireEvent.click(screen.getByRole("button", { name: /^Build to 10K/ }));
    fireEvent.change(screen.getByLabelText("Longest run, miles"), {
      target: { value: "6.5" },
    });
    const drafted: string[] = [];
    for (const day of screen.getAllByRole("button", { name: /^\w{3}: run$/ })) {
      if (day.getAttribute("aria-pressed") !== "true") fireEvent.click(day);
      drafted.push(page());
    }
    expect(drafted.join(" ")).toMatch(/Long \d+\.\d mi/);
    for (const week of drafted) expect(week).not.toMatch(KILOMETRES);
  });

  it.each([
    ["Race distance", "Full", /long run gets to (about )?\d+(\.\d)? mi/],
    ["Ultra distance", "50K", /31\.1 mi · /],
  ])(
    "previews a race plan in miles, near or far: %s, %s",
    (group, distance, miles) => {
      setDeviceLanguage("en-US");
      toRunning();
      toRace();
      fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
      for (const [label, value] of [
        ["Minutes a week", "200"],
        ["Longest run, minutes", "90"],
        ["Longest run, miles", "9"],
      ] as const)
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      fireEvent.click(
        within(screen.getByRole("radiogroup", { name: group })).getByRole(
          "radio",
          { name: distance }
        )
      );
      const said = [30, 100, 300].map((days) => {
        fireEvent.change(screen.getByLabelText(SETUP.raceDate), {
          target: { value: localDateString(addLocalDays(new Date(), days)) },
        });
        return page();
      });
      for (const text of said) expect(text).not.toMatch(KILOMETRES);
      expect(said.join(" ")).toMatch(miles);
      // An ultra asks its climb, in feet.
      if (group === "Ultra distance")
        expect(
          screen.getByLabelText("Total climb (optional)").parentElement
        ).toHaveTextContent(/^ft$/);
    }
  );

  it.each([
    [
      "a race plan",
      { runMode: "race_prep", raceTargetDate: RACE_DATE, raceEntry: "race" },
    ],
    ["an ongoing plan", { runMode: "freeform", rollingGoal: "build_10k" }],
  ] as const)(
    "draws the week in miles on every step that shows it: %s",
    (_, plan) => {
      setDeviceLanguage("en-US");
      // On the week's Monday: a race plan begun from Thursday on opens with
      // an easy week, which has no long run.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(
        parseLocalDate(mondayOf(localDateString(new Date()))).setHours(12)
      );
      // The lifting days, the kit and the review.
      for (const step of [1, 2, 7]) {
        localStorage.clear();
        saveOnboardingDraft("setup-test", {
          ...draft,
          ...plan,
          step,
          activityConfirmed: true,
          trainingActivity: "both",
          raceDistance: "marathon",
          runningWeekMinutes: "200",
          runningLongestMinutes: "90",
          runningLongestDistance: "9",
        });
        open();
        // The plan's Sunday run is its long one.
        const sunday = screen.getByRole("button", {
          name: /^Sun: .*run/,
          hidden: true,
        });
        if (sunday.getAttribute("aria-pressed") !== "true")
          fireEvent.click(sunday);
        expect(page()).toMatch(/Sun · RunLong \d+(\.\d)? mi/);
        expect(page()).not.toMatch(KILOMETRES);
        cleanup();
      }
    }
  );

  it("reveals a race plan in miles: its season, its week and its target", async () => {
    setDeviceLanguage("en-US");
    saveOnboardingDraft("setup-test", {
      ...draft,
      primaryGoal: "running",
      trainingActivity: "running",
      activityConfirmed: true,
      runMode: "race_prep",
      raceDistance: "marathon",
      raceTargetDate: RACE_DATE,
      raceEntry: "race",
      runningWeekMinutes: "200",
      runningLongestMinutes: "90",
      runningLongestDistance: "9",
    });
    open();
    // The season is worked out after the first paint.
    const weeks = await screen.findByRole("slider", {
      name: "Weeks of your plan",
    });
    await waitFor(() => expect(page()).toMatch(/Long run \d+(\.\d)? mi/));
    const count = Number(weeks.getAttribute("aria-valuemax"));
    for (let i = 0; i < count; i++) {
      expect(page()).not.toMatch(KILOMETRES);
      fireEvent.keyDown(weeks, { key: "ArrowRight" });
    }
    expect(page()).toMatch(/Set for 3 runs a week, about \d+ mi\b/);
  });
});

/* A Continue that waits says for what, one thing at a time and in the
   order the screen asks. */
describe("what a held step is waiting for", () => {
  const foot = () => within(screen.getByRole("contentinfo"));

  it("the first step: the sport, then the goal under it", () => {
    open();
    expect(
      foot().getByText("Choose how you train to continue.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Run + strength" }));
    expect(
      foot().getByText("Choose your lifting goal to continue.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Build muscle" }));
    expect(foot().queryByText(/to continue\.$/)).toBeNull();
    expect(foot().getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("the race's screen: one missing thing at a time", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const line = () => foot().getByText(/to continue\.$/).textContent;
    expect(line()).toBe("Say if it’s a race or on your own to continue.");
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    expect(line()).toBe("Add your minutes a week and longest run to continue.");
    fireEvent.change(screen.getByLabelText("Minutes a week"), {
      target: { value: "200" },
    });
    fireEvent.change(screen.getByLabelText("Longest run, minutes"), {
      target: { value: "60" },
    });
    expect(foot().queryByText(/to continue\.$/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Total climb (optional)"), {
      target: { value: "lots" },
    });
    expect(line()).toBe("Check the race’s climb to continue.");
  });
});

/* The words only a screen reader hears are placed out of the way, and are
   placed against the nearest box that is itself positioned. With none in
   the list, that was the page, which grew past the screen and could be
   swiped away under a fixed header. */
it("holds the labels only a screen reader hears inside the part that scrolls", () => {
  open();
  const hidden = document.querySelector(".setup-scroll .sr-only");
  expect(hidden).not.toBeNull();
  expect(document.querySelector(".setup-scroll")).toHaveClass("relative");
});

/* Run9a lands a persisted race_prep with no usable date on the freeform
   substrate rather than leaving a dangling raceGoal, and that stays. Eng1
   call 18 (owner, 28 November 2026): the substrate holds the race
   distance's plan with no race date until a date is set, and setup says
   so under the date, so a race picked with no date goes on. */
describe("a race with or without its date", () => {
  const reachRunningPlan = () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
  };

  it("holds the step while race prep is chosen and race or on your own isn't", () => {
    reachRunningPlan();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("goes on with no date, saying the plan it builds until there is one (Eng1 call 18)", () => {
    reachRunningPlan();
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    fireEvent.change(screen.getByLabelText("Minutes a week"), {
      target: { value: "90" },
    });
    fireEvent.change(screen.getByLabelText("Longest run, minutes"), {
      target: { value: "30" },
    });
    expect(
      screen.getByText(
        "No date yet? Until you set one, your plan is Build to 10K. Add the date in Run plan when you have it."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("releases it once a date, the race or on your own, and the running it starts from are given", () => {
    reachRunningPlan();
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.change(screen.getByLabelText("Race target date"), {
      target: { value: RACE_DATE },
    });
    // Run9 STATUS 2026-11-01: neither is chosen until the person answers.
    for (const name of ["A race I’ve entered", "On my own"])
      expect(screen.getByRole("radio", { name })).toHaveAttribute(
        "aria-checked",
        "false"
      );
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    // R5: someone who runs already says how much, and the plan starts there.
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Minutes a week"), {
      target: { value: "60" },
    });
    fireEvent.change(screen.getByLabelText("Longest run, minutes"), {
      target: { value: "90" },
    });
    // The longest run is part of the week.
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(
      screen.getByText(/The longest run is part of the week/)
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Longest run, minutes"), {
      target: { value: "30" },
    });
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  // C1: how far the longest run was, optional, sizes the first long run.
  it("takes the longest run's distance, or none, and says so when the two don't go together", () => {
    reachRunningPlan();
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.change(screen.getByLabelText("Race target date"), {
      target: { value: RACE_DATE },
    });
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    fireEvent.change(screen.getByLabelText("Minutes a week"), {
      target: { value: "200" },
    });
    fireEvent.change(screen.getByLabelText("Longest run, minutes"), {
      target: { value: "90" },
    });
    const next = () => screen.getByRole("button", { name: "Continue" });
    expect(next()).toBeEnabled();
    expect(
      screen.getByText(
        "Add the distance and your first long run won’t go past it."
      )
    ).toBeInTheDocument();
    const distance = screen.getByLabelText("Longest run, km");
    // 90 minutes for 108 km: a decimal point left out.
    fireEvent.change(distance, { target: { value: "108" } });
    expect(
      screen.getByText(
        "Check the time and distance, or leave the distance empty. That pace isn’t one we can use."
      )
    ).toBeInTheDocument();
    // The foot asks for the same thing: both boxes are filled, so "Complete
    // your longest run's time and distance" named nothing left to fill.
    const foot = /^Check your longest run’s time and distance to continue\.$/;
    expect(screen.getByText(foot)).toBeInTheDocument();
    expect(next()).toBeDisabled();
    fireEvent.change(distance, { target: { value: "10,8" } });
    expect(screen.queryByText(foot)).toBeNull();
    expect(next()).toBeEnabled();
    expect(screen.queryByText(/Add the distance/)).toBeNull();
  });

  it("doesn't ask someone new to running, whose plan starts with run-walk", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /New to running/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.change(screen.getByLabelText("Race target date"), {
      target: { value: RACE_DATE },
    });
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    expect(screen.queryByLabelText("Minutes a week")).toBeNull();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("saves the answer on the goal", async () => {
    // The review's button waits for the word filter (the name check);
    // loaded here so this test does not depend on one run before it.
    await loadWordFilter();
    const raceDay = localDateString(addLocalDays(new Date(), 70));
    saveOnboardingDraft("setup-test", {
      ...draft,
      runMode: "race_prep",
      raceDistance: "10k",
      raceTargetDate: raceDay,
      raceEntry: "own",
      runningWeekMinutes: "150",
      runningLongestMinutes: "60",
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete.mock.calls[0][0].profileData.raceGoal).toEqual({
      distance: "10k",
      targetDate: raceDay,
      entry: "own",
    });
  });

  it("saves a half with no date as Build to 10K, with no race goal (Eng1 call 18)", async () => {
    await loadWordFilter();
    saveOnboardingDraft("setup-test", {
      ...draft,
      runMode: "race_prep",
      raceDistance: "half",
      raceTargetDate: "",
      raceEntry: "own",
      runningWeekMinutes: "150",
      runningLongestMinutes: "60",
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const { profileData, programState } = complete.mock.calls[0][0];
    expect(profileData.runMode).toBe("freeform");
    expect(profileData).not.toHaveProperty("raceGoal");
    expect(programState.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "build_10k",
    });
    expect(programState.runDays.length).toBeGreaterThan(0);
  });

  // Run26 (2): an ultra with its climb, from a setup's draft to the goal
  // and the plan it builds.
  it("saves an ultra and its climb on the goal, and plans for them", async () => {
    await loadWordFilter();
    const raceDay = localDateString(addLocalDays(new Date(), 140));
    saveOnboardingDraft("setup-test", {
      ...draft,
      runMode: "race_prep",
      weeklyRunDays: 4,
      raceDistance: "50k",
      raceTargetDate: raceDay,
      raceEntry: "race",
      raceClimbM: 1500,
      runningWeekMinutes: "240",
      runningLongestMinutes: "120",
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const { profileData, programState } = complete.mock.calls[0][0];
    expect(profileData.raceGoal).toEqual({
      distance: "50k",
      targetDate: raceDay,
      entry: "race",
      climbM: 1500,
    });
    expect(programState.runPlan).toMatchObject({
      mode: "race_prep",
      raceGoal: { distance: "50k", climbM: 1500 },
    });
  });

  it("offers the ultras under the road races, and says 100 miles isn't one", () => {
    reachRunningPlan();
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("No 100-mile plan yet.")).toBeInTheDocument();
    fireEvent.click(
      within(
        screen.getByRole("radiogroup", { name: "Ultra distance" })
      ).getByRole("radio", { name: "100K" })
    );
    expect(
      screen.getByText(
        "An ultra plan works best on four runs a week, with both weekend days free for the long runs. Add a day, or choose a shorter race."
      )
    ).toBeInTheDocument();
    // The climb is checked before the step goes on.
    fireEvent.change(screen.getByLabelText("Race target date"), {
      target: { value: localDateString(addLocalDays(new Date(), 140)) },
    });
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    fireEvent.change(screen.getByLabelText("Total climb (optional)"), {
      target: { value: "lots" },
    });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("begins the 30-minute goal today, with no race goal (Run9)", async () => {
    await loadWordFilter();
    saveOnboardingDraft("setup-test", {
      ...draft,
      runFrequency: "new",
      runMode: "starter",
      weeklyRunDays: 3,
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const { profileData, programState } = complete.mock.calls[0][0];
    expect(profileData.runMode).toBe("starter");
    expect(profileData.starterGoal).toEqual({
      startedOn: localDateString(new Date()),
    });
    expect(profileData).not.toHaveProperty("raceGoal");
    expect(programState.runPlan).toMatchObject({ mode: "starter", stage: 1 });
  });

  it("holds a setup saved before the question at the review", async () => {
    await loadWordFilter();
    const raceDraft = {
      ...draft,
      runMode: "race_prep" as const,
      raceTargetDate: localDateString(addLocalDays(new Date(), 70)),
      runningWeekMinutes: "150",
      runningLongestMinutes: "60",
    };
    saveOnboardingDraft("setup-test", raceDraft);
    open();
    expect(
      screen.getByRole("button", { name: "Start my plan" })
    ).toBeDisabled();
    // The same setup with the answer goes on: the answer was all it lacked.
    cleanup();
    saveOnboardingDraft("setup-test", { ...raceDraft, raceEntry: "race" });
    open();
    expect(screen.getByRole("button", { name: "Start my plan" })).toBeEnabled();
  });

  it("releases it by going back to free running", () => {
    // The other half of the choice.
    reachRunningPlan();
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText(/^No date yet\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("radio", { name: "Just log runs" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("no longer calls the date optional", () => {
    reachRunningPlan();
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // Run26 (2): the race's climb is optional, and the one field that says
    // so (was: no field at all called optional).
    expect(
      screen.queryAllByLabelText(/optional/i).map((field) => field.id)
    ).toEqual(["setup-race-climb"]);
  });
});

/* The running step asks how running fits in and which plan; the race or the
   ongoing plan has a screen of its own, and what a plan can do without waits
   behind Fine-tune. */
describe("a running plan's own screen", () => {
  const toRuns = () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /Regular runner/ }));
  };
  const goOn = () =>
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const title = () => screen.getByRole("heading", { level: 1 }).textContent;

  it("opens after the runs for a race and for an ongoing plan, and for neither other plan", () => {
    toRuns();
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    expect(screen.queryByLabelText("Race target date")).toBeNull();
    goOn();
    expect(title()).toBe("Your race");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("radio", { name: "Ongoing plan" }));
    goOn();
    expect(title()).toBe("Your running plan");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("radio", { name: "Just log runs" }));
    goOn();
    expect(title()).toBe(HEALTH_CONSENT_COPY.title);
  });

  it("opens Fine-tune by itself while something in it holds Continue", () => {
    toRuns();
    // The ongoing plan a runner starts on keeps Fine-tune on its own screen.
    goOn();
    const fold = () =>
      screen.getByText("Fine-tune").closest("details") as HTMLDetailsElement;
    expect(fold().open).toBe(false);
    fireEvent.change(screen.getByRole("textbox", { name: "Minutes" }), {
      target: { value: "1" },
    });
    expect(fold().open).toBe(true);
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });
});

/* Runna's setup offers the races coming up, each with its place; ours
   offers the run-plan editor's list, and a race chosen there is saved with
   its Space, as the editor saves one. */
describe("a race chosen from the list", () => {
  const reachEnteredRace = async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /New to running/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("radio", { name: "A race I’ve entered" }));
    // The list is its own chunk; the first test to open it loads it.
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: "Choose an upcoming race" },
        { timeout: 10_000 }
      )
    );
    // Whatever the catalogue lists from today: no race is named here, so
    // the test does not expire with an edition.
    const clear = screen.queryByRole("button", { name: "Clear filters" });
    if (clear) fireEvent.click(clear);
    return within(
      screen.getByRole("listbox", { name: "Upcoming races" })
    ).getAllByRole("option")[0];
  };

  it("is offered only for a race you have entered", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /New to running/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Race plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    expect(
      screen.queryByRole("button", { name: "Choose an upcoming race" })
    ).toBeNull();
  });

  it("fills the day from the race, and lets the step go on", async () => {
    const first = await reachEnteredRace();
    // Each race is on a card with its place.
    expect(first.querySelector("img.race-pick-photo")).not.toBeNull();
    fireEvent.click(first);
    const saved = loadOnboardingDraft("setup-test", ONBOARDING_MAX_STEP)!;
    expect(saved.raceEventSpaceId).toBeTruthy();
    expect(first).toHaveAccessibleName(
      new RegExp(
        `^${saved.raceEventName!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} `
      )
    );
    expect(screen.getByLabelText("Race target date")).toHaveValue(
      saved.raceTargetDate
    );
    // The list closes on the race chosen.
    expect(
      screen.getByRole("button", { name: saved.raceEventName })
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("forgets the race when the day, the distance or the answer changes by hand", async () => {
    fireEvent.click(await reachEnteredRace());
    expect(
      loadOnboardingDraft("setup-test", ONBOARDING_MAX_STEP)!.raceEventSpaceId
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Race target date"), {
      target: { value: RACE_DATE },
    });
    expect(
      loadOnboardingDraft("setup-test", ONBOARDING_MAX_STEP)!
    ).not.toHaveProperty("raceEventSpaceId");
    expect(
      screen.getByRole("button", { name: "Choose an upcoming race" })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Choose an upcoming race" })
    );
    const clear = screen.queryByRole("button", { name: "Clear filters" });
    if (clear) fireEvent.click(clear);
    fireEvent.click(
      within(
        screen.getByRole("listbox", { name: "Upcoming races" })
      ).getAllByRole("option")[0]
    );
    fireEvent.click(screen.getByRole("radio", { name: "On my own" }));
    expect(
      loadOnboardingDraft("setup-test", ONBOARDING_MAX_STEP)!
    ).not.toHaveProperty("raceEventSpaceId");
  });

  it("saves the race's Space and name on the goal", async () => {
    await loadWordFilter();
    const raceDay = localDateString(addLocalDays(new Date(), 120));
    saveOnboardingDraft("setup-test", {
      ...draft,
      runMode: "race_prep",
      raceDistance: "marathon",
      raceTargetDate: raceDay,
      raceEntry: "race",
      raceEventSpaceId: "london-marathon",
      raceEventName: "London Marathon",
      runningWeekMinutes: "150",
      runningLongestMinutes: "60",
    });
    open();
    // The review names the race: its hero counts down to it (DS12 call 3),
    // and the line under the hero names it.
    expect(
      screen.getByRole("heading", { name: /^\d+ weeks to your marathon$/ })
    ).toBeInTheDocument();
    expect(screen.getAllByText(/^London Marathon · /).length).toBeGreaterThan(
      0
    );
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const { profileData, programState } = complete.mock.calls[0][0];
    expect(profileData.raceGoal).toEqual({
      distance: "marathon",
      targetDate: raceDay,
      entry: "race",
      eventName: "London Marathon",
      eventSpaceId: "london-marathon",
    });
    expect(programState.runPlan.raceGoal).toMatchObject({
      eventName: "London Marathon",
    });
  });
});

/* One flow, one vocabulary. The goal cards offered "Build muscle" and the
   review screen read the same choice back as "Hypertrophy focus" — two
   spellings of one value inside a single file, which is the case
   GLOSSARY.md's naming rule says is the one that actually hurts. The
   settings confirm modal and ProgrammeSettings keep their own registers
   on purpose; those are other surfaces. */
describe("the goal is named the same way throughout", () => {
  it("reads the choice back in the words it was offered in", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      primaryGoal: "hypertrophy",
      step: 7,
    });
    open();
    // The review names the goal in more than one place (the focus row and
    // the plan summary line); all of them are the same words now.
    expect(screen.getAllByText(/Build muscle/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Hypertrophy/)).not.toBeInTheDocument();
  });

  it("offers the goal under that same name", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 0 });
    open();
    expect(
      screen.getByRole("radio", { name: "Build muscle" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Hypertrophy/ })
    ).not.toBeInTheDocument();
  });

  /* DS12 call 3: the last step's heading is the plan's hero. Without a race
     it opens on the first week, its counts in the line under it. */
  it("titles the last step by the plan: the first week without a race", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 7 });
    open();
    expect(
      screen.getByRole("heading", { name: "Your first week" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("3 lifts, and your runs whenever you like.")
    ).toBeInTheDocument();
  });
});

/* The draft week renders on four screens. On three it is the thing being
   decided — steps 1 and 3 are the "Your week" chapter, the last step is
   the review — and on the setup step it repeated a picture that had not
   moved, because equipment and experience change the exercises inside the
   days rather than the shape of the week. */
describe("where the draft week is worth showing", () => {
  it("keeps an explicit draft run count across reload and the later level suggestion", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Run + strength" }));
    fireEvent.click(screen.getByRole("radio", { name: "Get stronger" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const draftWeek = screen.getByRole("region", { name: "Draft week" });
    expect(draftWeek).toHaveTextContent("2 runs");
    const runs = within(
      screen.getByRole("radiogroup", { name: "Runs per week" })
    );
    fireEvent.click(runs.getByRole("radio", { name: "3" }));
    expect(draftWeek).toHaveTextContent("3 runs");
    cleanup();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      within(
        screen.getByRole("radiogroup", { name: "Runs per week" })
      ).getByRole("radio", { name: "3" })
    ).toBeChecked();
  });

  it("is open while you are choosing the week itself", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 1 });
    open();
    expect(screen.getByRole("region", { name: "Draft week" })).toBeVisible();
  });

  it("is open on the final review", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 7 });
    open();
    expect(screen.getByRole("region", { name: "Your week" })).toBeVisible();
  });

  it("is optional on the setup step", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 2 });
    open();
    expect(
      screen.getByRole("region", { name: "Draft week" })
    ).not.toBeVisible();
    fireEvent.click(screen.getByText("See the exercises this builds"));
    expect(screen.getByRole("region", { name: "Draft week" })).toBeVisible();
  });

  it("says what opening it shows, not just that it is a preview", () => {
    // Tapping a day in there is the only place the app shows that a kit
    // change rebuilt the sessions; a bare "Preview" hides that.
    saveOnboardingDraft("setup-test", { ...draft, step: 2 });
    open();
    expect(
      screen.getByText("See the exercises this builds")
    ).toBeInTheDocument();
  });
});

/* Running offered two tiers, both of which assume you already run. Someone
   starting out had to call themselves an occasional runner and take its
   two-a-week target — a week that opens on a miss. */
describe("new runners", () => {
  const reachRunStep = () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  };

  it("offers a beginner tier, first in the list", () => {
    reachRunStep();
    const options = screen
      .getAllByRole("button")
      .map((b) => b.textContent ?? "")
      .filter((t) => /runner|New to running/.test(t));
    expect(options[0]).toMatch(/New to running/);
  });

  it("arrives unchosen like the tiers beside it", () => {
    reachRunStep();
    expect(
      screen.getByRole("button", { name: /New to running/ })
    ).toHaveAttribute("aria-pressed", "false");
  });

  /* Asserted through the plan builder, not a control: freeform mode shows
     no runs-per-week slider (that lives in the race-prep card) and its
     review line reads "no scheduled runs", so the target is real but not
     on screen here. It is what the weekly checks and the adherence score
     measure the week against. */
  const targetAfterPicking = (name: RegExp) => {
    // Each tier is its own walk: the draft persists to localStorage, so a
    // second render without clearing resumes mid-flow instead of at step 0.
    cleanup();
    localStorage.clear();
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    reachRunStep();
    fireEvent.click(screen.getByRole("button", { name }));
    // Race prep WITH a date, because freeform's target is 0 whatever tier
    // you pick (the freeform test below pins exactly that), and race prep
    // without a date resolves to the freeform substrate under Run9a.
    fireEvent.click(screen.getByRole("radio", { name: /race plan/i }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.change(screen.getByLabelText("Race target date"), {
      target: { value: RACE_DATE },
    });
    const target =
      builder.mock.results.at(-1)!.value.profileUpdates.weeklyRunDaysTarget;
    builder.mockRestore();
    return target;
  };

  it("plans no runs for a freeform week, whichever tier is picked", () => {
    // Run9a: freeform is a substrate with NO scheduled runs, so
    // weeklyRunDays is inert there. The tier is still worth having — it
    // stops a beginner having to call themselves an occasional runner, and
    // it is persisted — but on the default path it describes the user
    // rather than changing the plan. Anything that reads the tier as a
    // freeform scheduling lever is reading it wrong.
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    reachRunStep();
    fireEvent.click(screen.getByRole("button", { name: /New to running/ }));
    // New to running starts on the 30-minute goal (Run9); free running is
    // a tap away and plans none.
    fireEvent.click(screen.getByRole("radio", { name: "Just log runs" }));
    expect(
      builder.mock.results.at(-1)!.value.profileUpdates.weeklyRunDaysTarget
    ).toBe(0);
    builder.mockRestore();
  });

  /* Run9's reopening (call 5): New to running starts on the 30-minute
     goal, three runs a week, with free running and race prep a tap away. */
  it("starts someone new to running on the 30-minute goal, three runs a week", () => {
    cleanup();
    localStorage.clear();
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    reachRunStep();
    fireEvent.click(screen.getByRole("button", { name: /New to running/ }));
    // The name the journeys find (src/test/journeyScreens.ts).
    expect(
      screen.getByRole("radio", { name: STARTER.setupOption })
    ).toBeChecked();
    expect(screen.getByRole("radio", { name: "Just log runs" })).toBeEnabled();
    expect(screen.getByRole("radio", { name: "Race plan" })).toBeEnabled();
    expect(
      screen.getByText(/Run 30 minutes without stopping in about nine weeks/)
    ).toBeInTheDocument();
    const plan = builder.mock.results.at(-1)!.value;
    expect(plan.profileUpdates.runMode).toBe("starter");
    expect(plan.profileUpdates.weeklyRunDaysTarget).toBe(3);
    fireEvent.click(screen.getByRole("radio", { name: "2" }));
    expect(
      builder.mock.results.at(-1)!.value.profileUpdates.weeklyRunDaysTarget
    ).toBe(2);
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    builder.mockRestore();
  });

  it("offers the 30-minute goal to someone who runs only, not chosen for them", () => {
    cleanup();
    localStorage.clear();
    reachRunStep();
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
    expect(
      screen.getByRole("radio", { name: "Build to 30 min" })
    ).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Ongoing plan" })).toBeChecked();
  });

  it("does not offer it to someone who lifts and already runs", () => {
    cleanup();
    localStorage.clear();
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Run + strength" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Support my running" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
    expect(
      screen.queryByRole("radio", { name: "Build to 30 min" })
    ).not.toBeInTheDocument();
    // Someone who lifts and is new to running is offered it.
    fireEvent.click(screen.getByRole("button", { name: /New to running/ }));
    expect(
      screen.getByRole("radio", { name: "Build to 30 min" })
    ).toBeChecked();
  });

  it("starts them at two runs a week, a race plan's least (Pgm7 A7)", () => {
    // This was one, on the reading that a beginner tier meaning two would
    // be a label and nothing else. The owner's answer A7 settles it: a race
    // plan needs at least two run days, and "New to running" with a race
    // set defaults to two, not one. The tier still describes the person.
    expect(targetAfterPicking(/New to running/)).toBe(2);
  });

  it("lets a race plan's runs per week go no lower than two", () => {
    cleanup();
    localStorage.clear();
    reachRunStep();
    fireEvent.click(screen.getByRole("button", { name: /New to running/ }));
    fireEvent.click(screen.getByRole("radio", { name: /race plan/i }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      within(screen.getByRole("radiogroup", { name: "Runs per week" }))
        .getAllByRole("radio")
        .map((radio) => radio.textContent)
    ).toEqual(["2", "3", "4", "5", "6", "7"]);
  });

  it("recommends three runs a week for a marathon", () => {
    cleanup();
    localStorage.clear();
    reachRunStep();
    fireEvent.click(screen.getByRole("button", { name: /Occasional runner/ }));
    fireEvent.click(screen.getByRole("radio", { name: /race plan/i }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      screen.queryByText(/A marathon plan works best on three runs a week/)
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Full" }));
    expect(
      screen.getByText(/A marathon plan works best on three runs a week/)
    ).toBeInTheDocument();
  });

  /* Pgm8 (R14c): when someone new to running picks a race the plan can't
     build to, setup says so under the date and suggests run-walking it or
     a later date. It never holds the step. Dates count from the clock: a
     half twelve weeks out is too soon from any day, and a 5K eight weeks
     out never is. */
  const pickRace = (tier: RegExp, distance: string, daysOut: number) => {
    cleanup();
    localStorage.clear();
    reachRunStep();
    fireEvent.click(screen.getByRole("button", { name: tier }));
    fireEvent.click(screen.getByRole("radio", { name: /race plan/i }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // The recent race's own control has a Half too (C1).
    fireEvent.click(
      within(
        screen.getByRole("radiogroup", { name: "Race distance" })
      ).getByRole("radio", { name: distance })
    );
    fireEvent.change(screen.getByLabelText("Race target date"), {
      target: { value: localDateString(addLocalDays(new Date(), daysOut)) },
    });
    fireEvent.click(screen.getByRole("radio", { name: "A race I’ve entered" }));
  };

  it("says so when the plan can't build to the race, and still goes on (R14c)", () => {
    pickRace(/New to running/, "Half", 84);
    expect(
      screen.getByText(/Walk breaks are fine in a race\./)
    ).toHaveTextContent(
      /^Your plan builds to about \d+ min of running by then, and a half marathon takes about 2 h 30 min to 3 h\. Walk breaks are fine in a race\. Plan them before you need them, or choose a later date\.$/
    );
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("says nothing of a race the plan builds to, or to someone who runs already", () => {
    pickRace(/New to running/, "5K", 56);
    expect(screen.getByText("Good runway")).toBeInTheDocument();
    expect(screen.queryByText(/Walk breaks are fine/)).not.toBeInTheDocument();
    pickRace(/Occasional runner/, "Half", 84);
    expect(screen.getByText("Good runway")).toBeInTheDocument();
    expect(screen.queryByText(/Walk breaks are fine/)).not.toBeInTheDocument();
  });

  it("leaves the existing tiers where they were", () => {
    expect(targetAfterPicking(/Regular runner/)).toBe(3);
    expect(targetAfterPicking(/Occasional runner/)).toBe(2);
  });
});

/* Adaptive paces §10.2: an optional recent 5K or 10K at setup, typed in
   minutes and seconds because a phone's number pad has no colon. It is the
   person's own benchmark, so their paces come from it from the first run. */
/* Someone who runs already starts on the ongoing plan, Keep fit (Run24 (3)):
   on free running, Run + strength tapped through gave a week of lifts and
   not one run. */
describe("a runner's starting plan", () => {
  const next = () =>
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const level = (name: RegExp) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const plan = (name: string) => screen.getByRole("radio", { name });
  /** Run + strength, or Running first, to the running question. */
  const reach = (sport: "Run + strength" | "Running first") => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: sport }));
    if (sport === "Running first") {
      next();
      return;
    }
    fireEvent.click(screen.getByRole("radio", { name: "Build muscle" }));
    next();
    next();
  };
  const spyOnPlan = () => {
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    return () => builder.mock.results.at(-1)!.value;
  };
  const runDaysAWeek = (schedule: { type: string }[]) =>
    schedule.filter((d) => d.type === "run" || d.type === "both").length;

  it.each([
    ["Run + strength", /Occasional runner/, 2],
    ["Run + strength", /Regular runner/, 3],
    ["Running first", /Occasional runner/, 2],
    ["Running first", /Regular runner/, 3],
  ] as const)(
    "%s, %s: a week with runs in it, with nothing more to answer",
    (sport, runner, runs) => {
      const built = spyOnPlan();
      reach(sport);
      level(runner);
      expect(plan("Ongoing plan")).toBeChecked();
      // The plan has a screen of its own, its goal chosen already.
      next();
      expect(screen.getByRole("button", { name: /^Keep fit/ })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
      // The usual week's, as this week keeps only the days left in it.
      expect(runDaysAWeek(built().weekSchedule)).toBe(runs);
      expect(built().programState.runPlan).toMatchObject({
        mode: "rolling",
        rollingGoal: "keep_fit",
      });
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    }
  );

  it("leaves Just log runs a tap away, planning no runs, and keeps it", () => {
    const built = spyOnPlan();
    reach("Run + strength");
    level(/Occasional runner/);
    fireEvent.click(plan("Just log runs"));
    expect(built().programState.runDays).toEqual([]);
    // Their choice, so another level does not take it back.
    level(/Regular runner/);
    expect(plan("Just log runs")).toBeChecked();
    // Nor does coming back to setup later.
    cleanup();
    open();
    expect(plan("Just log runs")).toBeChecked();
    level(/Occasional runner/);
    expect(plan("Just log runs")).toBeChecked();
  });

  it("keeps a race plan chosen before the level changes", () => {
    reach("Running first");
    level(/Occasional runner/);
    fireEvent.click(plan("Race plan"));
    level(/Regular runner/);
    expect(plan("Race plan")).toBeChecked();
  });

  it("moves with the level from New to running", () => {
    reach("Running first");
    level(/New to running/);
    expect(plan("Build to 30 min")).toBeChecked();
    level(/Regular runner/);
    expect(plan("Ongoing plan")).toBeChecked();
    level(/New to running/);
    expect(plan("Build to 30 min")).toBeChecked();
  });

  it("starts from the running given, and holds on half an answer", () => {
    const built = spyOnPlan();
    reach("Running first");
    level(/Regular runner/);
    next();
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect(screen.getByText(/^Optional\. The plan starts/)).toBeInTheDocument();
    expect(built().profileUpdates.runningBaseline).toBeNull();
    type(SETUP.weekMinutes, "150");
    expect(
      screen.getByText("Fill in both minutes boxes, or leave all three empty.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    type(SETUP.longestRun, "60");
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(built().profileUpdates.runningBaseline).toMatchObject({
      weeklyMinutes: 150,
      longestRunMinutes: 60,
    });
    type(SETUP.weekMinutes, "");
    type(SETUP.longestRun, "");
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(built().profileUpdates.runningBaseline).toBeNull();
  });

  it("holds on a longest run's distance typed alone, and never drops it", () => {
    const built = spyOnPlan();
    reach("Running first");
    level(/Regular runner/);
    next();
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type("Longest run, km", "14");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(
      screen.getByText("Fill in both minutes boxes, or leave all three empty.")
    ).toBeInTheDocument();
    type(SETUP.weekMinutes, "150");
    type(SETUP.longestRun, "85");
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(built().profileUpdates.runningBaseline).toMatchObject({
      weeklyMinutes: 150,
      longestRunMinutes: 85,
      longestRunKm: 14,
    });
  });

  it("still holds a race plan for the running it starts from", () => {
    reach("Running first");
    level(/Regular runner/);
    fireEvent.click(plan("Race plan"));
    next();
    fireEvent.click(
      within(
        screen.getByRole("radiogroup", { name: SETUP.raceEntry })
      ).getByRole("radio", { name: SETUP.raceEntered })
    );
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("saves the plan tapped through to, with its runs", async () => {
    reach("Running first");
    level(/Occasional runner/);
    next();
    next();
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    fireEvent.change(screen.getByLabelText(SETUP.name), {
      target: { value: "Test runner" },
    });
    fireEvent.change(screen.getByLabelText("Weight (kg)"), {
      target: { value: "70" },
    });
    fireEvent.change(screen.getByLabelText("Height (cm)"), {
      target: { value: "175" },
    });
    fireEvent.change(screen.getByLabelText(SETUP.birthYear), {
      target: { value: "1995" },
    });
    // The name waits for the word filter, which loads from the first step.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled()
    );
    next();
    // The line under the review's heading says the count, and the week draws it.
    expect(
      screen.getByText("2 runs, built from your answers.")
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Your week" })).getAllByRole(
        "button",
        { name: /: run$/ }
      )
    ).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const payload = complete.mock.calls[0][0];
    expect(payload.profileData).toMatchObject({
      runMode: "freeform",
      weeklyRunDaysTarget: 2,
    });
    expect(runDaysAWeek(payload.weekSchedule)).toBe(2);
    expect(payload.programState.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "keep_fit",
    });
  });
});

/* B2: setup drew five runs, and said five, over a first week of two. */
describe("a small week on more run days than it fills", () => {
  it("has one count: the header's, the week shape's and the plan's", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      primaryGoal: "general",
      trainingActivity: "running",
      daysPerWeek: 0,
      runFrequency: "occasional",
      runMode: "race_prep",
      weeklyRunDays: 5,
      raceTargetDate: localDateString(addLocalDays(new Date(), 12 * 7 + 6)),
      raceEntry: "own",
      runningWeekMinutes: "60",
      runningLongestMinutes: "30",
    });
    open();
    const held = within(
      screen.getByRole("region", { name: "Your week" })
    ).getAllByRole("button", { name: /^\w{3}: run$/ }).length;
    expect(held).toBeLessThan(5);
    expect(
      screen.getByText(/Set for a typical week of your plan: \d runs, about/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`· ${held} runs a week(, building to \\d)?$`))
    ).toBeInTheDocument();
    expect(screen.queryByText(/5 runs a week/)).toBeNull();
  });
});

describe("a recent race at setup", () => {
  const recentRace = () =>
    screen.queryByRole("region", { name: "Recent race" });
  const field = (name: "Minutes" | "Seconds") =>
    within(recentRace()!).getByRole("textbox", { name });
  const type = (name: "Minutes" | "Seconds", value: string) =>
    fireEvent.change(field(name), { target: { value } });
  const back = () => screen.getByRole("button", { name: "Back to review" });
  const when = (name: string) =>
    fireEvent.click(within(recentRace()!).getByRole("radio", { name }));

  /* C2: a race from last spring was read as today's fitness. */
  it("keeps an old race's time and leaves the paces to the week-2 trial", async () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      runMode: "race_prep",
      raceDistance: "half",
      raceTargetDate: localDateString(addLocalDays(new Date(), 16 * 7 + 6)),
      raceEntry: "own",
      runningWeekMinutes: "150",
      runningLongestMinutes: "60",
      runningLongestDistance: "10",
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(within(recentRace()!).getByRole("radio", { name: "10K" }));
    expect(
      within(recentRace()!).queryByRole("radiogroup", { name: "When was it?" })
    ).toBeNull();
    type("Minutes", "48");
    when("Last 3 months");
    expect(within(recentRace()!).queryByRole("status")).toBeNull();
    when("3–12 months ago");
    expect(within(recentRace()!).getByRole("status")).toHaveTextContent(
      "We’ll set your paces from a 3 km trial in week 2."
    );
    fireEvent.click(back());
    expect(screen.getByText(/past 10K in 48:00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][0].profileData.runFitness).toMatchObject({
      vdot: 42,
      source: "manual",
      pendingConfirmation: true,
    });
  });

  it("sets the plan's paces and is saved as the person's own benchmark", async () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    fireEvent.click(within(recentRace()!).getByRole("radio", { name: "10K" }));
    type("Minutes", "48");
    // C2: no pace is set from it, and the step holds, until it says when.
    expect(back()).toBeDisabled();
    expect(
      screen.getByText("Say when your recent race was to continue.")
    ).toBeInTheDocument();
    when("Last 3 months");
    expect(builder.mock.calls.at(-1)![3]?.runFitness).toEqual({
      benchmark: { distanceM: 10000, timeS: 2880 },
      vdot: 42,
      pendingConfirmation: false,
    });
    fireEvent.click(back());
    expect(screen.getByText(/recent 10K in 48:00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][0].profileData.runFitness).toEqual({
      benchmark: { distanceM: 10000, timeS: 2880 },
      vdot: 42,
      source: "manual",
      updatedAt: expect.any(String),
      pendingConfirmation: false,
    });
    builder.mockRestore();
  });

  it("holds the step while the time can't be read, until it's corrected or cleared", () => {
    saveOnboardingDraft("setup-test", draft);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    type("Minutes", "2a2");
    expect(field("Minutes")).toHaveValue("22");
    type("Seconds", "75");
    expect(within(recentRace()!).getByRole("alert")).toHaveTextContent(
      "Seconds go up to 59."
    );
    expect(back()).toBeDisabled();
    type("Seconds", "");
    when("Last 3 months");
    expect(back()).toBeEnabled();
    // Nobody has run a 5K in nine minutes.
    type("Minutes", "9");
    expect(within(recentRace()!).getByRole("alert")).toHaveTextContent(
      "That time doesn’t look right."
    );
    expect(back()).toBeDisabled();
    type("Minutes", "");
    expect(back()).toBeEnabled();
    expect(within(recentRace()!).queryByRole("alert")).toBeNull();
  });

  // C1: a half's paces are a runner's too, and most of a slower field's
  // races are long ones.
  it("takes a half or a marathon with its hours", () => {
    saveOnboardingDraft("setup-test", draft);
    const builder = vi.spyOn(planning, "buildOnboardingPlan");
    const benchmark = () =>
      builder.mock.calls.at(-1)![3]?.runFitness?.benchmark;
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    const hours = () =>
      within(recentRace()!).queryByRole("textbox", { name: "Hours" });
    expect(hours()).toBeNull();
    fireEvent.click(within(recentRace()!).getByRole("radio", { name: "Half" }));
    fireEvent.change(hours()!, { target: { value: "2" } });
    type("Minutes", "35");
    expect(benchmark()).toEqual({ distanceM: 21097.5, timeS: 9300 });
    // Minutes past the hour, for someone who thinks of it that way.
    fireEvent.change(hours()!, { target: { value: "" } });
    type("Minutes", "155");
    expect(benchmark()).toEqual({ distanceM: 21097.5, timeS: 9300 });
    when("Last 3 months");
    fireEvent.click(back());
    expect(screen.getByText(/recent half in 2:35:00/)).toBeInTheDocument();
    builder.mockRestore();
  });

  it("comes back with a resumed setup", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      recentRaceMinutes: "22",
      recentRaceSeconds: "30",
      recentRaceAge: "last_3_months",
    });
    open();
    expect(screen.getByText(/recent 5K in 22:30/)).toBeInTheDocument();
  });

  it("isn't asked of someone new to running, and an earlier answer isn't saved", async () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      runFrequency: "new",
      recentRaceMinutes: "22",
      recentRaceSeconds: "30",
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    expect(
      screen.getByRole("button", { name: /New to running/ })
    ).toHaveAttribute("aria-pressed", "true");
    expect(recentRace()).toBeNull();
    fireEvent.click(back());
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    const { profileData } = complete.mock.calls[0][0];
    expect(profileData.runFrequency).toBe("new");
    expect(profileData).not.toHaveProperty("runFitness");
  });
});

/* Deep dive D8, Run24 (1): the longest run setup states is the saved
   plan's. The preview ran without the easy pace the save plans with, so a
   runner who typed a slow race was told the longest run of a plan at no
   pace at all: 32 km for a marathon their plan takes to 20. */
describe("the longest run setup states", () => {
  it("is the saved plan's, at the pace of the race typed", async () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      runMode: "race_prep",
      raceDistance: "marathon",
      // About five months out, from the clock.
      raceTargetDate: localDateString(addLocalDays(new Date(), 22 * 7 + 6)),
      raceEntry: "own",
      runningWeekMinutes: "150",
      runningLongestMinutes: "60",
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit running" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const peak = () => screen.getByText(/Your longest run will be/);
    // No pace known yet: every long run is by time, the longest too (C1).
    expect(peak()).toHaveTextContent(/Your longest run will be 3 h\.$/);
    // A 10K in 68:00, as a 2:30 half: easy about 8:25 /km, where the
    // marathon's 180 minutes reach 20 km.
    const recentRace = screen.getByRole("region", { name: "Recent race" });
    fireEvent.click(within(recentRace).getByRole("radio", { name: "10K" }));
    fireEvent.change(
      within(recentRace).getByRole("textbox", { name: "Minutes" }),
      { target: { value: "68" } }
    );
    fireEvent.click(
      within(recentRace).getByRole("radio", { name: "Last 3 months" })
    );
    expect(peak()).toHaveTextContent(
      /Your longest run will be 20 km, about 2 h 50 min\.$/
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete.mock.calls[0][0].programState.runPlan.peakLongRunKm).toBe(
      20
    );
  });
});

/* DS3: each choice shows a drawing of what it leads to; the goals and
   Lifting, Running or Both are photographs instead (owner, 30 November
   2026). The pictures are decorative, so the exact names below prove they
   add nothing to what a screen reader hears, and the e2e selectors that
   find these cards by name keep working. */
describe("choices with drawings", () => {
  const artOf = (name: string | RegExp) => {
    const card = screen.getByRole("button", { name });
    return {
      img: card.querySelector("img")?.getAttribute("src") ?? "",
      kind: card
        .querySelector("[data-choice-art]")
        ?.getAttribute("data-choice-art"),
    };
  };

  const radioArtOf = (group: string, name: string) => {
    const card = within(
      screen.getByRole("radiogroup", { name: group })
    ).getByRole("radio", { name });
    return {
      img: card.querySelector("img")?.getAttribute("src") ?? "",
      kind: card
        .querySelector("[data-choice-art]")
        ?.getAttribute("data-choice-art"),
    };
  };

  it("puts the lifting goals beside the sport choice with keyboard selection and descriptions", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Strength first" }));
    const goals = within(screen.getByRole("radiogroup", { name: SETUP.goals }));
    const first = goals.getByRole("radio", { name: "Build muscle" });
    expect(first).toHaveAccessibleDescription("Higher reps, more volume");
    fireEvent.keyDown(first, { key: "ArrowRight" });
    const strong = goals.getByRole("radio", { name: "Get stronger" });
    expect(strong).toHaveFocus();
    expect(strong).toBeChecked();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "Running first" }));
    expect(screen.queryByRole("radiogroup", { name: SETUP.goals })).toBeNull();
    expect(
      loadOnboardingDraft("setup-test", ONBOARDING_MAX_STEP)?.primaryGoal
    ).toBe("running");
    fireEvent.click(screen.getByRole("radio", { name: "Strength first" }));
    expect(screen.getByRole("radio", { name: "Get stronger" })).toBeChecked();
  });

  it("asks the sport first with drawn choice art, nothing chosen for you", () => {
    open();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(radioArtOf(SETUP.activities, "Run + strength").kind).toBe("hybrid");
    expect(radioArtOf(SETUP.activities, "Running first").img).toMatch(
      /\/form-art\/run-easy\.webp$/
    );
    expect(radioArtOf(SETUP.activities, "Strength first").img).toMatch(
      /\/form-art\/bench-press\.webp$/
    );
    for (const name of ["Running first", "Strength first", "Run + strength"]) {
      expect(screen.getByRole("radio", { name })).toHaveAttribute(
        "aria-checked",
        "false"
      );
    }
    // "First" says the other sport can be added any time, so Strength
    // first promises no runs it does not plan.
    expect(
      screen.getByRole("radio", { name: "Strength first" })
    ).toHaveAccessibleDescription("Lifts only. Add runs any time");
  });

  it("draws each equipment setup as exercise form art, and experience as a level", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Strength first" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Build muscle" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(artOf(/Full gym/).img).toMatch(
      /\/form-art\/chest-press-machine\.webp$/
    );
    expect(artOf(/Home gym/).img).toMatch(
      /\/form-art\/incline-db-press\.webp$/
    );
    expect(artOf(/Minimal/).img).toMatch(/\/form-art\/goblet-squat\.webp$/);
    expect(artOf(/No equipment/).img).toMatch(
      /\/form-art\/bodyweight-squat\.webp$/
    );
    for (const [name, solid] of [
      [/New to lifting/, 1],
      [/Some experience/, 2],
      [/Experienced/, 3],
    ] as const) {
      const card = screen.getByRole("button", { name });
      expect(
        [...card.querySelectorAll("polyline")].filter(
          (c) => c.getAttribute("stroke-opacity") === "1"
        )
      ).toHaveLength(solid);
    }
  });
});

/* The E2E journeys walk setup by these names (`src/test/journeyScreens.ts`,
   `setUpPlan` in e2e/helpers/journey.ts). Walked here the same way, with
   every answer a journey can give looked for at its question, so a renamed
   control fails in the unit suite rather than minutes into a journey. */
describe("setup, by the names the journeys use", () => {
  const button = (name: string) =>
    screen.getByRole("button", { name: new RegExp(`^${name}`) });
  const group = (name: string) => screen.getByRole("radiogroup", { name });
  const next = () =>
    fireEvent.click(screen.getByRole("button", { name: SETUP.continue }));

  it("reaches Start my plan, with every answer the journeys give on its screen", async () => {
    open();
    for (const activity of SETUP_OPTIONS.activities)
      expect(
        within(group(SETUP.activities)).getByRole("radio", { name: activity })
      ).toBeInTheDocument();
    fireEvent.click(
      within(group(SETUP.activities)).getByRole("radio", {
        name: "Run + strength",
      })
    );

    for (const aim of SETUP_OPTIONS.aims)
      expect(
        within(group(SETUP.goals)).getByRole("radio", { name: aim })
      ).toBeInTheDocument();
    fireEvent.click(
      within(group(SETUP.goals)).getByRole("radio", { name: "Get stronger" })
    );
    next();

    for (const days of SETUP_OPTIONS.liftDays)
      expect(
        within(group(SETUP.liftDays)).getByRole("radio", { name: days })
      ).toBeInTheDocument();
    fireEvent.click(
      within(group(SETUP.liftDays)).getByRole("radio", { name: "3" })
    );
    for (const minutes of SETUP_OPTIONS.liftMinutes)
      expect(
        within(group(SETUP.liftMinutes)).getByRole("radio", { name: minutes })
      ).toBeInTheDocument();
    fireEvent.click(
      within(group(SETUP.liftMinutes)).getByRole("radio", { name: "60 min" })
    );
    next();

    for (const runner of SETUP_OPTIONS.runners)
      expect(button(runner)).toBeInTheDocument();
    fireEvent.click(button("Regular runner"));
    fireEvent.click(
      within(group(SETUP.runningPlan)).getByRole("radio", {
        name: SETUP.racePrep,
      })
    );
    next();
    expect(
      within(group(SETUP.runsPerWeek)).getByRole("radio", { name: "3" })
    ).toBeInTheDocument();
    for (const distance of SETUP_OPTIONS.raceDistances)
      expect(
        within(group(SETUP.raceDistance)).getByRole("radio", {
          name: distance,
        })
      ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(SETUP.raceDate), {
      target: { value: RACE_DATE },
    });
    fireEvent.click(
      within(group(SETUP.raceEntry)).getByRole("radio", {
        name: SETUP.raceEntered,
      })
    );
    fireEvent.change(screen.getByLabelText(SETUP.weekMinutes), {
      target: { value: "150" },
    });
    fireEvent.change(screen.getByLabelText(SETUP.longestRun), {
      target: { value: "60" },
    });
    expect(
      screen.getByRole("switch", { name: SETUP.legTrim })
    ).toBeInTheDocument();
    next();

    for (const kit of SETUP_OPTIONS.equipment)
      expect(button(kit)).toBeInTheDocument();
    fireEvent.click(button("Full gym"));
    for (const level of SETUP_OPTIONS.experience)
      expect(button(level)).toBeInTheDocument();
    fireEvent.click(button("Some experience"));
    next();
    expect(
      screen.getByRole("heading", { name: SETUP.healthDetails })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    fireEvent.click(screen.getByRole("button", { name: SETUP.noInjuries }));
    next();

    fireEvent.change(screen.getByRole("textbox", { name: SETUP.name }), {
      target: { value: "Journey tester" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: SETUP.weight }), {
      target: { value: "80" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: SETUP.height }), {
      target: { value: "178" },
    });
    for (const sex of SETUP_OPTIONS.sexes)
      expect(
        within(group(SETUP.sex)).getByRole("radio", { name: sex })
      ).toBeInTheDocument();
    fireEvent.click(
      within(group(SETUP.sex)).getByRole("radio", { name: "Male" })
    );
    fireEvent.change(screen.getByRole("textbox", { name: SETUP.birthYear }), {
      target: { value: "1995" },
    });
    // The name waits for the word filter, which loads from the first step.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: SETUP.continue })).toBeEnabled()
    );
    next();
    // R5: the race plan starts from the running given.
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete.mock.calls[0][0].profileData.runningBaseline).toMatchObject(
      {
        experience: "regular",
        weeklyMinutes: 150,
        longestRunMinutes: 60,
        source: "self_reported",
      }
    );
  });
});

/* App1 (grill Q57; the owner chose a year of birth, 13 November 2026):
   setup asks the year of birth in place of the age range. The age gate
   counts in the year's terms: this year less 16 or earlier passes, and a
   later year is refused with the gate's line. The years come from the
   clock. */
describe("the year of birth", () => {
  const year = Number(localDateString().slice(0, 4));
  const yearField = () =>
    screen.getByRole("textbox", { name: SETUP.birthYear });
  const continueButton = () => screen.getByRole("button", { name: "Continue" });
  const underEighteen = "You need to be at least 18 to use Tropos.";
  const atAboutYou = () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      step: 5,
      birthYearText: "",
      bodyAnswered: true,
    });
    open();
  };
  const enter = (value: string) =>
    fireEvent.change(yearField(), { target: { value } });

  it("starts empty and holds the step until a year is given", () => {
    atAboutYou();
    expect(yearField()).toHaveValue("");
    expect(yearField()).toHaveAttribute("inputmode", "numeric");
    expect(continueButton()).toBeDisabled();
    enter("19");
    expect(continueButton()).toBeDisabled();
    expect(screen.queryByRole("alert")).toBeNull();
    enter("1995");
    expect(continueButton()).toBeEnabled();
  });

  it("takes this year less 18, and refuses the year after with the gate's line", () => {
    atAboutYou();
    enter(String(year - 17));
    expect(screen.getByRole("alert")).toHaveTextContent(underEighteen);
    expect(continueButton()).toBeDisabled();
    enter(String(year - 18));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(continueButton()).toBeEnabled();
  });

  it("keeps only the digits typed", () => {
    atAboutYou();
    enter("19a95");
    expect(yearField()).toHaveValue("1995");
  });

  it("refuses a year over 120 or after this one", () => {
    atAboutYou();
    for (const value of [String(year - 121), String(year + 1)]) {
      enter(value);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Check the year you were born."
      );
      expect(continueButton()).toBeDisabled();
    }
  });

  it("sends the year of birth, and neither an age nor an age range", async () => {
    saveOnboardingDraft("setup-test", draft);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const sent = complete.mock.calls[0][0].profileData;
    expect(sent.birthYear).toBe(1995);
    expect(sent).not.toHaveProperty("age");
    expect(sent).not.toHaveProperty("ageRange");
  });
});

/* The public name is shown on the profile and found by search, so it is
   one the person gives: an email account's field starts empty, never from
   the address. It is asked first on About you's numbers, before there is a
   plan to hold back, and the review shows it among the answers. */
describe("the public name, on the numbers step", () => {
  const nameField = () => screen.getByLabelText(SETUP.name);

  it("starts empty for an email account, with nothing wrong said yet", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      step: 5,
      displayName: undefined,
    });
    open();
    expect(nameField()).toHaveValue("");
    expect(nameField()).toHaveAttribute("aria-invalid", "false");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: SETUP.continue })).toBeDisabled();
  });

  it("drops the address-made name a draft saved before", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      step: 5,
      displayName: "test",
    });
    open();
    expect(nameField()).toHaveValue("");
  });

  it("is on the review among the answers, and leads back to its question", () => {
    saveOnboardingDraft("setup-test", draft);
    open();
    expect(screen.queryByLabelText(SETUP.name)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit name" }));
    expect(nameField()).toHaveValue(draft.displayName);
  });

  it("is asked for when a draft reaches the review without one, and goes on once given", async () => {
    saveOnboardingDraft("setup-test", { ...draft, displayName: undefined });
    open();
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    expect(complete).not.toHaveBeenCalled();
    expect(nameField()).toHaveFocus();
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name first.");
    const confirmed = () =>
      expect(track).toHaveBeenCalledWith(
        "onboarding_step_completed",
        expect.objectContaining({ step: "confirm" })
      );
    expect(confirmed).toThrow();

    fireEvent.change(nameField(), { target: { value: "  Sam  " } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete.mock.calls[0][0].profileData.displayName).toBe("Sam");
    confirmed();
  });
});

describe("goal weight and weekly pace", () => {
  const editGoal = () => {
    saveOnboardingDraft("setup-test", { ...draft, bodyAnswered: true });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit about you" }));
    fireEvent.change(screen.getByLabelText(/Goal weight/), {
      target: { value: "70" },
    });
  };
  it("commits goal weight and pace correctly before any reload or unit change", async () => {
    editGoal();
    fireEvent.click(screen.getByRole("radio", { name: "0.25 kg" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const payload = complete.mock.calls[0][0].profileData;
    expect(payload.goalWeightKg).toBe(70);
    expect(payload.weeklyRateKg).toBe(-0.25);
  });
  it("keeps goal weight and weekly pace through reload and commits the intended deficit", async () => {
    editGoal();
    fireEvent.click(screen.getByRole("radio", { name: "0.25 kg" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    expect(
      screen.getByText("To lose about 0.25 kg a week.")
    ).toBeInTheDocument();
    cleanup();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const payload = complete.mock.calls[0][0].profileData;
    expect(payload.goalWeightKg).toBe(70);
    expect(payload.weeklyRateKg).toBe(-0.25);
  });
  it("says the pace the lowest target gives, not the one picked", () => {
    // 45 this year: about 1,560 kcal a day burned, so 1,200 loses 0.33 kg.
    saveOnboardingDraft("setup-test", {
      ...draft,
      gender: "female",
      birthYearText: String(new Date().getFullYear() - 45),
      heightCm: 155,
      weightKg: 55,
      bodyAnswered: true,
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit about you" }));
    fireEvent.change(screen.getByLabelText(/Goal weight/), {
      target: { value: "50" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "0.75 kg" }));
    expect(
      screen.getByText(
        `${groupText(1200)} kcal is the lowest target Tropos sets, so expect about 0.3 kg a week.`
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Lose about/)).toBeNull();
    expect(
      screen.getByRole("region", { name: "Your daily target" })
    ).toHaveTextContent("To lose about 0.3 kg a week.");
    // One the target can give is said as picked.
    fireEvent.click(screen.getByRole("radio", { name: "0.25 kg" }));
    expect(screen.getByText("Lose about 0.25 kg a week.")).toBeInTheDocument();
  });
  it("converts the goal when body-weight presentation changes from kg to lb", async () => {
    editGoal();
    const units = screen.getByRole("radiogroup", { name: "Weight unit" });
    fireEvent.click(within(units).getByRole("radio", { name: "lb" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const payload = complete.mock.calls[0][0].profileData;
    expect(payload.goalWeightKg).toBeCloseTo(70, 1);
  });
  it("preserves the goal through kg, lb, stone, and kg display changes", async () => {
    editGoal();
    const units = screen.getByRole("radiogroup", { name: "Weight unit" });
    fireEvent.click(within(units).getByRole("radio", { name: "lb" }));
    expect(
      Number((screen.getByLabelText(/Goal weight/) as HTMLInputElement).value)
    ).toBeCloseTo(154.3, 1);
    fireEvent.click(within(units).getByRole("radio", { name: "st" }));
    expect(
      Number((screen.getByLabelText(/Goal weight/) as HTMLInputElement).value)
    ).toBeCloseTo(154.3, 1);
    fireEvent.click(within(units).getByRole("radio", { name: "kg" }));
    expect(
      Number((screen.getByLabelText(/Goal weight/) as HTMLInputElement).value)
    ).toBeCloseTo(70, 1);
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete.mock.calls[0][0].profileData.goalWeightKg).toBeCloseTo(
      70,
      1
    );
  });
  it.each(["500", "29", "70abc", "-70"])(
    "refuses invalid goal %s and allows recovery by clearing it",
    (value) => {
      editGoal();
      fireEvent.change(screen.getByLabelText(/Goal weight/), {
        target: { value },
      });
      expect(
        screen.getByRole("button", { name: "Back to review" })
      ).toBeDisabled();
      expect(screen.getByLabelText(/Goal weight/)).toHaveAttribute(
        "aria-invalid",
        "true"
      );
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Enter a goal weight between"
      );
      fireEvent.change(screen.getByLabelText(/Goal weight/), {
        target: { value: "" },
      });
      expect(
        screen.getByRole("button", { name: "Back to review" })
      ).toBeEnabled();
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );
  it.each(["30", "300"])(
    "keeps the valid %s kg boundary valid after changing to lb",
    (value) => {
      editGoal();
      fireEvent.change(screen.getByLabelText(/Goal weight/), {
        target: { value },
      });
      const units = screen.getByRole("radiogroup", { name: "Weight unit" });
      fireEvent.click(within(units).getByRole("radio", { name: "lb" }));
      expect(
        screen.getByRole("button", { name: "Back to review" })
      ).toBeEnabled();
      expect(screen.getByLabelText(/Goal weight/)).toHaveAttribute(
        "aria-invalid",
        "false"
      );
    }
  );
  it("keeps an out-of-range goal invalid when changing units and after reload", () => {
    editGoal();
    fireEvent.change(screen.getByLabelText(/Goal weight/), {
      target: { value: "500" },
    });
    const units = screen.getByRole("radiogroup", { name: "Weight unit" });
    fireEvent.click(within(units).getByRole("radio", { name: "lb" }));
    expect(
      screen.getByRole("button", { name: "Back to review" })
    ).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "between 67 and 661 lb."
    );
    cleanup();
    open();
    expect(
      screen.getByRole("button", { name: "Back to review" })
    ).toBeDisabled();
    expect(screen.getByLabelText(/Goal weight/)).toHaveAttribute(
      "aria-invalid",
      "true"
    );
  });
});

/* FV3: each answer shows what it changes in the plan, as it is given. */
describe("what each answer changes (FV3)", () => {
  it("shows the first lift for the kit chosen, and changes it with the kit", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Strength first" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Build muscle" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // Nothing chosen yet: no lift for a kit nobody picked.
    expect(
      screen.queryByRole("region", { name: "First lift preview" })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Full gym/ }));
    const fullGym = screen.getByRole("region", {
      name: "First lift preview",
    }).textContent;
    expect(fullGym).toMatch(/exercises/);
    fireEvent.click(screen.getByRole("button", { name: /Minimal/ }));
    expect(
      screen.getByRole("region", { name: "First lift preview" }).textContent
    ).not.toBe(fullGym);
  });

  it("names the week's lifts in order under the draft week", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 1, daysPerWeek: 4 });
    open();
    expect(
      screen.getByRole("region", { name: "Draft week" })
    ).toHaveTextContent("Upper A, Lower A, Upper B, Lower B");
  });

  it("says what a limitation swapped, and nothing once None is chosen", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 4, injuries: [] });
    open();
    expect(
      screen.getByRole("heading", { name: "Anything to work around?" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "What this changes" })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Knee" }));
    const changes = screen.getByRole("region", { name: "What this changes" });
    expect(changes).toHaveTextContent(/becomes/);
    expect(changes).not.toHaveTextContent(/exercise filters/);
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    expect(
      screen.queryByRole("region", { name: "What this changes" })
    ).not.toBeInTheDocument();
  });

  it("shows the daily target on the numbers step once they're given, and moves it with the pace", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 5 });
    open();
    expect(
      screen.queryByRole("region", { name: "Your daily target" })
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Weight (kg)"), {
      target: { value: "81.5" },
    });
    fireEvent.change(screen.getByLabelText("Height (cm)"), {
      target: { value: "175" },
    });
    fireEvent.change(screen.getByLabelText(SETUP.birthYear), {
      target: { value: "1995" },
    });
    const target = () =>
      screen.getByRole("region", { name: "Your daily target" });
    expect(target()).toHaveTextContent("kcal");
    expect(target()).toHaveTextContent("Enough to hold your weight");
    const holding = target().textContent;
    fireEvent.change(screen.getByLabelText(/Goal weight/), {
      target: { value: "75" },
    });
    expect(target()).toHaveTextContent(/To lose about 0\.5 kg a week/);
    expect(target().textContent).not.toBe(holding);
  });
});

/* Lose fat asks for the weight it is aiming at, below the weight now (A5
   STATUS 2026-11-01): left empty, the plan started at maintenance. */
describe("Lose fat and the goal weight", () => {
  const goalWeight = () => screen.getByLabelText(/Goal weight/);
  const backToReview = () =>
    screen.getByRole("button", { name: "Back to review" });
  const aimLower = "To lose fat, aim more than 1 kg below your weight now.";

  it("holds the plan until the goal is more than 1 kg below the weight now", async () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      primaryGoal: "fat_loss",
      bodyAnswered: true,
    });
    open();
    expect(
      screen.getByRole("button", { name: "Start my plan" })
    ).toBeDisabled();
    expect(
      screen.getByText("Check the answers above before creating your plan.")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit about you" }));
    expect(screen.queryByText("(optional)")).not.toBeInTheDocument();
    expect(goalWeight()).toHaveAttribute("aria-required", "true");
    expect(
      screen.getByText("To lose fat, enter the weight you’re aiming for.")
    ).toBeInTheDocument();
    expect(backToReview()).toBeDisabled();

    // 81.5 kg now: 81 is within the 1 kg that holds the weight, 90 is a gain.
    for (const value of ["81", "90"]) {
      fireEvent.change(goalWeight(), { target: { value } });
      expect(screen.getByRole("alert")).toHaveTextContent(aimLower);
      expect(goalWeight()).toHaveAttribute("aria-invalid", "true");
      expect(backToReview()).toBeDisabled();
    }

    fireEvent.change(goalWeight(), { target: { value: "75" } });
    expect(screen.queryByText(aimLower)).not.toBeInTheDocument();
    expect(goalWeight()).toHaveAttribute("aria-invalid", "false");
    fireEvent.click(backToReview());
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const payload = complete.mock.calls[0][0].profileData;
    expect(payload.goalWeightKg).toBe(75);
    expect(payload.weeklyRateKg).toBeLessThan(0);
  });

  it("says the margin in pounds for a pounds user", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      primaryGoal: "fat_loss",
      bodyAnswered: true,
      weightUnit: "lbs",
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit about you" }));
    fireEvent.change(goalWeight(), { target: { value: "180" } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "To lose fat, aim more than 2.2 lb below your weight now."
    );
  });

  it("stays optional for every other goal", async () => {
    saveOnboardingDraft("setup-test", { ...draft, bodyAnswered: true });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit about you" }));
    expect(screen.getByText("(optional)")).toBeInTheDocument();
    expect(
      screen.getByText("Leave it empty to hold your current weight.")
    ).toBeInTheDocument();
    fireEvent.click(backToReview());
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete.mock.calls[0][0].profileData.weeklyRateKg).toBe(0);
  });

  it("holds maintenance and shows Beat support when BMI is below 18.5", async () => {
    // 54 kg at 175 cm = BMI 17.6 (< 18.5)
    saveOnboardingDraft("setup-test", {
      ...draft,
      primaryGoal: "fat_loss",
      weightKg: 54,
      heightCm: 175,
      bodyAnswered: true,
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Edit about you" }));
    expect(
      screen.getByText(/Tropos does not set a calorie deficit/i)
    ).toHaveTextContent(/BMI of 18\.5/i);
    expect(
      screen.getByRole("link", { name: /Support from Beat/i })
    ).toHaveAttribute("href", "https://www.beateatingdisorders.org.uk/");

    // Entering a lower target still keeps maintenance and lets the user continue.
    fireEvent.change(goalWeight(), { target: { value: "50" } });
    expect(screen.queryByText(aimLower)).not.toBeInTheDocument();
    fireEvent.click(backToReview());
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete.mock.calls[0][0].profileData.weeklyRateKg).toBe(0);
    expect(complete.mock.calls[0][0].profileData.program.goal).toBe("recomp");
  });
});

describe("body answers through interruptions", () => {
  it("keeps the focused answer in view when the native keyboard arrives and leaves the form intact", async () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      step: 5,
      bodyAnswered: false,
    });
    open();
    const field = screen.getByLabelText("Weight (kg)");
    field.focus();
    fireEvent(
      window,
      new CustomEvent("tropos:keyboardinset", { detail: { height: 300 } })
    );
    expect(field).toHaveFocus();
    await waitFor(() =>
      expect(field.scrollIntoView).toHaveBeenCalledWith(
        expect.objectContaining({ block: "center" })
      )
    );
    fireEvent(
      window,
      new CustomEvent("tropos:keyboardinset", { detail: { height: 0 } })
    );
    expect(field).toHaveFocus();
    expect(field).toHaveValue("");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("moves through the selected units on Next without submitting or accepting placeholders", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      step: 5,
      bodyAnswered: false,
      weightDisplayUnit: "st",
      heightUnit: "ft",
      primaryGoal: "strength",
    });
    open();
    const name = screen.getByLabelText("What should we call you?");
    name.focus();
    fireEvent.keyDown(name, { key: "Enter", isComposing: true });
    expect(name).toHaveFocus();
    for (const label of [
      "Weight (st)",
      "Pounds",
      "Height (ft)",
      "Inches",
      SETUP.birthYear,
    ]) {
      const current = document.activeElement!;
      expect(current).toHaveAttribute("enterkeyhint", "next");
      fireEvent.keyDown(current, { key: "Enter" });
      expect(screen.getByLabelText(label)).toHaveFocus();
    }
    const year = screen.getByLabelText(SETUP.birthYear);
    expect(year).toHaveAttribute("enterkeyhint", "done");
    fireEvent.keyDown(year, { key: "Enter" });
    expect(year).not.toHaveFocus();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(loadOnboardingDraft("setup-test", 7)?.bodyAnswered).toBe(false);
    expect(complete).not.toHaveBeenCalled();
  });

  it.each(["Back", "restart"])(
    "does not turn an invalid weight into a confirmed draft after %s",
    (way) => {
      saveOnboardingDraft("setup-test", {
        ...draft,
        step: 5,
        weightKg: 75,
        bodyAnswered: false,
      });
      open();
      fireEvent.change(screen.getByRole("textbox", { name: "Weight (kg)" }), {
        target: { value: "999" },
      });
      fireEvent.change(screen.getByRole("textbox", { name: "Height (cm)" }), {
        target: { value: "180" },
      });
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
      expect(loadOnboardingDraft("setup-test", 7)?.bodyAnswered).toBe(false);
      if (way === "restart") {
        cleanup();
        open();
      } else {
        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      }
      expect(screen.getByRole("textbox", { name: "Weight (kg)" })).toHaveValue(
        ""
      );
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
      expect(complete).not.toHaveBeenCalled();
    }
  );
});

/* Priv1 call 1 (owner, 2026-11-21): setup asks for the agreement to store
   health details on its own screen with its own button, before the first
   body question, and the plan is saved with it. Not now says why the plan
   needs these details and offers every way on. Analytics hears that the
   step was reached, and nothing of the answer. */
describe("the agreement to store health details", () => {
  const healthStep = () =>
    screen.getByRole("heading", { name: SETUP.healthDetails });
  /** The chapter the bar marks as this one. */
  const chapterNow = () =>
    within(screen.getByRole("list", { name: "Setup chapters" }))
      .getAllByRole("listitem")
      .find((item) => item.getAttribute("aria-current") === "step")!;
  const toAgreement = () => {
    // A lifter: the sport, aim, week, kit, then the agreement.
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Strength first" }));
    expect(screen.getByRole("button", { name: SETUP.continue })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Get stronger" }));
    fireEvent.click(screen.getByRole("button", { name: SETUP.continue }));
    fireEvent.click(screen.getByRole("button", { name: SETUP.continue }));
    fireEvent.click(screen.getByRole("button", { name: /Full gym/ }));
    fireEvent.click(screen.getByRole("button", { name: /Some experience/ }));
    fireEvent.click(screen.getByRole("button", { name: SETUP.continue }));
  };

  /* Google Analytics hears nothing before this step, whose line says what
     it counts and how to turn it off (owner, 23 November 2026). */
  it("carries the analytics line, and lets analytics run only from here", () => {
    vi.mocked(noteAnalyticsNoticeShown).mockClear();
    open();
    expect(noteAnalyticsNoticeShown).not.toHaveBeenCalled();
    cleanup();
    toAgreement();
    // Beside I agree and not in the words that scroll: under them, it was
    // behind the button until someone scrolled, with analytics already on.
    const foot = within(screen.getByRole("contentinfo"));
    expect(foot.getByText(USAGE_ANALYTICS_NOTICE)).toBeInTheDocument();
    expect(
      foot
        .getByRole("button", { name: USAGE_ANALYTICS_TURN_OFF })
        .compareDocumentPosition(
          foot.getByRole("button", { name: HEALTH_CONSENT_COPY.agree })
        ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(noteAnalyticsNoticeShown).toHaveBeenCalled();
  });

  /* Large text on a small phone: the line and two buttons under it took
     most of the screen, and the agreement was read four lines at a time. */
  it("scrolls as one page where the text is too large for the foot to stay", () => {
    toAgreement();
    const page = () => document.querySelector(".setup-page");
    const words = () => document.querySelector(".setup-scroll");
    expect(page()).toHaveClass("@container");
    expect(words()).toHaveClass("@max-[14em]:overflow-visible");
    // Not now's screen has no foot, and scrolls as every other step does.
    fireEvent.click(
      screen.getByRole("button", { name: HEALTH_CONSENT_COPY.decline })
    );
    expect(page()).not.toHaveClass("@container");
    expect(words()).not.toHaveClass("@max-[14em]:overflow-visible");
  });

  it("asks before the limitations, in its own words, with its own button", () => {
    toAgreement();
    expect(healthStep()).toHaveFocus();
    // About you opens on it: the agreement, the limitations, the numbers.
    expect(
      within(screen.getByRole("banner")).getByText("About you")
    ).toBeVisible();
    expect(chapterNow()).toHaveAccessibleName("About you, step 1 of 3");
    for (const line of [
      HEALTH_CONSENT_COPY.stored,
      HEALTH_CONSENT_COPY.use,
      HEALTH_CONSENT_COPY.withdraw,
    ])
      expect(screen.getByText(line)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: SETUP.continue })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Anything to work around?" })
    ).not.toBeInTheDocument();
    // The policy can be read before agreeing, from the step itself: at the
    // end of a sentence, where a phone still has room for it.
    const policy = screen.getByRole("link", {
      name: HEALTH_CONSENT_COPY.policy,
    });
    expect(policy).toHaveAttribute("href", "/privacy");
    expect(screen.getByText(HEALTH_CONSENT_COPY.use)).toContainElement(policy);
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    expect(
      screen.getByRole("heading", { name: "Anything to work around?" })
    ).toBeInTheDocument();
    expect(chapterNow()).toHaveAccessibleName("About you, step 2 of 3");
    expect(
      loadOnboardingDraft("setup-test", ONBOARDING_MAX_STEP)
    ).toMatchObject({
      step: 4,
      healthConsentVersion: HEALTH_DATA_CONSENT_VERSION,
    });
  });

  it("tells analytics the step was reached, and nothing of the answer", () => {
    toAgreement();
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    const events = vi
      .mocked(track)
      .mock.calls.filter(
        ([, meta]) => (meta as { step?: string } | undefined)?.step === "health"
      );
    // Anchored: the step's view was sent, so an empty list is not why
    // nothing else was.
    expect(events.map(([name]) => name)).toEqual(["onboarding_step_viewed"]);
  });

  it("sends the agreement with the plan", async () => {
    saveOnboardingDraft("setup-test", draft);
    open();
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][0].healthDataConsent).toEqual({
      version: HEALTH_DATA_CONSENT_VERSION,
    });
    // The agreement is the account's, written by the server, never sent
    // as a profile field.
    expect(complete.mock.calls[0][0].profileData).not.toHaveProperty(
      "healthDataConsent"
    );
  });

  /* The line ends in Turn off (owner, 23 November 2026): this phone stops
     at once, and the plan carries the choice to the account. */
  it("Turn off stops analytics on this phone, and the plan carries it to the account", async () => {
    toAgreement();
    expect(usageAnalyticsOnThisDevice()).toBe(true);
    fireEvent.click(
      screen.getByRole("button", { name: USAGE_ANALYTICS_TURN_OFF })
    );
    expect(usageAnalyticsOnThisDevice()).toBe(false);
    expect(screen.getByText(USAGE_ANALYTICS_OFF_NOTICE)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: USAGE_ANALYTICS_TURN_OFF })
    ).not.toBeInTheDocument();
    cleanup();

    saveOnboardingDraft("setup-test", draft);
    open();
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][0].usageAnalytics).toBe(false);
    expect(complete.mock.calls[0][0].profileData).not.toHaveProperty(
      "usageAnalytics"
    );
  });

  it("sends no analytics answer with the plan when it was left on", async () => {
    saveOnboardingDraft("setup-test", draft);
    open();
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][0]).not.toHaveProperty("usageAnalytics");
  });

  it("says somebody's earlier Turn off on this phone, with Settings as the way back", () => {
    localStorage.setItem("tropos.usageAnalytics.off", "1");
    toAgreement();
    expect(screen.getByText(USAGE_ANALYTICS_OFF_NOTICE)).toBeInTheDocument();
  });

  it("says where you are once: the bar, its chapter filling a step at a time", () => {
    toAgreement();
    const fillOf = (item: HTMLElement) =>
      item.querySelector<HTMLElement>("[data-chapter-fill]")!.style.transform;
    const items = within(
      screen.getByRole("list", { name: "Setup chapters" })
    ).getAllByRole("listitem");
    const now = items.indexOf(chapterNow());
    // The chapters before are full, this one a third (step 1 of 3), the
    // rest empty.
    expect(items.slice(0, now).map(fillOf)).toEqual(
      items.slice(0, now).map(() => "scaleX(1)")
    );
    expect(fillOf(items[now])).toMatch(/^scaleX\(0\.3333/);
    expect(items.slice(now + 1).map(fillOf)).toEqual(
      items.slice(now + 1).map(() => "scaleX(0)")
    );
    // No count beside the chapter's name, and no line over the question.
    expect(screen.queryByText(/\d+ ?\/ ?\d+/)).not.toBeInTheDocument();
    expect(screen.queryByText(/in this chapter/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    expect(fillOf(chapterNow())).toMatch(/^scaleX\(0\.6666/);
  });

  it("puts Not now at the foot, under I agree", () => {
    toAgreement();
    const agree = screen.getByRole("button", { name: SETUP.agreeHealth });
    const decline = screen.getByRole("button", {
      name: HEALTH_CONSENT_COPY.decline,
    });
    // In the footer with the yes, not among the agreement's words.
    expect(decline.closest("footer")).toBe(agree.closest("footer"));
    expect(decline.closest("footer")).not.toBeNull();
    expect(
      agree.compareDocumentPosition(decline) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("says why on Not now, and offers going back, deleting the account and signing out", async () => {
    toAgreement();
    fireEvent.click(
      screen.getByRole("button", { name: HEALTH_CONSENT_COPY.decline })
    );
    const declined = screen.getByRole("heading", {
      name: HEALTH_CONSENT_DECLINED_COPY.title,
    });
    expect(declined).toHaveFocus();
    expect(
      screen.getByText(HEALTH_CONSENT_DECLINED_COPY.body)
    ).toBeInTheDocument();
    // Its three ways on are the screen's only buttons: no Back, no I agree.
    expect(
      screen.queryByRole("button", { name: SETUP.agreeHealth })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Back" })
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: HEALTH_CONSENT_DECLINED_COPY.signOut })
    );
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));

    fireEvent.click(
      screen.getByRole("button", { name: HEALTH_CONSENT_DECLINED_COPY.back })
    );
    expect(healthStep()).toHaveFocus();
    expect(
      screen.getByRole("button", { name: SETUP.agreeHealth })
    ).toBeEnabled();

    fireEvent.click(
      screen.getByRole("button", { name: HEALTH_CONSENT_COPY.decline })
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: HEALTH_CONSENT_DECLINED_COPY.deleteAccount,
      })
    );
    expect(screen.getByLabelText("Current route")).toHaveTextContent(
      `/settings/account#${DELETE_ACCOUNT_ANCHOR}`
    );
    // None of it goes to analytics.
    expect(
      vi
        .mocked(track)
        .mock.calls.filter(([name]) => name === "onboarding_step_completed")
        .map(([, meta]) => (meta as { step?: string }).step)
    ).not.toContain("health");
  });

  /* Step numbers are ids, not places: the agreement (8) comes before About
     you (5). A setup left on the agreement, with no year of birth yet (as
     every setup there has), opened on About you's numbers, past the
     question that has to come first. */
  it("reopens a setup left on the agreement on the agreement, before any body question", () => {
    const {
      healthConsentVersion: _agreed,
      bodyAnswered: _body,
      ...before
    } = {
      ...draft,
      bodyAnswered: undefined,
    };
    void _agreed;
    void _body;
    saveOnboardingDraft("setup-test", {
      ...before,
      step: HEALTH_CONSENT_STEP,
      birthYearText: "",
      returnToReview: false,
      trainingActivity: "lifting",
    });
    open();
    expect(healthStep()).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: SETUP.agreeHealth })
    ).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    fireEvent.click(screen.getByRole("button", { name: SETUP.continue }));
    // The numbers are still the person's to give: none is taken as given.
    expect(
      screen.getByRole("heading", { name: "Start with your numbers" })
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: SETUP.weight })).toHaveValue("");
    expect(screen.getByRole("button", { name: SETUP.continue })).toBeDisabled();
  });

  it("takes back a yes given before, when Not now is chosen", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      step: HEALTH_CONSENT_STEP,
      returnToReview: false,
    });
    open();
    expect(healthStep()).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: HEALTH_CONSENT_COPY.decline })
    );
    expect(
      loadOnboardingDraft("setup-test", ONBOARDING_MAX_STEP)
        ?.healthConsentVersion
    ).toBeUndefined();
  });

  it("opens a setup saved past the agreement without it on the agreement, then goes on with its answers", async () => {
    const { healthConsentVersion: _agreed, ...before } = draft;
    void _agreed;
    saveOnboardingDraft("setup-test", { ...before, step: 7 });
    open();
    expect(healthStep()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: SETUP.agreeHealth }));
    // Not straight back to the review: the steps after the agreement come
    // next, their answers kept.
    expect(screen.getByRole("button", { name: "None" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    fireEvent.click(screen.getByRole("button", { name: SETUP.continue }));
    expect(
      screen.getByRole("heading", { name: "Start with your numbers" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: SETUP.continue }));
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][0].healthDataConsent).toEqual({
      version: HEALTH_DATA_CONSENT_VERSION,
    });
  });

  it("shows the server's sentence when it refuses a setup without the agreement", async () => {
    saveOnboardingDraft("setup-test", draft);
    complete.mockRejectedValueOnce(
      Object.assign(
        new Error(
          "failed-precondition: Agree to Tropos storing your health details to finish setting up."
        ),
        { code: "functions/failed-precondition" }
      )
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: SETUP.start }));
    expect(
      await screen.findByText(
        "Agree to Tropos storing your health details to finish setting up."
      )
    ).toBeInTheDocument();
  });
});

/* G1: the activity level came from the lift days alone, so everyone who only
   runs was "light", whether they ran 25 or 80 km a week. */
describe("the daily target counts the running in the plan", () => {
  const runner: OnboardingDraft = {
    ...draft,
    trainingActivity: "running",
    daysPerWeek: 0,
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 6,
    raceDistance: "marathon",
    raceTargetDate: localDateString(addLocalDays(new Date(), 18 * 7)),
    raceEntry: "race",
    runningWeekMinutes: "360",
    runningLongestMinutes: "120",
  };
  const commit = async (answers: OnboardingDraft) => {
    saveOnboardingDraft("setup-test", answers);
    open();
    const target = screen.getByRole("region", { name: "Your daily target" });
    const shown = target.textContent;
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    return { shown, sent: complete.mock.calls[0][0].profileData };
  };

  it("six runs a week and no lifting is not light, and says what it is set for", async () => {
    const { shown, sent } = await commit(runner);
    expect(["moderate", "active", "very_active"]).toContain(sent.activityLevel);
    expect(sent.activityLevelSource).toBe("plan");
    expect(shown).toMatch(/Set for 6 runs a week, about \d+\skm\./);
  });

  it("someone who only lifts keeps the level their lift days gave", async () => {
    const { shown, sent } = await commit({
      ...draft,
      daysPerWeek: 4,
      runFrequency: "none",
    });
    expect(sent.activityLevel).toBe("moderate");
    expect(shown).toContain("Set for 4 lifts a week.");
  });
});

/* Setup wrote `sex: "male"` for every answer but female, "Prefer not to
   say" included, so the BMR read 166 kcal above a woman's and the first
   weights took a man's (rankings spec, 22 November 2026). It now sends
   `sex` only for an answer, and the maths take the midpoint without one. */
describe("sex is stored only when answered", () => {
  const commit = async (gender: OnboardingDraft["gender"]) => {
    saveOnboardingDraft("setup-test", { ...draft, gender });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start my plan" }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const sent = complete.mock.calls[0][0].profileData;
    cleanup();
    complete.mockClear();
    return sent;
  };

  it("sends no `sex` for Prefer not to say, and a target between the two", async () => {
    const none = await commit("unspecified");
    expect(none).not.toHaveProperty("sex");
    expect(none.gender).toBe("unspecified");
    const male = await commit("male");
    const female = await commit("female");
    expect(male.sex).toBe("male");
    expect(female.sex).toBe("female");
    // The BMR's constant is the mean of +5 and −161, so the target sits
    // between, within the rounding of the activity multiplier.
    expect(none.targetCalories).toBeLessThan(male.targetCalories);
    expect(none.targetCalories).toBeGreaterThan(female.targetCalories);
    expect(
      Math.abs(
        none.targetCalories - (male.targetCalories + female.targetCalories) / 2
      )
    ).toBeLessThanOrEqual(1);
  });
});

/* The Terms tell people to "follow the warnings in the app" (the Terms'
   Health section). Setup shows it twice: under the limitation choices, and
   on the review, the one screen a runner and a lifter both reach. */
describe("the exercise warning", () => {
  const follows = (first: Element, then: Element) =>
    Boolean(
      first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING
    );

  it("sits under the limitation choices", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 4, injuries: [] });
    open();
    const warning = screen.getByText(EXERCISE_WARNING);
    expect(
      follows(screen.getByRole("button", { name: "Wrist" }), warning)
    ).toBe(true);
  });

  it.each([
    ["a lifter", {}],
    ["a runner", { primaryGoal: "running", trainingActivity: "running" }],
  ] as const)("is on the review for %s, before Start my plan", (_, more) => {
    saveOnboardingDraft("setup-test", { ...draft, step: 7, ...more });
    open();
    const warning = screen.getByText(EXERCISE_WARNING);
    expect(
      follows(screen.getByRole("region", { name: "Your week" }), warning)
    ).toBe(true);
    expect(
      follows(warning, screen.getByRole("button", { name: "Start my plan" }))
    ).toBe(true);
  });

  it("is not on the steps between", () => {
    saveOnboardingDraft("setup-test", { ...draft, step: 5 });
    open();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByText(EXERCISE_WARNING)).not.toBeInTheDocument();
  });
});

/* DS12 call 3: setup's end reveals the plan. A race plan counts down to its
   race over its season; every other plan opens on its week. Under it, the
   lifting: where the main lifts start and how they climb, in the rules
   sheet's words, never a weight promised for a later week. */
describe("the plan revealed at setup's end", () => {
  it("counts a race plan down over its season, with today's fitness and the leg trim", async () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      primaryGoal: "hypertrophy",
      daysPerWeek: 4,
      experience: "intermediate",
      runMode: "race_prep",
      raceDistance: "half",
      raceTargetDate: localDateString(addLocalDays(new Date(), 16 * 7)),
      recentRaceDistance: "10k",
      recentRaceMinutes: "50",
      recentRaceSeconds: "00",
      recentRaceAge: "last_3_months",
      runningWeekMinutes: "120",
      runningLongestMinutes: "50",
      trainingActivity: "both",
    });
    open();
    expect(
      screen.getByRole("heading", { name: /^\d+ weeks to your half$/ })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Your season" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Your recent 10K puts your half at about .+ today\.$/)
    ).toBeInTheDocument();
    const lifting = screen.getByRole("region", { name: "Your lifting" });
    expect(
      within(lifting).getByText(
        /fewer leg sets a week while your runs build\.$/
      )
    ).toBeInTheDocument();
    expect(
      within(lifting).getByText(/^When every set hits its target/)
    ).toBeInTheDocument();
    expect(within(lifting).getAllByRole("listitem").length).toBeGreaterThan(0);
    // No week is promised a weight.
    expect(screen.queryByText(/by week \d+/i)).toBeNull();
  });

  it("opens a lifter's plan with no race on the week, and draws no season", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      experience: "beginner",
      runFrequency: "none",
      trainingActivity: "lifting",
    });
    open();
    expect(
      screen.getByRole("heading", { name: "Your first week" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("3 lifts, built from your answers.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your season" })).toBeNull();
    // A beginner's plan has no lighter weeks, and the card says nothing of
    // them: "schedules none" needs the rules sheet's heading to read.
    expect(
      within(screen.getByRole("region", { name: "Your lifting" })).queryByText(
        /schedules none/
      )
    ).toBeNull();
  });

  it("says nothing of lifting or a prediction for a runner with no race time", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      daysPerWeek: 0,
      trainingActivity: "running",
      primaryGoal: "running",
    });
    open();
    expect(screen.queryByRole("region", { name: "Your lifting" })).toBeNull();
    expect(screen.queryByText(/^Your recent /)).toBeNull();
  });

  it("hides usual-days selection on freeform running-only and ignores stale trainingDays in buildOnboardingPlan", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      step: 3,
      daysPerWeek: 0,
      trainingActivity: "running",
      primaryGoal: "running",
      runFrequency: "regular",
      runMode: "freeform",
      runConfirmed: true,
      trainingDays: [1],
    });
    open();
    expect(screen.queryByText(USUAL_DAYS_COPY.title)).toBeNull();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();

    const built = planning.buildOnboardingPlan(
      {
        ...draft,
        daysPerWeek: 0,
        runFrequency: "regular",
        runMode: "freeform",
        weeklyRunDays: 3,
        trainingDays: [1],
      },
      "recomp",
      localDateString(new Date())
    );
    expect(built.profileUpdates.weeklyRunDaysTarget).toBe(0);
  });

  /* Coming back to the review opened "Your answers" by itself until the
     word filter had read the name, so a tap in that moment shut it. */
  it("leaves the answers folded while the name is still being checked, and a tap then opens them for good", () => {
    wordFilterLoad.held = true;
    saveOnboardingDraft("setup-test", { ...draft });
    const page = (
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Onboarding />
      </MemoryRouter>
    );
    const { rerender } = render(page);
    const answers = () =>
      screen.getByText("Your answers").closest("details") as HTMLDetailsElement;
    expect(
      screen.getByRole("button", { name: "Start my plan" })
    ).toBeDisabled();
    expect(answers().open).toBe(false);

    fireEvent.click(screen.getByText("Your answers"));
    expect(answers().open).toBe(true);
    wordFilterLoad.held = false;
    rerender(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Onboarding />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: "Start my plan" })).toBeEnabled();
    expect(answers().open).toBe(true);
  });

  it("opens the answers by itself for a name that can't be used", () => {
    saveOnboardingDraft("setup-test", { ...draft, displayName: "" });
    open();
    expect(
      (
        screen
          .getByText("Your answers")
          .closest("details") as HTMLDetailsElement
      ).open
    ).toBe(true);
  });

  it("walks through newly required lifting steps when switching from Running to Both at Review", () => {
    saveOnboardingDraft("setup-test", {
      ...draft,
      step: 7,
      daysPerWeek: 0,
      trainingActivity: "running",
      activityConfirmed: true,
      primaryGoal: "running",
      goalConfirmed: true,
      equipmentConfirmed: false,
      experienceConfirmed: false,
      injuries: [],
    });
    open();
    fireEvent.click(screen.getByText("Your answers"));
    fireEvent.click(screen.getByRole("button", { name: "Edit training" }));

    fireEvent.click(screen.getByRole("radio", { name: "Run + strength" }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    // The goal is required on the sport screen when leaving Running first.
    expect(
      screen.getByRole("radiogroup", { name: "Training goal" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Build muscle" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Stops at Lift sessions per week (step 1) so 4 lift days isn't assumed unread
    const liftDaysGroup = screen.getByRole("radiogroup", {
      name: "Lift sessions per week",
    });
    expect(liftDaysGroup).toBeInTheDocument();
    fireEvent.click(within(liftDaysGroup).getByRole("radio", { name: "3" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Stops at Setup (step 2)
    const fullGym = screen.getByRole("button", { name: /^Full gym/ });
    expect(fullGym).toBeInTheDocument();
    fireEvent.click(fullGym);
    fireEvent.click(screen.getByRole("button", { name: /^New to lifting/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Skips already-answered Running (step 3) and health consent, stops at Limitations (step 4)
    expect(screen.getByText(EXERCISE_WARNING)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${SETUP.noInjuries}`) })
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to review" }));

    // Lands back on Review with Start my plan enabled
    expect(screen.getByRole("button", { name: "Start my plan" })).toBeEnabled();
  });
});
