/**
 * Integration tests for the programState command transaction (packet 18)
 * against the Firestore emulator. Exercises the real read-modify-write path
 * (runProgramCommandTransaction): idempotency receipts, the two-command
 * survival guarantee, the completeWorkoutDay workout effect, and the
 * in-transaction deletion / tombstone gate.
 *
 * Gated on FIRESTORE_EMULATOR_HOST; skips otherwise.
 */

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const admin = require("../../lib/adminSdk");
const programCommands = require("../../lib/programCommands");
const {
  runProgramCommandTransaction,
} = require("../../lib/programCommandTransaction");

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const suite = EMULATOR_HOST ? describe : describe.skip;

const UID = "uid-progcmd-int";
const NOW = Date.parse("2026-07-13T12:00:00Z");
const {
  runMoveSourceSignature,
  runMoveCompletionEvidence,
  runMoveSavedEvidenceRow,
} = require("../../lib/runReschedule");

let db;

beforeAll(() => {
  if (!EMULATOR_HOST) return;
  if (!admin.apps.length) {
    admin.initializeApp({
      projectId: process.env.GCLOUD_PROJECT || "demo-tropos",
    });
  }
  db = admin.firestore();
});

function programRef() {
  return db
    .collection("users")
    .doc(UID)
    .collection("programState")
    .doc("current");
}

function seedState() {
  return {
    goal: "recomp",
    currentPhase: "progression",
    weekNumber: 5,
    splitType: "upper_lower",
    updatedAt: 1000,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    workouts: [
      {
        dayName: "Push",
        dayType: "push",
        completed: false,
        skipped: false,
        exercises: [
          {
            name: "Bench",
            exerciseId: "bench-press",
            instanceId: "inst-a",
            movementCategory: "horizontal_push",
            sets: 3,
            reps: 8,
            weight: 100,
          },
          {
            name: "Row",
            exerciseId: "cable-row",
            instanceId: "inst-b",
            movementCategory: "horizontal_pull",
            sets: 3,
            reps: 10,
            weight: 60,
          },
        ],
      },
      {
        dayName: "Legs",
        dayType: "legs",
        completed: false,
        skipped: false,
        exercises: [
          {
            name: "Squat",
            exerciseId: "front-squat",
            instanceId: "inst-c",
            movementCategory: "knee_dominant",
            sets: 3,
            reps: 5,
            weight: 140,
          },
        ],
      },
    ],
    runDays: [
      {
        id: "run-1",
        dayIndex: 2,
        templateId: "easy_30",
        type: "easy",
        status: "planned",
        completed: false,
      },
    ],
    manualCompletions: {},
  };
}

async function reset(seedProgram = true) {
  await db.recursiveDelete(db.collection("users").doc(UID));
  await db
    .collection("accountDeletionRequests")
    .doc(UID)
    .delete()
    .catch(() => {});
  await db
    .collection("deletedAccounts")
    .doc(UID)
    .delete()
    .catch(() => {});
  if (seedProgram) {
    await programRef().set(seedState());
    await db
      .collection("users")
      .doc(UID)
      .set({ weightKg: 80, timezone: "UTC" });
  }
}

function validate(cmd) {
  return programCommands.assertClientProgramCommand(cmd);
}

const skipPush = () =>
  validate({
    kind: "skipWorkoutDay",
    commandId: "cmd_int_skip_push_0001",
    dayIndex: 0,
    expectedWeekNumber: 5,
    expectedDaySignature: "Push|inst-a|inst-b",
  });

