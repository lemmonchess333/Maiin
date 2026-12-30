// @vitest-environment jsdom — needs DOM/storage APIs; the rest of this directory runs in the fast node environment (audit batch 2).
/**
 * D-2 onboarding draft persistence (frontend-design-principles-2026-07).
 *
 * The save → load round-trip IS the simulated remount: Onboarding.tsx seeds
 * every useState initial from loadOnboardingDraft, so "load returns exactly
 * what was saved" is the property that guarantees a killed app resumes at
 * the same step with the same answers.
 *
 * Also pins the safety rails: uid scoping (PR #820 shared-device lesson),
 * strict whole-draft rejection on any invalid field, version + TTL expiry,
 * and clear-on-complete.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  saveOnboardingDraft,
  loadOnboardingDraft,
  clearOnboardingDraft,
  saveSignedOutDraft,
  loadSignedOutDraft,
  clearSignedOutDraft,
  adoptSignedOutDraft,
  isValidDraft,
  DRAFT_SESSION_MINUTES,
  DRAFT_VERSION,
  DRAFT_TTL_MS,
  HEALTH_CONSENT_STEP,
  ONBOARDING_MAX_STEP,
  ONBOARDING_STEP_IDS,
  type OnboardingDraft,
} from "../onboardingDraft";
import { SESSION_MINUTES_OPTIONS } from "@/features/program/sessionFit";
import {
  SIGNED_OUT_DRAFT_KEY,
  SIGNED_OUT_DRAFT_TTL_MS,
  SIGNED_OUT_OWNER,
} from "../signedOutDraft";

const MAX_STEP = ONBOARDING_MAX_STEP; // what Onboarding.tsx loads with

const UID_A = "user-aaa";
const UID_B = "user-bbb";
const keyFor = (uid: string) => `tropos.onboarding.draft.${uid}`;

function makeDraft(over: Partial<OnboardingDraft> = {}): OnboardingDraft {
  return {
    step: 4,
    primaryGoal: "strength",
    daysPerWeek: 3,
    equipment: "home_gym",
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 3,
    raceDistance: "half",
    raceTargetDate: "2026-10-04",
    injuries: ["knee", "none"],
    gender: "female",
    birthYearText: "1988",
    heightCm: 168,
    weightKg: 62,
    heightUnit: "cm",
    weightUnit: "kg",
    trainingWhy: "Run a race",
    experience: "beginner",
    ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe("round-trip (the simulated remount)", () => {
  it("load returns exactly what was saved — step and every answer", () => {
    const draft = makeDraft();
    saveOnboardingDraft(UID_A, draft);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(draft);
  });

  it("a later save overwrites the earlier one (write-per-step semantics)", () => {
    saveOnboardingDraft(UID_A, makeDraft({ step: 1 }));
    saveOnboardingDraft(UID_A, makeDraft({ step: 2, primaryGoal: "fat_loss" }));
    const restored = loadOnboardingDraft(UID_A, MAX_STEP);
    expect(restored?.step).toBe(2);
    expect(restored?.primaryGoal).toBe("fat_loss");
  });

  it("no draft → null (fresh start)", () => {
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toBeNull();
  });

  it("empty uid never reads or writes", () => {
    saveOnboardingDraft("", makeDraft());
    expect(localStorage.length).toBe(0);
    expect(loadOnboardingDraft("", MAX_STEP)).toBeNull();
  });
});

describe("uid scoping (shared-device isolation)", () => {
  it("account B never sees account A's draft, and A's stays intact", () => {
    const draft = makeDraft();
    saveOnboardingDraft(UID_A, draft);
    expect(loadOnboardingDraft(UID_B, MAX_STEP)).toBeNull();
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(draft);
  });

  it("an envelope whose inner uid doesn't match the key is rejected", () => {
    saveOnboardingDraft(UID_A, makeDraft());
    // Simulate a tampered/miscopied blob: A's envelope under B's key.
    localStorage.setItem(keyFor(UID_B), localStorage.getItem(keyFor(UID_A))!);
    expect(loadOnboardingDraft(UID_B, MAX_STEP)).toBeNull();
  });
});

describe("expiry and versioning", () => {
  it("drops a draft past the 14-day TTL (and removes the blob)", () => {
    saveOnboardingDraft(UID_A, makeDraft());
    const envelope = JSON.parse(localStorage.getItem(keyFor(UID_A))!);
    envelope.savedAt = Date.now() - DRAFT_TTL_MS - 1000;
    localStorage.setItem(keyFor(UID_A), JSON.stringify(envelope));
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toBeNull();
    expect(localStorage.getItem(keyFor(UID_A))).toBeNull();
  });

  it("keeps a draft within the TTL", () => {
    saveOnboardingDraft(UID_A, makeDraft());
    const envelope = JSON.parse(localStorage.getItem(keyFor(UID_A))!);
    envelope.savedAt = Date.now() - (DRAFT_TTL_MS - 60_000);
    localStorage.setItem(keyFor(UID_A), JSON.stringify(envelope));
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).not.toBeNull();
  });

  it("drops a draft from a different schema version", () => {
    saveOnboardingDraft(UID_A, makeDraft());
    const envelope = JSON.parse(localStorage.getItem(keyFor(UID_A))!);
    envelope.v = DRAFT_VERSION + 1;
    localStorage.setItem(keyFor(UID_A), JSON.stringify(envelope));
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toBeNull();
  });

  it("drops unparseable JSON (and removes the blob)", () => {
    localStorage.setItem(keyFor(UID_A), "{not json");
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toBeNull();
    expect(localStorage.getItem(keyFor(UID_A))).toBeNull();
  });
});

/* App1 (Q57): the year of birth replaced the age range. A draft saved
   before then, with an age range and no year, still resumes. */
