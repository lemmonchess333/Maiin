import {
  raceEventPlanDistance,
  raceSpaceDefs,
} from "./src/features/spaces/spaceDefs";
import { VALID_RACE_DISTANCE } from "./src/features/program/programTypes";
import { COACH_VOICES } from "./src/lib/coachVoice";
import { HEALTH_DATA_CONSENT_VERSION } from "./src/lib/healthConsent";
/**
 * users/{uid} profile writes, against the real rules engine.
 *
 * `profileFieldRegistry.test.ts` pins the field LISTS equal to each other.
 * This pins what those lists MEAN: that the document the app actually sends
 * is accepted, and that the fields a client must never write are refused.
 *
 * The distinction matters because list-equality can be perfectly satisfied
 * while the app is broken — for a year the registry, rules and sanitiser all
 * agreed with each other, and none of them agreed with `createDefaultProfile`,
 * which emits `timezone: null` on every signup. `create` gates with
 * `hasOnly()`, so that one unlisted key rejects the WHOLE document rather
 * than dropping the field.
 *
 * Run: `npm run test:rules`. Skipped when FIRESTORE_EMULATOR_HOST is unset,
 * so a plain `npm test` still passes — and a hard failure when CI sets
 * REQUIRE_FIRESTORE_EMULATOR=1, so the skip can never quietly become the
 * normal case on a deployment branch. Same guard as firestore.rules.test.ts.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  deleteField,
  doc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { readFileSync } from "node:fs";
import {
  PROFILE_FIELD_REGISTRY,
  CLIENT_WRITABLE_PROFILE_FIELDS,
} from "./src/lib/profileFieldRegistry";

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (process.env.REQUIRE_FIRESTORE_EMULATOR === "1" && !EMULATOR_HOST) {
  throw new Error(
    "FIRESTORE_EMULATOR_HOST is required when REQUIRE_FIRESTORE_EMULATOR=1. " +
      "Start the Firestore emulator before running this test."
  );
}
const suite = EMULATOR_HOST ? describe : describe.skip;

let env: RulesTestEnvironment;

beforeAll(async () => {
  if (!EMULATOR_HOST) return;
  env = await initializeTestEnvironment({
    projectId: "demo-tropos",
    firestore: {
      rules: readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env?.clearFirestore();
});

/**
 * The exact document `writeNewProfileDocs` sends at signup — kept in step
 * with `createDefaultProfile` in src/lib/auth.tsx. `createdAt` is a
 * serverTimestamp there; a literal stands in, since the rule checks keys.
 */
function signupProfile(uid: string) {
  return {
    uid,
    displayName: "",
    photoURL: null,
    athleteType: "Lifter",
    weightKg: 70,
    heightCm: 170,
    weeklyWorkoutsTarget: 4,
    weeklyMealsTarget: 10,
    preferredWeightUnit: "kg",
    preferredHeightUnit: "cm",
    darkMode: true,
    hideWeightNumber: false,
    timezone: null,
    onboardingComplete: false,
    trialExpiresAt: null,
    subscriptionTier: "free",
    program: { goal: "recomp", currentPhase: "base" },
    createdAt: new Date(),
  };
}

/**
 * What a build from before App1 Q24 sends at sign-up: the same document
 * with the fields that release retired. The rules allowed them so such a
 * build could still make an account, until Compat1 (19 December 2026).
 */
function olderBuildSignupProfile(uid: string) {
  return {
    ...signupProfile(uid),
    email: "m@example.com",
    currentStreak: 0,
    longestStreak: 0,
    lastLogDate: null,
    adjustCaloriesForTraining: true,
    program: { goal: "recomp", startWeight: 70, currentPhase: "base" },
  };
}

async function seedProfile(uid: string) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `users/${uid}`), signupProfile(uid));
  });
}

suite("users/{uid} create", () => {
  it("accepts the document signup actually sends", async () => {
    // Regression: `timezone` was in this payload but not in the allow-list,
    // so the create was rejected outright.
    const db = env.authenticatedContext("u1").firestore();
    await assertSucceeds(setDoc(doc(db, "users/u1"), signupProfile("u1")));
  });

  it("refuses an older build's sign-up, which carries retired fields (Compat1)", async () => {
    const db = env.authenticatedContext("u1-old").firestore();
    await assertFails(
      setDoc(doc(db, "users/u1-old"), olderBuildSignupProfile("u1-old"))
    );
  });

  it("rejects a create carrying an unlisted key", async () => {
    const db = env.authenticatedContext("u2").firestore();
    await assertFails(
      setDoc(doc(db, "users/u2"), {
        ...signupProfile("u2"),
        somethingNobodyAllowListed: 1,
      })
    );
  });
});

suite("users/{uid} update — the client-writable surface", () => {
  it("accepts the Settings → Privacy AI-analysis toggle", async () => {
    // Regression: in the UserProfile type, wired to a real toggle, absent
    // from the allow-list — so it always failed with permission-denied.
    await seedProfile("u3");
    const db = env.authenticatedContext("u3").firestore();
    await assertSucceeds(
      setDoc(doc(db, "users/u3"), { aiAnalysisEnabled: false }, { merge: true })
    );
  });

  it("accepts the boot timezone capture", async () => {
    // Regression: fire-and-forget behind `.catch(logger.warn)`, so its
    // rejection was invisible — leaving `timezone` null for every user, which
    // the streak-nudge CF reads as "skip, no overnight pings".
    await seedProfile("u4");
    const db = env.authenticatedContext("u4").firestore();
    await assertSucceeds(
      setDoc(
        doc(db, "users/u4"),
        { timezone: "Europe/London" },
        { merge: true }
      )
    );
  });
});

/* App1 (grill Q57): the year of birth Settings → Profile writes. A whole
   year from this year less 120 to this year less 18 (Biz1 call 4; 16
   before it), and at New Year the year a person's own time zone is in: the
   next one's young end on 31 December, the last one's old end on 1 January
   (bodyMetrics.cross.test.ts runs the rule on every day of a year). The
   years come from the clock the rules read. */
suite("users/{uid} update — the year of birth", () => {
  const now = new Date();
  const year = now.getUTCFullYear();
  const day = now.toISOString().slice(5, 10);
  const youngest = year - (day === "12-31" ? 17 : 18);
  const oldest = year - (day === "01-01" ? 121 : 120);
  async function write(uid: string, birthYear: unknown) {
    await seedProfile(uid);
    const db = env.authenticatedContext(uid).firestore();
    return setDoc(doc(db, `users/${uid}`), { birthYear }, { merge: true });
  }

  it.each([
    ["thirty years back", year - 30],
    ["the youngest the day allows", youngest],
    ["the oldest the day allows", oldest],
  ])("accepts %s", async (_case, birthYear) => {
    await assertSucceeds(write(`by-ok-${birthYear}`, birthYear));
  });

  it.each([
    ["a year younger than the day allows", youngest + 1],
    ["a year older than the day allows", oldest - 1],
    ["a year as text", String(year - 30)],
    ["a fraction", year - 30.5],
  ])("refuses %s", async (_case, birthYear) => {
    await assertFails(write(`by-no-${String(birthYear)}`, birthYear));
  });
});

/* Priv1 call 1: the agreement to store health details. An account set up
   before setup asked agrees on its next open, and that write is the one
   shape a client may store: { at: the server's time, version: 1 or 2 }. Setup's
   agreement is written by completeOnboarding with the Admin SDK, so no
   sign-up carries one, and no update may backdate, downgrade or remove it. */