suite("runProgramCommandTransaction — apply + receipt", () => {
  beforeEach(() => reset());

  it("applies a command, writes state + a receipt, duplicate:false", async () => {
    const res = await runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: skipPush(),
      now: NOW,
    });
    expect(res.duplicate).toBe(false);
    expect(res.committedUpdatedAt).toBe(NOW);

    const state = (await programRef().get()).data();
    expect(state.workouts[0].skipped).toBe(true);
    expect(state.updatedAt).toBe(NOW);

    const receipt = await programRef()
      .collection("commandReceipts")
      .doc("cmd_int_skip_push_0001")
      .get();
    expect(receipt.exists).toBe(true);
    expect(receipt.data().kind).toBe("skipWorkoutDay");
  });

  it("is idempotent: replaying the same commandId is a no-op", async () => {
    await runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: skipPush(),
      now: NOW,
    });
    // Corrupt state under the same id to prove the replay does NOT re-apply.
    await programRef().update({ sessionMinutes: 42 });
    const res = await runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: skipPush(),
      now: NOW + 5000,
    });
    expect(res.duplicate).toBe(true);
    const state = (await programRef().get()).data();
    expect(state.sessionMinutes).toBe(42); // untouched by the replay
  });

  // App1 Q24: every plan written before the change carries `fatigueScore`,
  // and some the other retired keys. Each goes, silently, on the next
  // command; the deload neither reads nor writes the score, and the real
  // Admin SDK here refuses an `undefined` it might have written.
  it("takes a command on a plan carrying retired keys, and drops them", async () => {
    await programRef().set({
      ...seedState(),
      fatigueScore: 9,
      plateauResponses: 1,
      templateId: "ppl_4day",
      recoveringMuscles: ["Chest"],
      settings: {
        autoProgression: true,
        smallPlates: false,
        microloading: true,
      },
    });
    for (const [kind, commandId] of [
      ["applyDeloadWeek", "cmd_int_retired_deload"],
      ["revertDeloadWeek", "cmd_int_retired_revert"],
    ]) {
      const res = await runProgramCommandTransaction({
        firestore: db,
        uid: UID,
        command: validate({
          kind,
          commandId,
          expectedWeekNumber: 5,
          // The seeded plan stores no week key: it is held to the number.
          expectedWeekKey: "2026-07-13",
        }),
        now: NOW,
      });
      expect(res.duplicate).toBe(false);
      const state = (await programRef().get()).data();
      for (const key of [
        "fatigueScore",
        "plateauResponses",
        "templateId",
        "recoveringMuscles",
      ]) {
        expect(key in state, `${kind}: ${key}`).toBe(false);
      }
      expect("microloading" in state.settings).toBe(false);
      expect(state.runDays[0].templateId).toBe("easy_30");
    }
    const state = (await programRef().get()).data();
    expect(state.currentPhase).toBe("progression");
    expect(state.workouts).toEqual(seedState().workouts);
  });

  it("two different commands both survive (no last-write-wins clobber)", async () => {
    await runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: validate({
        kind: "transitionRunDay",
        commandId: "cmd_int_run_skip_0001",
        runDayId: "run-1",
        to: "skipped",
      }),
      now: NOW,
    });
    await runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: skipPush(),
      now: NOW + 1000,
    });
    const state = (await programRef().get()).data();
    expect(state.runDays[0].status).toBe("skipped");
    expect(state.workouts[0].skipped).toBe(true);
  });

  it("skipRecoveryEarly commits the profile patch and the plan change TOGETHER", async () => {
    // The reason this writer moved to the boundary. As two client writes
    // (Promise.all([updateProfile, saveProgram])) either could land alone,
    // leaving profile.runMode disagreeing with runPlan.phase. One transaction
    // is the only thing that actually rules that out — the reducer unit tests
    // can only prove the two VALUES are consistent, not that both land.
    const race = { distance: "marathon", targetDate: "2026-03-15" };
    await programRef().update({
      runPlan: {
        mode: "race_prep",
        phase: "recovery",
        recoveryEndDate: "2026-04-01",
        raceGoal: race,
      },
    });
    await db.collection("users").doc(UID).set({
      weightKg: 80,
      timezone: "UTC",
      runMode: "race_prep",
      raceGoal: race,
    });

    await runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: validate({
        kind: "skipRecoveryEarly",
        commandId: "cmd_int_skiprecov_0001",
      }),
      now: NOW,
    });

    const state = (await programRef().get()).data();
    expect(state.runPlan).toBeUndefined();
    expect(state.runDays).toEqual([]);

    const profile = (await db.collection("users").doc(UID).get()).data();
    expect(profile.runMode).toBe("freeform");
    // `raceGoal: null` must actually reach the document. The profile
    // sanitizer DROPS null (cleanObject returns undefined), which is exactly
    // why this effect bypasses it — and why asserting the reducer's return
    // value alone would not have caught a sanitized write path.
    expect(profile.raceGoal).toBeNull();
    // Untouched fields survive the merge.
    expect(profile.weightKg).toBe(80);
  });

  it("skipRecoveryEarly keeps a successor race and stays race_prep", async () => {
    const older = { distance: "marathon", targetDate: "2026-03-15" };
    const newer = { distance: "10k", targetDate: "2026-09-01" };
    await programRef().update({
      runPlan: {
        mode: "race_prep",
        phase: "recovery",
        recoveryEndDate: "2026-04-01",
        raceGoal: older,
      },
    });
    await db
      .collection("users")
      .doc(UID)
      .set({ weightKg: 80, runMode: "race_prep", raceGoal: newer });

    await runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: validate({
        kind: "skipRecoveryEarly",
        commandId: "cmd_int_skiprecov_0002",
      }),
      now: NOW,
    });

    const profile = (await db.collection("users").doc(UID).get()).data();
    expect(profile.runMode).toBe("race_prep");
    expect(profile.raceGoal).toEqual(newer);
    const state = (await programRef().get()).data();
    expect(state.runPlan.mode).toBe("race_prep");
    expect(state.runPlan.phase).toBeUndefined();
  });

  it("completeWorkoutDay writes the programme workout doc with createdAt", async () => {
    await runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: validate({
        kind: "completeWorkoutDay",
        commandId: "cmd_int_complete_0001",
        dayIndex: 0,
        expectedWeekNumber: 5,
        expectedDaySignature: "Push|inst-a|inst-b",
        completion: {
          completionId: "sess_int_0001",
          durationMinutes: 45,
          setLogs: [[{ weight: 100, reps: 8, completed: true }], []],
        },
      }),
      now: NOW,
    });
    const state = (await programRef().get()).data();
    expect(state.workouts[0].completed).toBe(true);

    const workout = await db
      .collection("users")
      .doc(UID)
      .collection("workouts")
      .doc("programme-sess_int_0001")
      .get();
    expect(workout.exists).toBe(true);
    expect(workout.data().source).toBe("programme");
    expect(workout.data().createdAt).toBeTruthy(); // Timestamp injected
    expect(workout.data().totalCalories).toBeGreaterThan(0);
  });
});