describe("the year of birth that replaced the age range", () => {
  it("keeps a year as typed, and part-typed", () => {
    for (const birthYearText of ["", "19", "2010"]) {
      saveOnboardingDraft(UID_A, makeDraft({ birthYearText }));
      expect(loadOnboardingDraft(UID_A, MAX_STEP)).toMatchObject({
        birthYearText,
      });
    }
  });
});

describe("strict validation — any bad field rejects the whole draft", () => {
  const rejects = (over: Record<string, unknown>) => {
    saveOnboardingDraft(UID_A, {
      ...makeDraft(),
      ...over,
    } as unknown as OnboardingDraft);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toBeNull();
  };

  it("out-of-vocabulary enums", () => {
    rejects({ primaryGoal: "become-a-wizard" });
    rejects({ equipment: "spaceship" });
    rejects({ gender: 42 });
    rejects({ runMode: "structured-race" });
    // The retired structured mode (App1 Q25): no setup offers it.
    rejects({ runMode: "structured" });
    rejects({ raceDistance: "ultra" });
    rejects({ distanceUnit: "miles" });
  });

  it("a year of birth that is not up to four digits", () => {
    rejects({ birthYearText: "19880" });
    rejects({ birthYearText: "19a8" });
    rejects({ birthYearText: 1988 });
  });

  it("step out of range / non-integer", () => {
    rejects({ step: MAX_STEP + 1 });
    rejects({ step: -1 });
    rejects({ step: 2.5 });
  });

  it("body metrics outside plausible bounds", () => {
    rejects({ heightCm: 20 });
    rejects({ weightKg: 5000 });
    rejects({ weightKg: Number.NaN });
  });

  it("malformed injuries list", () => {
    rejects({ injuries: "knee" });
    rejects({ injuries: [1, 2] });
  });

  it("missing field", () => {
    const draft = makeDraft() as unknown as Record<string, unknown>;
    delete draft.trainingWhy;
    saveOnboardingDraft(UID_A, draft as unknown as OnboardingDraft);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toBeNull();
  });

  it("rejects an unknown experience level", () => {
    // Added 2026-07-28 with the field itself. The vocabulary is what the
    // Settings editor and the engine's complexity gate both key on, so a
    // value outside it must reject the draft rather than reach either.
    expect(
      isValidDraft(
        makeDraft({ experience: "novice" as OnboardingDraft["experience"] }),
        7
      )
    ).toBe(false);
  });

  it("isValidDraft accepts the boundary values the UI can actually produce", () => {
    expect(isValidDraft(makeDraft({ step: 0 }), MAX_STEP)).toBe(true);
    expect(isValidDraft(makeDraft({ step: MAX_STEP }), MAX_STEP)).toBe(true);
    expect(
      isValidDraft(makeDraft({ heightCm: 100, weightKg: 30 }), MAX_STEP)
    ).toBe(true);
    expect(
      isValidDraft(makeDraft({ heightCm: 250, weightKg: 250 }), MAX_STEP)
    ).toBe(true);
    expect(isValidDraft(makeDraft({ weeklyRunDays: 0 }), MAX_STEP)).toBe(true);
    expect(isValidDraft(makeDraft({ weeklyRunDays: 7 }), MAX_STEP)).toBe(true);
    expect(isValidDraft(makeDraft({ injuries: [] }), MAX_STEP)).toBe(true);
  });
});