suite("users/{uid}, the health-details agreement", () => {
  async function agree(uid: string, consent: unknown) {
    await seedProfile(uid);
    const db = env.authenticatedContext(uid).firestore();
    return updateDoc(doc(db, `users/${uid}`), { healthDataConsent: consent });
  }

  it("accepts the gate's agreement, dated by the server", async () => {
    await assertSucceeds(
      agree("hc-ok", {
        at: serverTimestamp(),
        version: HEALTH_DATA_CONSENT_VERSION,
      })
    );
  });

  it("accepts agreeing again over an earlier wording", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/hc-again"), {
        ...signupProfile("hc-again"),
        healthDataConsent: { at: Timestamp.now(), version: 1 },
      });
    });
    const db = env.authenticatedContext("hc-again").firestore();
    await assertSucceeds(
      updateDoc(doc(db, "users/hc-again"), {
        healthDataConsent: {
          at: serverTimestamp(),
          version: HEALTH_DATA_CONSENT_VERSION,
        },
      })
    );
  });

  it("lets build 38 finish the v1 gate but never replace an explicit v2 answer", async () => {
    const uid = "hc-two-phones";
    await seedProfile(uid);
    const older = env.authenticatedContext(uid).firestore();
    const newer = env.authenticatedContext(uid).firestore();
    const oldProfile = doc(older, "users", uid);
    const newProfile = doc(newer, "users", uid);
    const answer = (version: number) => ({
      healthDataConsent: { at: serverTimestamp(), version },
    });
    await assertSucceeds(updateDoc(oldProfile, answer(1)));
    await assertSucceeds(updateDoc(oldProfile, answer(1)));
    await assertSucceeds(updateDoc(newProfile, { timezone: "Europe/London" }));
    expect(
      (await getDocFromServer(newProfile)).data()?.healthDataConsent.version
    ).toBe(1);
    const plan = doc(older, "users", uid, "programState", "current");
    const week = { runPlan: { comingBack: { daysOff: 15 } }, runsOff: [] };
    await assertSucceeds(setDoc(plan, week));
    await assertSucceeds(updateDoc(plan, { weekKey: "2026-12-28" }));
    const pause = { kind: "ill", since: "2026-12-27", askedWeek: "2026-12-21" };
    await assertFails(updateDoc(plan, { "runPlan.pause": pause }));
    const agree = writeBatch(newer);
    agree.update(newProfile, answer(2));
    agree.update(doc(newer, "users", uid, "programState", "current"), {
      "runPlan.pause": pause,
    });
    await assertSucceeds(agree.commit());
    await assertFails(updateDoc(oldProfile, answer(1)));
    await assertFails(setDoc(plan, week));
    await assertSucceeds(updateDoc(oldProfile, { timezone: "Europe/Paris" }));
    expect(
      (await getDocFromServer(oldProfile)).data()?.healthDataConsent.version
    ).toBe(2);
    expect((await getDocFromServer(plan)).data()?.runPlan.pause).toEqual(pause);
  });

  it("keeps recovery information out of v1 plans on create and update", async () => {
    const uid = "hc-recovery";
    await seedProfile(uid);
    const db = env.authenticatedContext(uid).firestore();
    const owner = doc(db, "users", uid);
    const plan = doc(db, "users", uid, "programState", "current");
    const sensitive = [
      { runPlan: { pause: { kind: "ill", since: "2026-12-26" } } },
      { runsOff: [{ from: "2026-12-26", until: "2026-12-28", lifts: true }] },
      { runPlan: { comingBack: { pausedFrom: "2026-12-26" } } },
      { runPlan: { comingBack: { fromPain: true } } },
    ];
    await assertFails(setDoc(plan, sensitive[0]));
    await assertSucceeds(
      updateDoc(owner, {
        healthDataConsent: { at: serverTimestamp(), version: 1 },
      })
    );
    for (const data of sensitive) await assertFails(setDoc(plan, data));
    await assertSucceeds(setDoc(plan, { runPlan: {} }));
    for (const data of sensitive) await assertFails(setDoc(plan, data));
    await assertSucceeds(
      updateDoc(owner, {
        healthDataConsent: { at: serverTimestamp(), version: 2 },
      })
    );
    for (const data of [...sensitive].reverse())
      await assertSucceeds(setDoc(plan, data, { merge: true }));
    await assertSucceeds(
      updateDoc(plan, {
        "runPlan.pause": deleteField(),
        planTransitionAt: serverTimestamp(),
      })
    );
    await assertFails(setDoc(plan, { runPlan: {} }));
    await assertFails(updateDoc(plan, { runsOff: [] }));
    await assertSucceeds(updateDoc(plan, { weekKey: "2026-12-28" }));
  });

  it("lets another field change beside a stored agreement", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/hc-beside"), {
        ...signupProfile("hc-beside"),
        healthDataConsent: {
          at: Timestamp.now(),
          version: HEALTH_DATA_CONSENT_VERSION,
        },
      });
    });
    const db = env.authenticatedContext("hc-beside").firestore();
    await assertSucceeds(
      updateDoc(doc(db, "users/hc-beside"), { timezone: "Europe/London" })
    );
  });

  it.each([
    [
      "a date of the device's choosing",
      { at: new Date(2020, 0, 1), version: HEALTH_DATA_CONSENT_VERSION },
    ],
    [
      "a stored timestamp",
      { at: Timestamp.fromMillis(0), version: HEALTH_DATA_CONSENT_VERSION },
    ],
    [
      "a later wording",
      { at: "SERVER", version: HEALTH_DATA_CONSENT_VERSION + 1 },
    ],
    ["an unknown older wording", { at: "SERVER", version: 0 }],
    ["a backdated v1 answer", { at: Timestamp.fromMillis(0), version: 1 }],
    [
      "a version as text",
      { at: "SERVER", version: String(HEALTH_DATA_CONSENT_VERSION) },
    ],
    [
      "a fractional version",
      { at: "SERVER", version: HEALTH_DATA_CONSENT_VERSION + 0.5 },
    ],
    ["no time", { version: HEALTH_DATA_CONSENT_VERSION }],
    ["no version", { at: "SERVER" }],
    [
      "anything beside it",
      { at: "SERVER", version: HEALTH_DATA_CONSENT_VERSION, scope: "all" },
    ],
    ["a bare yes", true],
    ["null", null],
  ])("refuses %s", async (_case, consent) => {
    const written =
      consent &&
      typeof consent === "object" &&
      "at" in consent &&
      consent.at === "SERVER"
        ? { ...consent, at: serverTimestamp() }
        : consent;
    await assertFails(
      agree(`hc-no-${String(_case).replace(/\W+/g, "-")}`, written)
    );
  });

  it("refuses taking an agreement away", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/hc-remove"), {
        ...signupProfile("hc-remove"),
        healthDataConsent: {
          at: Timestamp.now(),
          version: HEALTH_DATA_CONSENT_VERSION,
        },
      });
    });
    const db = env.authenticatedContext("hc-remove").firestore();
    await assertFails(
      updateDoc(doc(db, "users/hc-remove"), {
        healthDataConsent: deleteField(),
      })
    );
  });

  it("refuses a sign-up that carries one", async () => {
    const db = env.authenticatedContext("hc-create").firestore();
    await assertFails(
      setDoc(doc(db, "users/hc-create"), {
        ...signupProfile("hc-create"),
        healthDataConsent: {
          at: serverTimestamp(),
          version: HEALTH_DATA_CONSENT_VERSION,
        },
      })
    );
  });

  it("refuses anyone but the account's owner", async () => {
    await seedProfile("hc-owner");
    const db = env.authenticatedContext("someone-else").firestore();
    await assertFails(
      updateDoc(doc(db, "users/hc-owner"), {
        healthDataConsent: {
          at: serverTimestamp(),
          version: HEALTH_DATA_CONSENT_VERSION,
        },
      })
    );
  });
});

/* Who the coach is: one of COACH_VOICES, or nothing yet. */
suite("users/{uid} update: the coach's voice", () => {
  async function write(uid: string, coachVoice: unknown) {
    await seedProfile(uid);
    const db = env.authenticatedContext(uid).firestore();
    return setDoc(doc(db, `users/${uid}`), { coachVoice }, { merge: true });
  }

  it.each([...COACH_VOICES, null])("accepts %s", async (coachVoice) => {
    await assertSucceeds(write(`cv-ok-${coachVoice}`, coachVoice));
  });

  it.each([
    ["a voice there is not", "lottie"],
    ["a boolean", true],
    ["a map", { id: "bright" }],
  ])("refuses %s", async (_case, coachVoice) => {
    await assertFails(write(`cv-no-${typeof coachVoice}`, coachVoice));
  });

  it("refuses another account's choice", async () => {
    await seedProfile("cv-owner");
    const db = env.authenticatedContext("cv-other").firestore();
    await assertFails(
      setDoc(doc(db, "users/cv-owner"), { coachVoice: "warm" }, { merge: true })
    );
  });

  it("refuses a sign-up that carries a voice there is not", async () => {
    const db = env.authenticatedContext("cv-signup").firestore();
    await assertFails(
      setDoc(doc(db, "users/cv-signup"), {
        ...signupProfile("cv-signup"),
        coachVoice: "robot",
      })
    );
  });
});

