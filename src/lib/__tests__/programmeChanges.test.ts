import { describe, it, expect } from "vitest";
import {
  computeProgrammeChanges,
  programmePreservationNote,
  type ProgrammeSnapshot,
  levelSetsOfferNote,
  levelSetsWithFocusNote,
} from "../programmeChanges";

describe("programmePreservationNote (D5 — Pgm5 made visible)", () => {
  it("content edit (no lift-days change) reassures workouts are kept, names the week", () => {
    const note = programmePreservationNote({
      liftDaysChanged: false,
      weekNumber: 6,
    });
    expect(note).toMatch(/keep your current workouts/);
    expect(note).toMatch(/Week 6/);
    expect(note).toMatch(/logged sessions stay/);
  });

  it("lift-days change names the skeleton reset AND the preserved history", () => {
    const note = programmePreservationNote({
      liftDaysChanged: true,
      weekNumber: 3,
    });
    expect(note).toMatch(/rebuilds your weekly structure/);
    expect(note).toMatch(/reset to the new plan/);
    expect(note).toMatch(/Week 3, your history, and logged sessions are kept/);
  });

  it("says the sets are refitted when the session length changes (Lift4 (5))", () => {
    const note = programmePreservationNote({
      liftDaysChanged: false,
      weekNumber: 2,
      sessionMinutesTo: 45,
    });
    expect(note).toMatch(/sets are refitted to sessions of about 45 minutes/);
    expect(note).toMatch(/keep your current workouts/);
    expect(
      programmePreservationNote({
        liftDaysChanged: false,
        sessionMinutesTo: 75,
      })
    ).toMatch(/about 75 minutes or more/);
  });

  it("says the main lifts change when the level does (Lift4 (12))", () => {
    const note = programmePreservationNote({
      liftDaysChanged: false,
      weekNumber: 4,
      levelChanged: true,
    });
    expect(note).toMatch(
      /Your main lifts take the targets for your new level\./
    );
    expect(note).toMatch(/keep your current workouts/);
    expect(
      programmePreservationNote({ liftDaysChanged: false, weekNumber: 4 })
    ).not.toMatch(/main lifts/);
  });

  it("falls back to 'Your current week' when weekNumber is missing/zero", () => {
    expect(programmePreservationNote({ liftDaysChanged: false })).toMatch(
      /Your current week/
    );
    expect(
      programmePreservationNote({ liftDaysChanged: true, weekNumber: 0 })
    ).toMatch(/Your current week/);
  });
});

const base: ProgrammeSnapshot = {
  primaryGoal: "hypertrophy",
  nutritionPhase: "recomp",
  experience: "intermediate",
  liftDays: 3,
  preferredSplit: "auto",
  equipment: "full_gym",
  injuries: [],
  runMode: "freeform",
  weeklyRunDays: 2,
  raceDistance: "10k",
  raceTargetDate: "",
  runVolume: "standard",
  runDifficulty: "standard",
};