describe("clear-on-complete", () => {
  it("removes the draft for that uid only", () => {
    saveOnboardingDraft(UID_A, makeDraft());
    saveOnboardingDraft(UID_B, makeDraft({ step: 1 }));
    clearOnboardingDraft(UID_A);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toBeNull();
    expect(loadOnboardingDraft(UID_B, MAX_STEP)).not.toBeNull();
  });
});

describe("chapter redesign metadata", () => {
  it("retains old v2 drafts and round-trips explicit choices and review edits", () => {
    const legacy = makeDraft({ step: 6 });
    saveOnboardingDraft(UID_A, legacy);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(legacy);
    const revised = makeDraft({
      step: 3,
      goalConfirmed: true,
      runConfirmed: false,
      returnToReview: true,
      weightDisplayUnit: "st",
      displayName: "My training name",
    });
    saveOnboardingDraft(UID_A, revised);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(revised);
  });
  it("rejects malformed additive metadata instead of treating it as confirmation", () => {
    expect(
      isValidDraft({ ...makeDraft(), goalConfirmed: "true" }, MAX_STEP)
    ).toBe(false);
    expect(
      isValidDraft({ ...makeDraft(), weightDisplayUnit: "oz" }, MAX_STEP)
    ).toBe(false);
  });
});

describe("session length (Lift4 (5))", () => {
  it("offers the time fit's own lengths", () => {
    expect([...DRAFT_SESSION_MINUTES]).toEqual([...SESSION_MINUTES_OPTIONS]);
  });

  it("round-trips an answer and rejects one the days step never offers", () => {
    const answered = makeDraft({ sessionMinutes: 45 });
    saveOnboardingDraft(UID_A, answered);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(answered);
    expect(
      isValidDraft(
        { ...makeDraft(), sessionMinutes: 50 } as unknown as OnboardingDraft,
        MAX_STEP
      )
    ).toBe(false);
  });
});

describe("what do you have? (Lift4 (11))", () => {
  it("round-trips the barbell and the small plates, and rejects anything but yes or no", () => {
    const answered = makeDraft({ barbellAtHome: true, smallPlates: true });
    saveOnboardingDraft(UID_A, answered);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(answered);
    expect(
      isValidDraft(
        { ...makeDraft(), barbellAtHome: "yes" } as unknown as OnboardingDraft,
        MAX_STEP
      )
    ).toBe(false);
  });
});

describe("the legs while the runs build (Lift4 (10))", () => {
  it("round-trips the answer, and rejects anything but yes or no", () => {
    const answered = makeDraft({ raceLegTrim: false });
    saveOnboardingDraft(UID_A, answered);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(answered);
    expect(
      isValidDraft(
        { ...makeDraft(), raceLegTrim: 1 } as unknown as OnboardingDraft,
        MAX_STEP
      )
    ).toBe(false);
  });
});

describe("the days that suit them (Eng1 call 2)", () => {
  it("round-trips the days, and rejects anything but weekdays", () => {
    const answered = makeDraft({ trainingDays: [1, 3, 5] });
    saveOnboardingDraft(UID_A, answered);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(answered);
    for (const bad of [[7], [1.5], ["mon"], "1,3", [0, 1, 2, 3, 4, 5, 6, 0]]) {
      expect(
        isValidDraft(
          { ...makeDraft(), trainingDays: bad } as unknown as OnboardingDraft,
          MAX_STEP
        ),
        JSON.stringify(bad)
      ).toBe(false);
    }
  });
});

describe("a race chosen from the list", () => {
  it("round-trips the race's Space and name, and rejects anything else", () => {
    const answered = makeDraft({
      raceEntry: "race",
      raceEventSpaceId: "london-marathon",
      raceEventName: "London Marathon",
    });
    saveOnboardingDraft(UID_A, answered);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(answered);
    for (const bad of [
      { raceEventSpaceId: 7 },
      { raceEventName: null },
      { raceEventName: "x".repeat(61) },
    ])
      expect(
        isValidDraft(
          { ...makeDraft(), ...bad } as unknown as OnboardingDraft,
          MAX_STEP
        )
      ).toBe(false);
  });
});