/* Whether the coach speaks in a workout: yes, no, or not asked. */
suite("users/{uid} update: the coach in workouts", () => {
  async function write(uid: string, liftCues: unknown) {
    await seedProfile(uid);
    const db = env.authenticatedContext(uid).firestore();
    return setDoc(doc(db, `users/${uid}`), { liftCues }, { merge: true });
  }

  it("accepts an answer and refuses anything else", async () => {
    await assertSucceeds(write("lc-yes", true));
    await assertSucceeds(write("lc-no", false));
    await assertFails(write("lc-words", "on"));
    await assertFails(write("lc-null", null));
  });
});

/* Priv1 call 2: Settings → Social & privacy → Share usage analytics. The
   account keeps false when Google Analytics is off, and takes only a
   boolean, from its own account. */
suite("users/{uid} update: Share usage analytics", () => {
  async function write(uid: string, usageAnalytics: unknown) {
    await seedProfile(uid);
    const db = env.authenticatedContext(uid).firestore();
    return setDoc(doc(db, `users/${uid}`), { usageAnalytics }, { merge: true });
  }

  it.each([
    ["off", false],
    ["on", true],
    ["cleared (null, read as on)", null],
  ])("accepts %s", async (_case, usageAnalytics) => {
    await assertSucceeds(
      write(`ua-ok-${String(usageAnalytics)}`, usageAnalytics)
    );
  });

  it.each([
    ["a word", "off"],
    ["a number", 0],
    ["a map", { enabled: false }],
  ])("refuses %s", async (_case, usageAnalytics) => {
    await assertFails(write(`ua-no-${typeof usageAnalytics}`, usageAnalytics));
  });

  it("refuses another account's answer", async () => {
    await seedProfile("ua-owner");
    const db = env.authenticatedContext("ua-other").firestore();
    await assertFails(
      setDoc(
        doc(db, "users/ua-owner"),
        { usageAnalytics: false },
        { merge: true }
      )
    );
  });

  it("accepts a sign-up that carries off", async () => {
    const db = env.authenticatedContext("ua-signup-off").firestore();
    await assertSucceeds(
      setDoc(doc(db, "users/ua-signup-off"), {
        ...signupProfile("ua-signup-off"),
        usageAnalytics: false,
      })
    );
  });

  it("refuses a sign-up that carries anything but a boolean", async () => {
    const db = env.authenticatedContext("ua-signup").firestore();
    await assertFails(
      setDoc(doc(db, "users/ua-signup"), {
        ...signupProfile("ua-signup"),
        usageAnalytics: "off",
      })
    );
  });
});

suite("users/{uid} update — fields a client must never write", () => {
  const serverOnly = PROFILE_FIELD_REGISTRY.filter((e) => e.serverOnly);

  it("has server-only fields to check (guards a vacuous pass)", () => {
    expect(serverOnly.length).toBeGreaterThan(0);
    expect(serverOnly.map((e) => e.field)).toContain("hasUsedTrial");
  });

  for (const entry of serverOnly) {
    it(`refuses a client write of \`${entry.field}\``, async () => {
      // `hasUsedTrial` is the sharp one: a client that could write `false`
      // grants itself another free trial, so this must stay unlisted rather
      // than listed-and-guarded.
      const uid = `so-${entry.field}`;
      await seedProfile(uid);
      const db = env.authenticatedContext(uid).firestore();
      await assertFails(
        setDoc(
          doc(db, `users/${uid}`),
          { [entry.field]: false },
          { merge: true }
        )
      );
    });
  }

  it("refuses a client write of a server-guarded billing field", async () => {
    await seedProfile("u5");
    const db = env.authenticatedContext("u5").firestore();
    await assertFails(
      setDoc(doc(db, "users/u5"), { subscriptionTier: "pro" }, { merge: true })
    );
  });
});

suite("users/{uid} update — retired allow-list entries", () => {
  /**
   * Fields removed from allowedUserFields() on 2026-07-25. Three were the
   * names of SUBCOLLECTIONS or a settings doc, never fields on the profile
   * document; four had no reader or writer anywhere. Allow-listing them only
   * widened what a client could write to `users/{uid}`.
   *
   * Pinned as a test rather than trusted to the list edit: the point of the
   * change is that these writes are now REFUSED, and only the engine can say
   * so.
   */
  const RETIRED = [
    ["shoes", "users/{uid}/shoes is a subcollection"],
    ["privacyZones", "users/{uid}/privacyZones is a subcollection"],
    ["mealReminders", "users/{uid}/settings/mealReminders is its own doc"],
    ["stepGoal", "no reader or writer"],
    ["phaseMode", "no reader or writer"],
    ["trainingPhase", "no reader or writer"],
    ["stallPopupCooldowns", "no reader or writer"],
  ];

  for (const [field, why] of RETIRED) {
    it(`refuses \`${field}\` on the profile document (${why})`, async () => {
      const uid = `rt-${field.toLowerCase()}`;
      await seedProfile(uid);
      const db = env.authenticatedContext(uid).firestore();
      await assertFails(
        setDoc(doc(db, `users/${uid}`), { [field]: null }, { merge: true })
      );
    });
  }

  it("the subcollections themselves are still writable", async () => {
    // Removing the profile-field entry must not touch the real storage —
    // `users/{uid}/shoes` is governed by its own match block.
    const uid = "rt-subcoll";
    await seedProfile(uid);
    const db = env.authenticatedContext(uid).firestore();
    await assertSucceeds(
      setDoc(doc(db, `users/${uid}/shoes/s1`), { name: "Pegasus" })
    );
  });
});

suite("registry ↔ engine", () => {
  it("every client-writable field is genuinely accepted by the engine", async () => {
    // The list test proves the registry and the rules TEXT agree. This proves
    // the engine agrees too — catching a field allow-listed but then blocked
    // by one of the extra predicates (`subscriptionFieldsUnchanged` and
    // friends), which reading the two lists side by side would never show.
    const skip = new Set([
      // Server-guarded: allow-listed, then held immutable on purpose. Covered
      // by the refusal test above.
      ...PROFILE_FIELD_REGISTRY.filter((e) => e.serverGuarded).map(
        (e) => e.field
      ),
    ]);
    // One seeded document, one merge per field — reseeding per field costs an
    // extra round trip each and pushes this past the default timeout when the
    // rules suites share an emulator.
    await seedProfile("sweep");
    const db = env.authenticatedContext("sweep").firestore();
    const rejected: string[] = [];
    // A field whose rule takes one exact shape and refuses null is admitted
    // with that shape; the question stays admission.
    const admittedAs: Record<string, unknown> = {
      healthDataConsent: {
        at: serverTimestamp(),
        version: HEALTH_DATA_CONSENT_VERSION,
      },
      liftCues: true,
    };
    for (const field of CLIENT_WRITABLE_PROFILE_FIELDS) {
      if (skip.has(field)) continue;
      try {
        // `null` clears every field predicate the rules apply; the question
        // here is admission, not value validation.
        await setDoc(
          doc(db, "users/sweep"),
          { [field]: field in admittedAs ? admittedAs[field] : null },
          { merge: true }
        );
      } catch {
        rejected.push(field);
      }
    }
    expect(
      rejected,
      `Allow-listed but refused by the engine — some other rule predicate is ` +
        `blocking these, so the registry over-promises what a client can write.`
    ).toEqual([]);
  }, 60_000);
});