describe("computeProgrammeChanges", () => {
  it("returns [] when nothing changed (drives the dirty=false state)", () => {
    expect(computeProgrammeChanges(base, { ...base })).toEqual([]);
  });

  it("reports a session length change, the longest as 75+", () => {
    expect(
      computeProgrammeChanges(
        { ...base, sessionMinutes: 60 },
        { ...base, sessionMinutes: 75 }
      )
    ).toEqual([{ label: "Session length", from: "60 min", to: "75+ min" }]);
    expect(
      computeProgrammeChanges(
        { ...base, sessionMinutes: 45 },
        { ...base, sessionMinutes: 45 }
      )
    ).toEqual([]);
  });

  it("reports a barbell and a rack, beside a home gym's kit (Lift4 (11))", () => {
    const home = { ...base, equipment: "home_gym" };
    expect(
      computeProgrammeChanges(
        { ...home, barbellAtHome: false },
        { ...home, barbellAtHome: true }
      )
    ).toEqual([{ label: "A barbell and a rack", from: "No", to: "Yes" }]);
    // A full gym has barbells either way.
    expect(
      computeProgrammeChanges(
        { ...base, barbellAtHome: false },
        { ...base, barbellAtHome: true }
      )
    ).toEqual([]);
    // With no equipment there is no barbell to have: the answer kept from
    // a home gym isn't a change the plan makes.
    const none = { ...base, equipment: "no_equipment" };
    expect(
      computeProgrammeChanges(
        { ...none, barbellAtHome: false },
        { ...none, barbellAtHome: true }
      )
    ).toEqual([]);
  });

  it("reports a pull-up bar within a home setup, not across setups", () => {
    const minimal = { ...base, equipment: "minimal" };
    expect(
      computeProgrammeChanges(
        { ...minimal, pullUpBar: true },
        { ...minimal, pullUpBar: false }
      )
    ).toEqual([{ label: "A pull-up bar", from: "Yes", to: "No" }]);
    // A setup chosen anew starts its own answer: the setup is the change.
    expect(
      computeProgrammeChanges(
        { ...base, equipment: "home_gym", pullUpBar: true },
        { ...minimal, pullUpBar: false }
      ).map((c) => c.label)
    ).toEqual(["Equipment"]);
  });

  it("names the no-equipment setup", () => {
    expect(
      computeProgrammeChanges(
        { ...base, equipment: "minimal" },
        { ...base, equipment: "no_equipment" }
      )
    ).toEqual([{ label: "Equipment", from: "Minimal", to: "No equipment" }]);
  });

  it("reports lift-day and nutrition changes with readable labels", () => {
    const changes = computeProgrammeChanges(base, {
      ...base,
      liftDays: 4,
      nutritionPhase: "cut",
    });
    expect(changes).toEqual([
      { label: "Nutrition phase", from: "Recomp", to: "Cutting" },
      { label: "Lift days", from: "3", to: "4" },
    ]);
  });

  it("shows the picked split label, not the resolved value (auto stays 'No preference')", () => {
    const changes = computeProgrammeChanges(base, {
      ...base,
      preferredSplit: "upper_lower",
    });
    expect(changes).toEqual([
      { label: "Preferred split", from: "No preference", to: "Upper / Lower" },
    ]);
  });

  // ── Gating: must mirror the engine's dirty predicate exactly ──────────────

  it("ignores run-day changes while freeform (phantom-change guard)", () => {
    const changes = computeProgrammeChanges(base, {
      ...base,
      runMode: "freeform",
      weeklyRunDays: 5,
    });
    expect(changes).toEqual([]);
  });

  it("reports run-day changes once outside freeform", () => {
    const saved = { ...base, runMode: "race_prep", weeklyRunDays: 2 };
    const changes = computeProgrammeChanges(saved, {
      ...saved,
      weeklyRunDays: 4,
    });
    expect(changes).toEqual([{ label: "Run days", from: "2", to: "4" }]);
  });

  it("ignores race distance/date drift unless in race_prep", () => {
    const changes = computeProgrammeChanges(base, {
      ...base,
      runMode: "freeform",
      raceDistance: "marathon",
      raceTargetDate: "2026-09-01",
    });
    expect(changes).toEqual([]);
  });

  it("surfaces a freeform → race_prep switch with its race fields", () => {
    const changes = computeProgrammeChanges(base, {
      ...base,
      runMode: "race_prep",
      raceDistance: "marathon",
      raceTargetDate: "2026-09-01",
    });
    expect(changes).toEqual([
      { label: "Running", from: "Just log runs", to: "Race prep" },
      { label: "Race distance", from: "10K", to: "Marathon" },
      { label: "Race date", from: "Not set", to: "1 Sep 2026" },
    ]);
  });

  it("ignores tuning-knob drift while freeform (Pgm6 phantom-change guard)", () => {
    const changes = computeProgrammeChanges(base, {
      ...base,
      runVolume: "bigger",
      runDifficulty: "harder",
    });
    expect(changes).toEqual([]);
  });

  it("reports tuning-knob changes in race_prep with readable labels (Pgm6)", () => {
    const saved = {
      ...base,
      runMode: "race_prep",
      raceTargetDate: "2026-09-01",
    };
    const changes = computeProgrammeChanges(saved, {
      ...saved,
      runVolume: "lighter",
      runDifficulty: "gentler",
    });
    expect(changes).toEqual([
      { label: "Long-run volume", from: "Standard", to: "Lighter" },
      { label: "Intensity", from: "Standard", to: "Gentler" },
    ]);
  });

  it("formats race dates by parts (no UTC off-by-one)", () => {
    const saved = {
      ...base,
      runMode: "race_prep",
      raceTargetDate: "2026-01-31",
    };
    const changes = computeProgrammeChanges(saved, {
      ...saved,
      raceTargetDate: "2026-12-01",
    });
    expect(changes).toEqual([
      { label: "Race date", from: "31 Jan 2026", to: "1 Dec 2026" },
    ]);
  });

  // ── Injuries: order-insensitive array compare + readable join ─────────────

  it("treats injuries as a set (reorder is not a change)", () => {
    const saved = { ...base, injuries: ["shoulder", "knee"] };
    const changes = computeProgrammeChanges(saved, {
      ...saved,
      injuries: ["knee", "shoulder"],
    });
    expect(changes).toEqual([]);
  });

  it("joins injury labels and renders an empty/none list as 'None'", () => {
    const saved = { ...base, injuries: ["lower_back", "shoulder"] };
    const changes = computeProgrammeChanges(saved, {
      ...saved,
      injuries: ["none"],
    });
    expect(changes).toEqual([
      { label: "Injuries", from: "Lower back, Shoulder", to: "None" },
    ]);
  });

  it("degrades gracefully on an unmapped enum value", () => {
    const changes = computeProgrammeChanges(base, {
      ...base,
      nutritionPhase: "keto_experiment",
    });
    expect(changes).toEqual([
      { label: "Nutrition phase", from: "Recomp", to: "keto_experiment" },
    ]);
  });
});

describe("levelSetsOfferNote (Eng1 call 6)", () => {
  it("says what updating does and what stays, in the person's numbers", () => {
    expect(
      levelSetsOfferNote({ raised: 4, sets: 3, minutes: 60, weekNumber: 5 })
    ).toBe(
      "Your main lifts take the targets for your new level. Update 4 supporting lifts to 3 sets, fitted to your 60 min sessions, or keep their sets. Week 5, your exercises, weights and history stay."
    );
    expect(levelSetsOfferNote({ raised: 1, sets: 3, minutes: 45 })).toMatch(
      /^Your main lifts .* Update 1 supporting lift to 3 sets, fitted to your 45 min sessions, or keep their sets\. Your current week, /
    );
  });

  it("adds a sentence to the focus change's update", () => {
    expect(levelSetsWithFocusNote({ raised: 2, sets: 3 })).toBe(
      " Updating also takes 2 supporting lifts to 3 sets for your new level."
    );
  });
});