describe("a recent race (adaptive paces §10.2)", () => {
  it("round-trips the distance and the time as typed, and rejects others", () => {
    const answered = makeDraft({
      recentRaceDistance: "10k",
      recentRaceMinutes: "48",
      recentRaceSeconds: "",
      recentRaceAge: "3_to_12_months",
    });
    saveOnboardingDraft(UID_A, answered);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(answered);
    // C1: a half and a marathon too, with their hours.
    for (const recentRaceDistance of ["half", "marathon"] as const) {
      const long = makeDraft({
        recentRaceDistance,
        recentRaceHours: "2",
        recentRaceMinutes: "35",
      });
      saveOnboardingDraft(UID_A, long);
      expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(long);
    }
    for (const bad of [
      { recentRaceDistance: "50k" },
      { recentRaceHours: 2 },
      { recentRaceMinutes: 48 },
      { recentRaceSeconds: null },
      { recentRaceAge: "yesterday" },
    ]) {
      expect(
        isValidDraft(
          { ...makeDraft(), ...bad } as unknown as OnboardingDraft,
          MAX_STEP
        )
      ).toBe(false);
    }
  });
});

describe("activity choices", () => {
  it("round-trips running-only and remembers lifting choices for switching back", () => {
    const draft = makeDraft({
      daysPerWeek: 0,
      trainingActivity: "running",
      liftDaysPreference: 5,
    });
    saveOnboardingDraft(UID_A, draft);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(draft);
  });
  it("rejects invalid activity or lift preference metadata", () => {
    expect(
      isValidDraft({ ...makeDraft(), trainingActivity: "swimming" }, MAX_STEP)
    ).toBe(false);
    expect(
      isValidDraft({ ...makeDraft(), liftDaysPreference: 0 }, MAX_STEP)
    ).toBe(false);
  });
});

describe("optional nutrition answers", () => {
  it.each([0.25, 0.5, 0.75] as const)(
    "round-trips the goal and %s kg weekly pace",
    (paceKgPerWeek) => {
      const draft = makeDraft({ goalWeightText: "70.5", paceKgPerWeek });
      saveOnboardingDraft(UID_A, draft);
      expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(draft);
    }
  );

  it("keeps a partial or invalid goal answer so it can be corrected after reload", () => {
    const draft = makeDraft({ goalWeightText: "70abc", paceKgPerWeek: 0.25 });
    saveOnboardingDraft(UID_A, draft);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(draft);
  });

  it("keeps older drafts without the optional goal or pace", () => {
    expect(isValidDraft(makeDraft(), MAX_STEP)).toBe(true);
  });

  it.each([
    { goalWeightText: 70 },
    { paceKgPerWeek: "0.5" },
    { paceKgPerWeek: 1 },
    { paceKgPerWeek: NaN },
  ])("rejects malformed optional nutrition metadata: %j", (updates) => {
    expect(isValidDraft({ ...makeDraft(), ...updates }, MAX_STEP)).toBe(false);
  });
});

/* Priv1 call 1: the agreement to store health details is its own step,
   numbered after every older one so their stored numbers and analytics ids
   hold, and the draft keeps the version agreed to until the plan is saved. */
describe("the health-details agreement", () => {
  it("adds its step without renumbering the others", () => {
    expect(ONBOARDING_STEP_IDS.slice(0, 8)).toEqual([
      "goal",
      "days",
      "equipment",
      "run",
      "injuries",
      "about",
      "preview",
      "confirm",
    ]);
    expect(ONBOARDING_STEP_IDS[HEALTH_CONSENT_STEP]).toBe("health");
    // DS12 call 2: the sport, asked first, numbered last for the same
    // reason, so a draft saved before it resumes where it was.
    expect(ONBOARDING_STEP_IDS[HEALTH_CONSENT_STEP + 1]).toBe("sport");
    // The race or the ongoing plan, numbered last again.
    expect(ONBOARDING_STEP_IDS[HEALTH_CONSENT_STEP + 2]).toBe("run_plan");
    expect(MAX_STEP).toBe(HEALTH_CONSENT_STEP + 2);
  });

  it("resumes on the agreement's own step", () => {
    const draft = makeDraft({ step: HEALTH_CONSENT_STEP });
    saveOnboardingDraft(UID_A, draft);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(draft);
  });

  it("round-trips the version agreed to, and rejects anything but a whole version", () => {
    const agreed = makeDraft({ healthConsentVersion: 1 });
    saveOnboardingDraft(UID_A, agreed);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(agreed);
    for (const bad of [true, "1", 0, 1.5, null])
      expect(
        isValidDraft(
          {
            ...makeDraft(),
            healthConsentVersion: bad,
          } as unknown as OnboardingDraft,
          MAX_STEP
        )
      ).toBe(false);
  });
});