/**
 * users/{uid}/public/profile — the cross-user-readable projection.
 *
 * A DIFFERENT document from `users/{uid}` above, and a more exposed one:
 * `allow read: if request.auth != null`, so every signed-in user can read
 * every other user's copy. The rules carry three value gates on it, and
 * until now the only tests touching this path asserted that a badgeSummary
 * write SUCCEEDS — nothing exercised a rejection.
 *
 * That gap is why these exist. The backlog listed the uid gate as a manual
 * "from the client SDK, attempt…" check, which is precisely a rules test:
 * the emulator runs here, and a security rule nothing executes is a comment.
 */
suite("users/{uid}/public/profile — the uid identity gate", () => {
  const ME = "pub-me";
  const VICTIM = "pub-victim";

  function publicProfile(over: Record<string, unknown> = {}) {
    return { displayName: "Me", athleteType: "Lifter", ...over };
  }

  it("refuses a body uid that names ANOTHER user", async () => {
    // The impersonation the rule's own comment describes: any consumer
    // trusting the body's `uid` over the grandparent doc id would attribute
    // this profile to the victim.
    const db = env.authenticatedContext(ME).firestore();
    await assertFails(
      setDoc(
        doc(db, `users/${ME}/public/profile`),
        publicProfile({ uid: VICTIM, displayName: "Victim" }),
        { merge: true }
      )
    );
  });

  it("accepts the same write with the OWNER's uid", async () => {
    // Guards the test above against passing for the wrong reason — if the
    // whole write shape were rejected, the rejection would prove nothing
    // about the uid gate specifically.
    const db = env.authenticatedContext(ME).firestore();
    await assertSucceeds(
      setDoc(
        doc(db, `users/${ME}/public/profile`),
        publicProfile({ uid: ME }),
        { merge: true }
      )
    );
  });

  it("accepts the same write with NO uid field at all", async () => {
    // Field-absent is explicitly allowed; the gate is on the value, not on
    // the field's presence.
    const db = env.authenticatedContext(ME).firestore();
    await assertSucceeds(
      setDoc(doc(db, `users/${ME}/public/profile`), publicProfile(), {
        merge: true,
      })
    );
  });

  it("creates a public profile from the photo fields alone", async () => {
    // A photo saved before any other public field: the upload writes these
    // two with a merge set, which is a create when no profile exists yet.
    const db = env.authenticatedContext(ME).firestore();
    await assertSucceeds(
      setDoc(
        doc(db, `users/${ME}/public/profile`),
        {
          photoURL: `https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/profile-photos%2F${ME}%2Fp.jpg`,
          photoStoragePath: `profile-photos/${ME}/p.jpg`,
        },
        { merge: true }
      )
    );
  });

  it("refuses another user writing your public profile at all", async () => {
    const db = env.authenticatedContext(VICTIM).firestore();
    await assertFails(
      setDoc(doc(db, `users/${ME}/public/profile`), publicProfile(), {
        merge: true,
      })
    );
  });
});

/**
 * The figures other people read on a profile (survey item 18): the joined
 * date and the two streaks. The owner's device writes them, so the rules
 * bound their shape rather than their truth. The badge summary is the
 * server's (App1 Q33): its suite is below, beside medalSummary's.
 */
suite(
  "users/{uid}/public/profile — the joined date, streaks and badges",
  () => {
    const ME = "pub-figures";
    const ref = () =>
      doc(
        env.authenticatedContext(ME).firestore(),
        `users/${ME}/public/profile`
      );

    it("takes the server's time for the joined date, never a backdated one", async () => {
      await assertFails(
        setDoc(ref(), {
          uid: ME,
          displayName: "Me",
          createdAt: Timestamp.fromDate(new Date("2020-01-01")),
        })
      );
      await assertSucceeds(
        setDoc(ref(), {
          uid: ME,
          displayName: "Me",
          createdAt: serverTimestamp(),
        })
      );
    });

    it("keeps the joined date: a write may leave it, not move it", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `users/${ME}/public/profile`), {
          uid: ME,
          createdAt: Timestamp.fromDate(new Date("2026-03-01")),
        });
      });
      await assertSucceeds(
        setDoc(ref(), { currentStreak: 4 }, { merge: true })
      );
      await assertFails(
        updateDoc(ref(), {
          createdAt: Timestamp.fromDate(new Date("2021-01-01")),
        })
      );
    });

    it("holds a streak to whole days within a century", async () => {
      for (const bad of ["12", -1, 2.5, 40000, { days: 3 }]) {
        await assertFails(
          setDoc(ref(), { currentStreak: bad }, { merge: true })
        );
        await assertFails(
          setDoc(ref(), { longestStreak: bad }, { merge: true })
        );
      }
      await assertSucceeds(
        setDoc(
          ref(),
          { uid: ME, currentStreak: 12, longestStreak: 30 },
          { merge: true }
        )
      );
    });

    it("lets a profile holding an odd stored streak write its other fields", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `users/${ME}/public/profile`), {
          uid: ME,
          currentStreak: 2.5,
        });
      });
      await assertSucceeds(
        setDoc(ref(), { displayName: "Sam" }, { merge: true })
      );
    });

    /* Every search result and profile view downloads this document, and
       athleteType had no bound: one account could park most of a megabyte
       in it for every reader. The sanitizer's bound, 30 characters. */
    it("holds athleteType to a short string, as the sanitizer does", async () => {
      for (const ok of ["Lifter", "Runner", "Hybrid", null]) {
        await assertSucceeds(
          setDoc(ref(), { athleteType: ok }, { merge: true })
        );
      }
      for (const bad of ["x".repeat(31), "x".repeat(5000), 42, { a: 1 }]) {
        await assertFails(setDoc(ref(), { athleteType: bad }, { merge: true }));
      }
    });

    it("lets a profile holding an oversized stored athleteType write its other fields", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `users/${ME}/public/profile`), {
          uid: ME,
          athleteType: "x".repeat(100),
        });
      });
      await assertSucceeds(
        setDoc(ref(), { displayName: "Sam" }, { merge: true })
      );
    });

    it("lets a profile holding an oversized stored badge summary write its other fields", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `users/${ME}/public/profile`), {
          uid: ME,
          badgeSummary: {
            earnedMap: { first_step: "x".repeat(5000) },
            count: 1,
          },
        });
      });
      await assertSucceeds(
        setDoc(ref(), { displayName: "Sam" }, { merge: true })
      );
    });
  }
);