suite("workspace run-move review — authoritative freshness", () => {
  const RUN = {
    id: "run-reviewed",
    dayIndex: 2,
    date: "2026-07-14",
    weekKey: "2026-07-13",
    templateId: "long_15k",
    type: "long",
    status: "planned",
    completed: false,
  };
  const commandId = "cmd_reviewed_move_0001";
  const saved = {
    date: "2026-07-14",
    completedAt: admin.firestore.Timestamp.fromMillis(NOW),
    distance: 1000,
    duration: 600,
    avgPace: 600,
    activityType: "freerun",
  };
  const row = runMoveSavedEvidenceRow("saved-example", saved, (ms) =>
    new Date(ms).toISOString().slice(0, 10)
  );
  const command = (evidence = [], timeZone) =>
    validate({
      kind: "moveRunDay",
      commandId,
      runDayId: RUN.id,
      targetDayIndex: 6,
      ...(timeZone ? { timeZone } : {}),
      expected: {
        sourceSignature: runMoveSourceSignature(RUN),
        todayKey: "2026-07-13",
        completionEvidence: runMoveCompletionEvidence([RUN], evidence),
      },
    });
  const execute = (cmd, now = NOW) =>
    runProgramCommandTransaction({
      firestore: db,
      uid: UID,
      command: cmd,
      now,
    });

  beforeEach(async () => {
    await reset();
    await programRef().update({ runDays: [RUN] });
  });

  it("moves the reviewed instance, writes its receipt and preserves unrelated state", async () => {
    const before = (await programRef().get()).data();
    await execute(command());
    const after = (await programRef().get()).data();
    expect(after.runDays[0]).toMatchObject({
      id: RUN.id,
      templateId: RUN.templateId,
      date: "2026-07-18",
      movedFromDate: "2026-07-14",
    });
    expect(after.workouts).toEqual(before.workouts);
    expect(
      (await db.collection("users").doc(UID).get()).data().weekSchedule
    ).toBeUndefined();
    expect(
      (await programRef().collection("commandReceipts").doc(commandId).get())
        .exists
    ).toBe(true);
  });

  it("rejects a newly arrived saved activity without writing a receipt or moving the run", async () => {
    const reviewed = command();
    await db
      .collection("users")
      .doc(UID)
      .collection("runs")
      .doc("saved-example")
      .set(saved);
    await expect(execute(reviewed)).rejects.toThrow(/activities changed/i);
    expect((await programRef().get()).data().runDays[0].date).toBe(RUN.date);
    expect(
      (await programRef().collection("commandReceipts").doc(commandId).get())
        .exists
    ).toBe(false);
  });

  it("allows unchanged reviewed unrelated activity, rather than permanently blocking that date", async () => {
    // A 1km free run does not complete this planned 15km run. The server
    // checks that the UI's claim evidence is still current, not a new claim engine.
    await db
      .collection("users")
      .doc(UID)
      .collection("runs")
      .doc("saved-example")
      .set(saved);
    await execute(command([row]));
    expect((await programRef().get()).data().runDays[0].date).toBe(
      "2026-07-18"
    );
  });

  it("rejects corrections and manual completions arriving after review", async () => {
    const ref = db
      .collection("users")
      .doc(UID)
      .collection("runs")
      .doc("saved-example");
    await ref.set(saved);
    const reviewed = command([row]);
    await ref.update({ distance: 12000 });
    await expect(execute(reviewed)).rejects.toThrow(/activities changed/i);
    await ref.delete();
    await programRef().update({
      manualCompletions: { [RUN.id]: { completedAt: NOW } },
    });
    await expect(execute(command())).rejects.toThrow(/no longer be moved/i);
  });

  it("rejects a stale prescription/date and a stale local review day", async () => {
    await programRef().update({
      runDays: [{ ...RUN, userOverride: "easy_30" }],
    });
    await expect(execute(command())).rejects.toThrow(/plan changed/i);
    await programRef().update({ runDays: [RUN] });
    // The app sends the device's zone, and in it a review from the day
    // before is stale. (An older app sends none; it is allowed a day either
    // side, since its saved zone may lag.)
    await expect(execute(command([], "UTC"), NOW + 86400000)).rejects.toThrow(
      /day changed/i
    );
  });

  it("an idempotent replay returns before evidence changes can reject an already-applied move", async () => {
    const reviewed = command();
    await execute(reviewed);
    await db
      .collection("users")
      .doc(UID)
      .collection("runs")
      .doc("saved-example")
      .set(saved);
    expect((await execute(reviewed)).duplicate).toBe(true);
    expect((await programRef().get()).data().runDays[0].date).toBe(
      "2026-07-18"
    );
  });
});