/* A6: setup is answered before there is an account. Its answers wait on
   the phone under one key, survive a kill and a cold start (the round trip
   is the remount, as above), and move to the account Save your plan makes. */
describe("setup answered signed out (A6)", () => {
  const SIGNED_OUT_KEY = "tropos.onboarding.draft.signedOut";

  it("survives the app being closed: load returns what was saved", () => {
    const d = makeDraft({ step: 7, healthConsentVersion: 1 });
    saveSignedOutDraft(d);
    expect(loadSignedOutDraft(MAX_STEP)).toEqual(d);
    // A cold start reads the same storage again.
    expect(loadSignedOutDraft(MAX_STEP)).toEqual(d);
  });

  it("is not an account's draft, and an account's is not it", () => {
    saveSignedOutDraft(makeDraft({ step: 2 }));
    saveOnboardingDraft(UID_A, makeDraft({ step: 5 }));
    expect(loadOnboardingDraft(UID_B, MAX_STEP)).toBeNull();
    expect(loadSignedOutDraft(MAX_STEP)?.step).toBe(2);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)?.step).toBe(5);
    // An account's envelope written under the signed-out key is refused.
    localStorage.setItem(SIGNED_OUT_KEY, localStorage.getItem(keyFor(UID_A))!);
    expect(loadSignedOutDraft(MAX_STEP)).toBeNull();
    expect(localStorage.getItem(SIGNED_OUT_KEY)).toBeNull();
  });

  it("moves to the new account, leaving nothing on the phone's key", () => {
    const d = makeDraft({ step: 7, healthConsentVersion: 1 });
    saveSignedOutDraft(d);
    expect(adoptSignedOutDraft(UID_A, MAX_STEP)).toEqual(d);
    expect(loadOnboardingDraft(UID_A, MAX_STEP)).toEqual(d);
    expect(localStorage.getItem(SIGNED_OUT_KEY)).toBeNull();
    // Twice is the same as once (React draws a first render twice in
    // development).
    expect(adoptSignedOutDraft(UID_A, MAX_STEP)).toEqual(d);
  });

  it("over an older draft of the same account, the newer answers win", () => {
    saveOnboardingDraft(UID_A, makeDraft({ step: 1 }));
    saveSignedOutDraft(makeDraft({ step: 7 }));
    expect(adoptSignedOutDraft(UID_A, MAX_STEP)?.step).toBe(7);
  });

  it("with nothing waiting, the account keeps its own draft", () => {
    saveOnboardingDraft(UID_A, makeDraft({ step: 3 }));
    expect(adoptSignedOutDraft(UID_A, MAX_STEP)?.step).toBe(3);
  });

  it("lasts two days, not an account's 14, and clears", () => {
    saveSignedOutDraft(makeDraft());
    const raw = JSON.parse(localStorage.getItem(SIGNED_OUT_KEY)!);
    raw.savedAt = Date.now() - (SIGNED_OUT_DRAFT_TTL_MS - 60_000);
    localStorage.setItem(SIGNED_OUT_KEY, JSON.stringify(raw));
    expect(loadSignedOutDraft(MAX_STEP)).not.toBeNull();
    raw.savedAt = Date.now() - SIGNED_OUT_DRAFT_TTL_MS - 1;
    localStorage.setItem(SIGNED_OUT_KEY, JSON.stringify(raw));
    expect(loadSignedOutDraft(MAX_STEP)).toBeNull();
    saveSignedOutDraft(makeDraft());
    clearSignedOutDraft();
    expect(loadSignedOutDraft(MAX_STEP)).toBeNull();
  });
});

/* The e2e rig plants a signed-out draft at the review the way the app
   stores one (`e2e/helpers/auth.ts`, openSaveYourPlan), from the constants
   of `signedOutDraft.ts`: this holds that form to what the app reads. */
describe("a signed-out draft planted as the e2e rig plants it", () => {
  it("loads", () => {
    const d = makeDraft({ step: 7 });
    localStorage.setItem(
      SIGNED_OUT_DRAFT_KEY,
      JSON.stringify({
        v: DRAFT_VERSION,
        uid: SIGNED_OUT_OWNER,
        savedAt: Date.now(),
        draft: d,
      })
    );
    expect(loadSignedOutDraft(MAX_STEP)).toEqual(d);
  });
});