suite("users/{uid}/public/profile — the other two value gates", () => {
  const ME = "pub-gates";

  it("takes the streak's last day as a day key, and nothing else there", async () => {
    const db = env.authenticatedContext(ME).firestore();
    const ref = doc(db, `users/${ME}/public/profile`);
    await assertSucceeds(
      setDoc(
        ref,
        { currentStreak: 5, lastActiveDate: "2026-10-21" },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(ref, { lastActiveDate: "yesterday" }, { merge: true })
    );
    await assertFails(
      setDoc(ref, { lastActiveDate: 20261021 }, { merge: true })
    );
  });

  it("refuses an arbitrary string in trainingForSpaceId", async () => {
    // SOC-P2f: closed vocabulary. An arbitrary string would ride a public,
    // cross-user-readable field.
    const db = env.authenticatedContext(ME).firestore();
    await assertFails(
      setDoc(
        doc(db, `users/${ME}/public/profile`),
        { displayName: "Me", trainingForSpaceId: "not-a-space" },
        { merge: true }
      )
    );
  });

  it("accepts a KNOWN space id, and accepts null (opted out)", async () => {
    const db = env.authenticatedContext(ME).firestore();
    await assertSucceeds(
      setDoc(
        doc(db, `users/${ME}/public/profile`),
        { displayName: "Me", trainingForSpaceId: "new-to-tropos" },
        { merge: true }
      )
    );
    await assertSucceeds(
      setDoc(
        doc(db, `users/${ME}/public/profile`),
        { displayName: "Me", trainingForSpaceId: null },
        { merge: true }
      )
    );
  });

  it("refuses any document under public/ but profile", async () => {
    // User search reads the whole collection group: a second document
    // here was a second search entry under any name.
    const db = env.authenticatedContext(ME).firestore();
    await assertSucceeds(
      setDoc(
        doc(db, `users/${ME}/public/profile`),
        { displayName: "Me" },
        {
          merge: true,
        }
      )
    );
    await assertFails(
      setDoc(doc(db, `users/${ME}/public/alias`), {
        displayName: "Someone Else",
      })
    );
  });

  it("holds the name to the app's 50-character limit, and lets an empty one through", async () => {
    const db = env.authenticatedContext(ME).firestore();
    const ref = doc(db, `users/${ME}/public/profile`);
    await assertSucceeds(
      setDoc(
        ref,
        { displayName: "a".repeat(50), displayNameLower: "a".repeat(50) },
        {
          merge: true,
        }
      )
    );
    await assertFails(
      setDoc(ref, { displayName: "a".repeat(51) }, { merge: true })
    );
    await assertFails(
      setDoc(ref, { displayNameLower: "a".repeat(51) }, { merge: true })
    );
    await assertFails(setDoc(ref, { displayName: 42 }, { merge: true }));
    await assertSucceeds(setDoc(ref, { displayName: "" }, { merge: true }));
    await assertSucceeds(setDoc(ref, { displayName: null }, { merge: true }));
  });

  it("refuses a new profile whose name is past the limit", async () => {
    // Why sign-up cuts a Google or Apple name first (clampDisplayName):
    // this create rides one batch with the account's own document.
    const db = env.authenticatedContext(ME).firestore();
    await assertFails(
      setDoc(doc(db, `users/${ME}/public/profile`), {
        uid: ME,
        displayName: "a".repeat(60),
        photoURL: null,
      })
    );
  });

  it("lets a profile already holding a longer name write its other fields", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `users/${ME}/public/profile`), {
        uid: ME,
        displayName: "a".repeat(60),
        displayNameLower: "a".repeat(60),
      });
    });
    const db = env.authenticatedContext(ME).firestore();
    const ref = doc(db, `users/${ME}/public/profile`);
    // The streak mirror's merge, which leaves the name as it is.
    await assertSucceeds(setDoc(ref, { currentStreak: 3 }, { merge: true }));
    // Writing the same name again is leaving it as it is.
    await assertSucceeds(
      setDoc(ref, { displayName: "a".repeat(60) }, { merge: true })
    );
    // A different long name is a name being written, and is held.
    await assertFails(
      setDoc(ref, { displayName: "b".repeat(60) }, { merge: true })
    );
    await assertFails(
      setDoc(ref, { displayNameLower: "b".repeat(60) }, { merge: true })
    );
    await assertSucceeds(
      setDoc(
        ref,
        { displayName: "Sam", displayNameLower: "sam" },
        { merge: true }
      )
    );
  });

  it("refuses an unlisted key (hasOnly), so the projection cannot grow silently", async () => {
    const db = env.authenticatedContext(ME).firestore();
    await assertFails(
      setDoc(
        doc(db, `users/${ME}/public/profile`),
        { displayName: "Me", email: "m@example.com" },
        { merge: true }
      )
    );
  });
});

/**
 * `medalSummary` — the trophy case other people read (Soc15). Written only
 * by the server (functions/lib/medals.js), from each challenge's
 * participant document. A client that could set it could show any medal
 * it liked on its profile, so the owner may leave it as it is and nothing
 * else. Each refusal is paired with the write the app really makes beside
 * it, so a gate that refused every profile write could not pass.
 */
suite("users/{uid}/public/profile — medalSummary is the server's", () => {
  const ME = "pub-medals";
  const path = `users/${ME}/public/profile`;
  const gold = {
    "monthly-2026-11-01": {
      tier: "gold",
      name: "November Mileage",
      metric: "total_km",
      type: "monthly",
      value: 52.4,
      goal: 50,
      startDate: "2026-11-01",
      endDate: "2026-12-01",
    },
  };
  const seed = (data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), data);
    });
  const ref = () => doc(env.authenticatedContext(ME).firestore(), path);

  it("refuses a client that writes one on a new profile", async () => {
    await assertFails(
      setDoc(ref(), { displayName: "Me", medalSummary: gold }, { merge: true })
    );
    await assertSucceeds(setDoc(ref(), { displayName: "Me" }, { merge: true }));
  });

  it("refuses a client that adds to, raises or empties the stored one", async () => {
    await seed({ uid: ME, displayName: "Me", medalSummary: gold });
    const raised = {
      "monthly-2026-11-01": {
        ...gold["monthly-2026-11-01"],
        tier: "gold",
        value: 999,
      },
    };
    for (const forged of [
      raised,
      { ...gold, "weekly-2026-11-02": gold["monthly-2026-11-01"] },
      {},
    ]) {
      await assertFails(updateDoc(ref(), { medalSummary: forged }));
    }
    // Firestore merges a map key by key, so a merge write adding one line
    // is a change too.
    await assertFails(
      setDoc(
        ref(),
        { medalSummary: { "weekly-2026-11-02": gold["monthly-2026-11-01"] } },
        { merge: true }
      )
    );
  });

  it("lets a profile holding one write its other fields", async () => {
    await seed({ uid: ME, displayName: "Me", medalSummary: gold });
    await assertSucceeds(
      setDoc(ref(), { displayName: "Sam", currentStreak: 3 }, { merge: true })
    );
  });

  /* A first profile's write is a full set (writeNewProfileDocs), and
     refusing one that drops the field would refuse a sign-up whose public
     copy was already there. Dropping it only takes the person's own case
     down; the server puts it back. */
  it("lets a full overwrite leave it out", async () => {
    await seed({ uid: ME, displayName: "Me", medalSummary: gold });
    await assertSucceeds(setDoc(ref(), { uid: ME, displayName: "Me" }));
  });
});

/**
 * `badgeSummary` — the badges other people read (App1 Q33: every badge is
 * awarded by the server). Written only with the badge itself, by the award
 * in functions/lib/badgeAwards.js, so the owner may leave it as it is and
 * nothing else, as with medalSummary. It used to be the owner's device's to
 * write, bounded by shape; a bound on shape could not stop a client
 * claiming a badge it had not earned. Each refusal is paired with the
 * write the app really makes beside it.
 */
suite("users/{uid}/public/profile — badgeSummary is the server's", () => {
  const ME = "pub-badges";
  const path = `users/${ME}/public/profile`;
  const summary = {
    earnedMap: { first_step: "2026-06-07T08:09:10.123Z" },
    count: 1,
  };
  const seed = (data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), data);
    });
  const ref = () => doc(env.authenticatedContext(ME).firestore(), path);

  it("refuses a client that writes one on a new profile", async () => {
    await assertFails(
      setDoc(
        ref(),
        { displayName: "Me", badgeSummary: summary },
        { merge: true }
      )
    );
    await assertSucceeds(setDoc(ref(), { displayName: "Me" }, { merge: true }));
  });

  it("refuses a client that adds to, changes or empties the stored one", async () => {
    await seed({ uid: ME, displayName: "Me", badgeSummary: summary });
    for (const forged of [
      {
        earnedMap: { ...summary.earnedMap, year_long: "2026-06-08" },
        count: 2,
      },
      { earnedMap: { first_step: "2020-01-01T00:00:00.000Z" }, count: 1 },
      { earnedMap: {}, count: 0 },
    ]) {
      await assertFails(updateDoc(ref(), { badgeSummary: forged }));
    }
    // A merge write merges the map key by key, so adding one is a change.
    await assertFails(
      setDoc(
        ref(),
        { badgeSummary: { earnedMap: { year_long: "2026-06-08" } } },
        { merge: true }
      )
    );
  });

  it("lets a profile holding one write its other fields", async () => {
    await seed({ uid: ME, displayName: "Me", badgeSummary: summary });
    await assertSucceeds(
      setDoc(ref(), { displayName: "Sam", currentStreak: 3 }, { merge: true })
    );
  });

  it("lets a full overwrite leave it out", async () => {
    await seed({ uid: ME, displayName: "Me", badgeSummary: summary });
    await assertSucceeds(setDoc(ref(), { uid: ME, displayName: "Me" }));
  });
});