suite("runProgramCommandTransaction — deletion gates + preconditions", () => {
  beforeEach(() => reset());

  it("rejects when an account deletion is active; no state/receipt write", async () => {
    await db
      .collection("accountDeletionRequests")
      .doc(UID)
      .set({ status: "running" });
    await expect(
      runProgramCommandTransaction({
        firestore: db,
        uid: UID,
        command: skipPush(),
        now: NOW,
      })
    ).rejects.toThrow();
    const state = (await programRef().get()).data();
    expect(state.workouts[0].skipped).toBe(false); // unchanged
    const receipt = await programRef()
      .collection("commandReceipts")
      .doc("cmd_int_skip_push_0001")
      .get();
    expect(receipt.exists).toBe(false);
  });

  it("rejects when a live tombstone exists; no write", async () => {
    await db.collection("deletedAccounts").doc(UID).set({ uid: UID }); // no expiresAt = live
    await expect(
      runProgramCommandTransaction({
        firestore: db,
        uid: UID,
        command: skipPush(),
        now: NOW,
      })
    ).rejects.toThrow();
    const receipt = await programRef()
      .collection("commandReceipts")
      .doc("cmd_int_skip_push_0001")
      .get();
    expect(receipt.exists).toBe(false);
  });

  it("rejects failed-precondition when the programState doc is absent", async () => {
    await reset(false); // no programState seeded
    await expect(
      runProgramCommandTransaction({
        firestore: db,
        uid: UID,
        command: skipPush(),
        now: NOW,
      })
    ).rejects.toThrow(/not ready/i);
  });

  it("rejects a stale day signature; no write", async () => {
    await expect(
      runProgramCommandTransaction({
        firestore: db,
        uid: UID,
        command: validate({
          kind: "skipWorkoutDay",
          commandId: "cmd_int_stale_0001",
          dayIndex: 0,
          expectedWeekNumber: 5,
          expectedDaySignature: "Push|inst-a", // wrong (missing inst-b)
        }),
        now: NOW,
      })
    ).rejects.toThrow();
    const state = (await programRef().get()).data();
    expect(state.workouts[0].skipped).toBe(false);
  });
});