/**
 * `raceGoal` value gate.
 *
 * `allowedUserFields()` gates key NAMES, so before this rule the field could
 * hold any map at all — `raceGoal: { anything: ... }` was a legal client
 * write. `raceGoal.distance` indexes RACE_CONFIGS in the run scheduler and
 * both server sweeps read the same map, so an unknown distance resolves to
 * `undefined` and throws.
 *
 * No legitimate client path writes this field today (configurePlan and the
 * skipRecoveryEarly command both land server-side via the Admin SDK), which
 * is exactly why it needs a test: nothing in the app exercises the rule, so
 * without these it would be a comment. Each rejection is paired with the
 * nearest ACCEPTED shape, so a gate that refused everything — including the
 * writes the app really makes — could not pass.
 */
suite("users/{uid} — raceGoal value gate", () => {
  const UID = "rg1";
  const VALID = { distance: "marathon", targetDate: "2026-11-01" };

  async function write(patch: Record<string, unknown>) {
    await seedProfile(UID);
    const db = env.authenticatedContext(UID).firestore();
    return setDoc(doc(db, `users/${UID}`), patch, { merge: true });
  }

  it("accepts the real shapes, including both optional fields", async () => {
    await assertSucceeds(write({ raceGoal: VALID }));
    await assertSucceeds(
      write({ raceGoal: { ...VALID, eventName: "London Marathon 2026" } })
    );
    await assertSucceeds(
      write({
        raceGoal: { ...VALID, eventSpaceId: "london-marathon" },
      })
    );
    // Every distance a plan prepares for, the ultras with them (Run26 (2)).
    for (const distance of VALID_RACE_DISTANCE) {
      await assertSucceeds(write({ raceGoal: { ...VALID, distance } }));
    }
  });

  it("accepts an ultra goal and a climb, in whole metres up to the bound", async () => {
    // Run26 (2): a profile written by today's app, with neither, passes
    // above; these are the new keys, each in and out of range.
    const ULTRA = { distance: "50k", targetDate: "2027-09-25" };
    await assertSucceeds(write({ raceGoal: ULTRA }));
    for (const climbM of [0, 1, 1500, 20000]) {
      await assertSucceeds(write({ raceGoal: { ...ULTRA, climbM } }));
      await assertSucceeds(write({ raceGoal: { ...VALID, climbM } }));
    }
    await assertSucceeds(
      write({
        raceGoal: {
          ...ULTRA,
          climbM: 1500,
          entry: "race",
          eventName: "Chiltern 50 Ultra Challenge",
          eventSpaceId: "chiltern-50",
        },
      })
    );
    for (const climbM of [-1, 20001, 450.5, "1500", null, true]) {
      await assertFails(write({ raceGoal: { ...ULTRA, climbM } }));
    }
  });

  it("accepts every trainable catalogue race binding", async () => {
    // One write per supported race, so this test grows with the catalogue. It
    // ran past the default 5 s timeout on a slow CI runner.
    for (const race of raceSpaceDefs()) {
      // An ultra trains for the plan nearest its kilometres (Run26 (2)).
      const distance = raceEventPlanDistance(race.event!);
      if (!distance) continue;
      await assertSucceeds(
        write({
          raceGoal: {
            distance,
            targetDate: race.event!.dateKey,
            eventName: race.name,
            eventSpaceId: race.id,
          },
        })
      );
    }
  }, 60_000);

  // Run26 (2): every listed ultra has a plan now, so this refuses the
  // directory's own word for one, "ultra", which no plan holds (was: the
  // ultras themselves, which had no plan).
  it("refuses the directory's ultra distance as a plan's", async () => {
    const ultras = raceSpaceDefs().filter(
      (race) => race.event!.distance === "ultra"
    );
    expect(ultras.length).toBeGreaterThan(0);
    for (const race of ultras) {
      await assertFails(
        write({
          raceGoal: {
            distance: race.event!.distance,
            targetDate: race.event!.dateKey,
            eventName: race.name,
            eventSpaceId: race.id,
          },
        })
      );
    }
  });

  it("accepts null — the explicit clear on a freeform switch", async () => {
    // Run9 3a-ii: `null` is how a recovery exit drops a finished race. A gate
    // that refused it would strand every returning user's old goal.
    await assertSucceeds(write({ raceGoal: null }));
  });

  it("refuses an arbitrary map — the shape the gate exists for", async () => {
    await assertFails(write({ raceGoal: { anything: "goes" } }));
    await assertFails(write({ raceGoal: {} }));
  });

  it("refuses an unknown distance", async () => {
    // The crash case: RACE_CONFIGS['ultra'] is undefined in the scheduler and
    // in dailyRaceReconciliationSweep.
    await assertFails(write({ raceGoal: { ...VALID, distance: "ultra" } }));
    await assertFails(write({ raceGoal: { ...VALID, distance: "5K" } }));
    // 100 miles is not a plan (Run26 (2)).
    await assertFails(write({ raceGoal: { ...VALID, distance: "100mi" } }));
    await assertFails(write({ raceGoal: { ...VALID, distance: 5 } }));
  });

  it("refuses a targetDate that is not a local YYYY-MM-DD", async () => {
    // Length alone is not enough — the whole plan is derived by parsing this.
    for (const targetDate of [
      "01/11/2026",
      "2026-11-01T00:00:00Z",
      "not-a-date",
      "20261101",
      "",
      20261101,
    ]) {
      await assertFails(write({ raceGoal: { ...VALID, targetDate } }));
    }
  });

  it("refuses a missing required field", async () => {
    await assertFails(write({ raceGoal: { distance: "marathon" } }));
    await assertFails(write({ raceGoal: { targetDate: "2026-11-01" } }));
  });

  it("accepts the goal time and the race-or-own answer, each in range", async () => {
    await assertSucceeds(write({ raceGoal: { ...VALID, targetTimeS: 10800 } }));
    for (const entry of ["race", "own"]) {
      await assertSucceeds(write({ raceGoal: { ...VALID, entry } }));
    }
    await assertFails(write({ raceGoal: { ...VALID, entry: "solo" } }));
    await assertFails(write({ raceGoal: { ...VALID, entry: true } }));
    await assertFails(write({ raceGoal: { ...VALID, targetTimeS: 599 } }));
    await assertFails(write({ raceGoal: { ...VALID, targetTimeS: 43201 } }));
    await assertFails(write({ raceGoal: { ...VALID, targetTimeS: "3h" } }));
  });

  it("refuses an extra key, so the map cannot silently grow", async () => {
    await assertFails(
      write({ raceGoal: { ...VALID, goalTimeSeconds: 10800 } })
    );
  });

  it("refuses an over-long eventName and a non-string one", async () => {
    await assertSucceeds(
      write({ raceGoal: { ...VALID, eventName: "x".repeat(60) } })
    );
    await assertFails(
      write({ raceGoal: { ...VALID, eventName: "x".repeat(61) } })
    );
    await assertFails(write({ raceGoal: { ...VALID, eventName: 7 } }));
  });

  it("refuses an eventSpaceId outside the known-space vocabulary", async () => {
    // Same closed vocabulary as the trainingForSpaceId gate — the id is a
    // real cross-surface link, not free text.
    await assertFails(
      write({ raceGoal: { ...VALID, eventSpaceId: "not-a-space" } })
    );
    await assertFails(write({ raceGoal: { ...VALID, eventSpaceId: 1 } }));
  });

  it("does not block unrelated writes for a user whose stored goal is bad", async () => {
    // The ungated window let malformed values land. Gating the full post-write
    // document would lock those users out of their own settings forever —
    // punishing them for a value written under the old rule. Writes are
    // gated; stored history is not.
    await seedProfile(UID);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `users/${UID}`),
        { raceGoal: { anything: "goes" } },
        { merge: true }
      );
    });
    const db = env.authenticatedContext(UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, `users/${UID}`), { darkMode: false }, { merge: true })
    );
    // …but they still cannot write a NEW bad value.
    await assertFails(
      setDoc(
        doc(db, `users/${UID}`),
        { raceGoal: { other: "junk" } },
        { merge: true }
      )
    );
  });

  it("gates create as well as update", async () => {
    const db = env.authenticatedContext("rg2").firestore();
    await assertFails(
      setDoc(doc(db, "users/rg2"), {
        ...signupProfile("rg2"),
        raceGoal: { anything: "goes" },
      })
    );
    const ok = env.authenticatedContext("rg3").firestore();
    await assertSucceeds(
      setDoc(doc(ok, "users/rg3"), {
        ...signupProfile("rg3"),
        raceGoal: VALID,
      })
    );
  });
});

/**
 * `starterGoal` value gate.
 *
 * Run9's starter goal (30 minutes without stopping). The programme's own
 * transaction writes it from the client when the goal's last week is done,
 * so unlike `raceGoal` a real client path exercises this rule. Each
 * rejection is paired with the nearest accepted shape.
 */
suite("users/{uid} — starterGoal value gate", () => {
  const UID = "sg1";
  const RUNNING = { startedOn: "2026-11-02" };

  async function write(patch: Record<string, unknown>) {
    await seedProfile(UID);
    const db = env.authenticatedContext(UID).firestore();
    return setDoc(doc(db, `users/${UID}`), patch, { merge: true });
  }

  it("accepts a goal running, finished, or ended by a race", async () => {
    await assertSucceeds(write({ starterGoal: RUNNING, runMode: "starter" }));
    // The finish, as the programme's transaction writes it.
    await assertSucceeds(
      write({
        starterGoal: { ...RUNNING, finishedOn: "2027-01-07" },
        runMode: "freeform",
      })
    );
    for (const stage of [1, 9]) {
      await assertSucceeds(
        write({ starterGoal: { ...RUNNING, endedOn: "2026-12-01", stage } })
      );
    }
  });

  it("accepts null, which clears it", async () => {
    await assertSucceeds(write({ starterGoal: null }));
  });

  it("refuses a map without the day it began, or with other keys", async () => {
    await assertFails(write({ starterGoal: {} }));
    await assertFails(write({ starterGoal: { finishedOn: "2027-01-07" } }));
    await assertFails(write({ starterGoal: { ...RUNNING, note: "x" } }));
    await assertFails(write({ starterGoal: "2026-11-02" }));
  });

  it("refuses a day that is not a local YYYY-MM-DD", async () => {
    for (const day of ["2026-11-02T00:00:00Z", "02/11/2026", "", 20261102]) {
      await assertFails(write({ starterGoal: { startedOn: day } }));
      await assertFails(
        write({ starterGoal: { ...RUNNING, finishedOn: day } })
      );
      await assertFails(write({ starterGoal: { ...RUNNING, endedOn: day } }));
    }
  });

  it("refuses a stage off the ladder", async () => {
    for (const stage of [0, 10, 2.5, "4"]) {
      await assertFails(write({ starterGoal: { ...RUNNING, stage } }));
    }
  });

  it("gates create as well as update", async () => {
    const db = env.authenticatedContext("sg2").firestore();
    await assertFails(
      setDoc(doc(db, "users/sg2"), {
        ...signupProfile("sg2"),
        starterGoal: { startedOn: "soon" },
      })
    );
    const ok = env.authenticatedContext("sg3").firestore();
    await assertSucceeds(
      setDoc(doc(ok, "users/sg3"), {
        ...signupProfile("sg3"),
        starterGoal: RUNNING,
      })
    );
  });
});

/**
 * `shareDefaults` value gate.
 *
 * Who sees a finished session, per type — the answer to "Share sessions
 * automatically?", which the finish screen acts on without asking again.
 * `allowedUserFields()` gates key NAMES only, so without a value gate any
 * map could stand in for an answer. The client writes one field path per
 * type (`shareDefaults.run`); the rule reads the whole map as it will be.
 * Each rejection is paired with the nearest accepted shape, so a gate that
 * refused everything could not pass.
 */
suite("users/{uid} — shareDefaults value gate", () => {
  const UID = "sd1";

  async function signedIn() {
    await seedProfile(UID);
    return env.authenticatedContext(UID).firestore();
  }

  async function write(patch: Record<string, unknown>) {
    const db = await signedIn();
    return setDoc(doc(db, `users/${UID}`), patch, { merge: true });
  }

  it("accepts the one-type field-path update the app sends", async () => {
    const db = await signedIn();
    await assertSucceeds(
      updateDoc(doc(db, `users/${UID}`), { "shareDefaults.run": "never" })
    );
    await assertSucceeds(
      updateDoc(doc(db, `users/${UID}`), {
        "shareDefaults.workout": "public",
        "shareDefaults.run": null,
      })
    );
  });

  it("accepts each answer, null for a cleared type, and a whole-field null", async () => {
    for (const answer of ["followers", "public", "never", null]) {
      await assertSucceeds(
        write({ shareDefaults: { run: answer, workout: answer } })
      );
    }
    await assertSucceeds(write({ shareDefaults: {} }));
    await assertSucceeds(write({ shareDefaults: null }));
  });

  it("refuses a value that is not an answer", async () => {
    await assertSucceeds(write({ shareDefaults: { run: "public" } }));
    for (const bad of ["crews", "ask", "Public", "", 1, true, {}, ["public"]]) {
      await assertFails(write({ shareDefaults: { run: bad } }));
    }
    const db = await signedIn();
    await assertFails(
      updateDoc(doc(db, `users/${UID}`), {
        "shareDefaults.workout": "everyone",
      })
    );
  });

  it("refuses any key but the two session types", async () => {
    await assertFails(write({ shareDefaults: { badge: "public" } }));
    await assertFails(
      write({ shareDefaults: { run: "public", extra: "never" } })
    );
    const db = await signedIn();
    await assertFails(
      updateDoc(doc(db, `users/${UID}`), { "shareDefaults.badge": "public" })
    );
  });

  it("refuses a value that is not a map", async () => {
    for (const bad of ["public", 1, true, ["public"]]) {
      await assertFails(write({ shareDefaults: bad }));
    }
  });

  it("does not block unrelated writes for a user whose stored map is bad", async () => {
    await seedProfile(UID);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `users/${UID}`),
        { shareDefaults: { run: "everyone" } },
        { merge: true }
      );
    });
    const db = env.authenticatedContext(UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, `users/${UID}`), { darkMode: false }, { merge: true })
    );
    // ...but the map itself only changes into a valid one.
    await assertFails(
      setDoc(
        doc(db, `users/${UID}`),
        { shareDefaults: { run: "everyone", workout: "never" } },
        { merge: true }
      )
    );
    await assertSucceeds(
      updateDoc(doc(db, `users/${UID}`), {
        shareDefaults: { run: "never" },
      })
    );
  });

  it("gates create as well as update", async () => {
    const db = env.authenticatedContext("sd2").firestore();
    await assertFails(
      setDoc(doc(db, "users/sd2"), {
        ...signupProfile("sd2"),
        shareDefaults: { run: "everyone" },
      })
    );
    const ok = env.authenticatedContext("sd3").firestore();
    await assertSucceeds(
      setDoc(doc(ok, "users/sd3"), {
        ...signupProfile("sd3"),
        shareDefaults: { run: "never" },
      })
    );
  });
});

/**
 * `notificationPreferences` value gate (S3).
 *
 * The switches under Settings → Notifications → Activity. The server reads
 * this map in createNotification and writes nothing for a kind that is off,
 * so a value it cannot read as a boolean would quietly fall back to the
 * default. Only the five switches, each a boolean. Each rejection is paired
 * with the nearest accepted shape, so a gate that refused everything could
 * not pass.
 */
suite("users/{uid} — notificationPreferences value gate", () => {
  const UID = "np1";
  const ALL_ON = {
    kudos: true,
    comments: true,
    follows: true,
    followRequests: true,
    circles: true,
    spaces: true,
    // Soc15: someone joining from the person's invite.
    invites: true,
  };

  async function write(patch: Record<string, unknown>) {
    await seedProfile(UID);
    const db = env.authenticatedContext(UID).firestore();
    return setDoc(doc(db, `users/${UID}`), patch, { merge: true });
  }

  it("accepts the whole map the app writes, any mix of on and off, and null", async () => {
    await assertSucceeds(write({ notificationPreferences: ALL_ON }));
    await assertSucceeds(
      write({
        notificationPreferences: { ...ALL_ON, follows: false, kudos: false },
      })
    );
    await assertSucceeds(write({ notificationPreferences: { follows: true } }));
    await assertSucceeds(write({ notificationPreferences: {} }));
    await assertSucceeds(write({ notificationPreferences: null }));
  });

  it("refuses a value that is not a boolean", async () => {
    for (const bad of ["true", "on", 1, 0, null, {}, [true]]) {
      await assertFails(
        write({ notificationPreferences: { ...ALL_ON, follows: bad } })
      );
    }
    await assertFails(
      write({ notificationPreferences: { ...ALL_ON, invites: "off" } })
    );
  });

  it("refuses any key but the seven switches", async () => {
    await assertFails(
      write({ notificationPreferences: { ...ALL_ON, crewJoin: true } })
    );
    await assertFails(write({ notificationPreferences: { mentions: false } }));
  });

  it("refuses a value that is not a map", async () => {
    for (const bad of [true, "all", 1, ["kudos"]]) {
      await assertFails(write({ notificationPreferences: bad }));
    }
  });

  it("does not block unrelated writes for a user whose stored map is bad", async () => {
    await seedProfile(UID);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `users/${UID}`),
        { notificationPreferences: { follows: "yes" } },
        { merge: true }
      );
    });
    const db = env.authenticatedContext(UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, `users/${UID}`), { darkMode: false }, { merge: true })
    );
    // ...but the map itself only changes into a valid one.
    await assertFails(
      updateDoc(doc(db, `users/${UID}`), {
        notificationPreferences: { follows: "no" },
      })
    );
    await assertSucceeds(
      updateDoc(doc(db, `users/${UID}`), {
        notificationPreferences: ALL_ON,
      })
    );
  });

  it("gates create as well as update", async () => {
    const db = env.authenticatedContext("np2").firestore();
    await assertFails(
      setDoc(doc(db, "users/np2"), {
        ...signupProfile("np2"),
        notificationPreferences: { kudos: "off" },
      })
    );
    const ok = env.authenticatedContext("np3").firestore();
    await assertSucceeds(
      setDoc(doc(ok, "users/np3"), {
        ...signupProfile("np3"),
        notificationPreferences: { kudos: false },
      })
    );
  });
});

/**
 * `racePlanFreeWeekUsed` value gate (whole-app grill Q85's gap).
 *
 * The free week of a half or full marathon plan is once per account: the app
 * writes `true` the first time a free account's plan passes it, and a later
 * plan is Pro from its first week. Only `true` (or `null`, never set) is
 * taken, and once `true` it stays, so a client cannot clear it to start a
 * second free week. Each refusal is paired with the nearest accepted write.
 */
suite("users/{uid} — racePlanFreeWeekUsed value gate", () => {
  const UID = "fw1";

  async function signedIn() {
    await seedProfile(UID);
    return env.authenticatedContext(UID).firestore();
  }

  it("accepts the one write the app sends", async () => {
    const db = await signedIn();
    await assertSucceeds(
      setDoc(
        doc(db, `users/${UID}`),
        { racePlanFreeWeekUsed: true },
        { merge: true }
      )
    );
  });

  it("refuses any value but true, or null where it was never set", async () => {
    const db = await signedIn();
    for (const bad of [false, "true", 1, {}, ["x"]]) {
      await assertFails(
        setDoc(
          doc(db, `users/${UID}`),
          { racePlanFreeWeekUsed: bad },
          { merge: true }
        )
      );
    }
    await assertSucceeds(
      setDoc(
        doc(db, `users/${UID}`),
        { racePlanFreeWeekUsed: null },
        { merge: true }
      )
    );
  });

  it("keeps it once set: no clearing, no false, no delete", async () => {
    const db = await signedIn();
    await assertSucceeds(
      updateDoc(doc(db, `users/${UID}`), { racePlanFreeWeekUsed: true })
    );
    for (const cleared of [null, false]) {
      await assertFails(
        updateDoc(doc(db, `users/${UID}`), { racePlanFreeWeekUsed: cleared })
      );
    }
    await assertFails(
      updateDoc(doc(db, `users/${UID}`), {
        racePlanFreeWeekUsed: deleteField(),
      })
    );
    // Writing true again beside another field still goes through.
    await assertSucceeds(
      setDoc(
        doc(db, `users/${UID}`),
        { racePlanFreeWeekUsed: true, darkMode: false },
        { merge: true }
      )
    );
  });

  it("gates create as well as update", async () => {
    const db = env.authenticatedContext("fw2").firestore();
    await assertFails(
      setDoc(doc(db, "users/fw2"), {
        ...signupProfile("fw2"),
        racePlanFreeWeekUsed: false,
      })
    );
    const ok = env.authenticatedContext("fw3").firestore();
    await assertSucceeds(
      setDoc(doc(ok, "users/fw3"), {
        ...signupProfile("fw3"),
        racePlanFreeWeekUsed: true,
      })
    );
  });
});

suite("users/{uid}.emailConsent — the server's record (App1 Q55)", () => {
  /**
   * Consent to the two emails is recorded only by the server, with its own
   * time (functions/lib/emailConsent.js): setup through completeOnboarding,
   * the Settings switches through setEmailConsent, and the unsubscribe
   * link. A client that could write it could record a yes nobody gave, or
   * backdate one, or quietly undo an unsubscribe. The registry loop above
   * refuses `false`; these refuse the record's real shape, both ways in.
   */
  const yes = {
    weeklyReview: {
      on: true,
      givenAt: serverTimestamp(),
      givenVia: "settings",
      wording: 1,
    },
  };

  it("is refused on sign-up", async () => {
    const db = env.authenticatedContext("ec1").firestore();
    await assertFails(
      setDoc(doc(db, "users/ec1"), {
        ...signupProfile("ec1"),
        emailConsent: yes,
      })
    );
  });

  it("is refused on an update, even with the server's time", async () => {
    await seedProfile("ec2");
    const db = env.authenticatedContext("ec2").firestore();
    await assertFails(
      setDoc(doc(db, "users/ec2"), { emailConsent: yes }, { merge: true })
    );
    await assertFails(
      updateDoc(doc(db, "users/ec2"), { "emailConsent.winBack.on": true })
    );
  });

  it("cannot be taken off a profile the server wrote it to", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/ec3"), {
        ...signupProfile("ec3"),
        emailConsent: {
          weeklyReview: {
            on: false,
            withdrawnAt: Timestamp.now(),
            withdrawnVia: "unsubscribe",
          },
        },
      });
    });
    const db = env.authenticatedContext("ec3").firestore();
    await assertFails(
      updateDoc(doc(db, "users/ec3"), { emailConsent: deleteField() })
    );
    // The rest of the profile stays the owner's to change.
    await assertSucceeds(updateDoc(doc(db, "users/ec3"), { darkMode: false }));
  });
});

/* Settings › Profile's Not set (owner, 22 November 2026) takes `sex` off the
   profile and puts setup's "Prefer not to say" in `gender`, in the one merge
   write `updateProfile` sends. The calorie maths and first weights then take
   the midpoint of the male and female figures (`src/lib/sex.ts`). */
suite("users/{uid} sex: the owner may clear it", () => {
  it("accepts taking `sex` off with `gender` set to unspecified", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/sex1"), {
        ...signupProfile("sex1"),
        sex: "female",
        gender: "female",
      });
    });
    const db = env.authenticatedContext("sex1").firestore();
    await assertSucceeds(
      setDoc(
        doc(db, "users/sex1"),
        { gender: "unspecified", sex: deleteField() },
        { merge: true }
      )
    );
    // And an answer can be given again afterwards.
    await assertSucceeds(
      setDoc(
        doc(db, "users/sex1"),
        { sex: "male", gender: "male" },
        { merge: true }
      )
    );
  });

  it("refuses the same write on someone else's profile", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/sex2"), {
        ...signupProfile("sex2"),
        sex: "female",
      });
    });
    const db = env.authenticatedContext("someone-else").firestore();
    await assertFails(
      setDoc(
        doc(db, "users/sex2"),
        { gender: "unspecified", sex: deleteField() },
        { merge: true }
      )
    );
  });
});
