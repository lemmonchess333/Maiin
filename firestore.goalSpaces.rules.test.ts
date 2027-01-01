/**
 * Firestore rules unit tests — Goal Spaces, and the server-only ledgers.
 *
 * These blocks were the largest untested region left in `firestore.rules`.
 * Enumerating every `match` against the three existing rules specs left ten
 * blocks whose collection appeared in no test at all, including the ones
 * guarding money and moderation: `scanUsage` (the Gemini scan quota),
 * `trialLedger` (the anti-trial-farming tombstone, held by the default
 * deny since Compat1), `globalRestrictedUids`,
 * and `goalSpaceInvites` (the bearer index a client read would let anyone
 * enumerate).
 *
 * Every one of them is currently correct. That is the point: the project
 * already settled this question when it closed the PR #818 row — a rule
 * whose comment describes an attack, with nothing executing it, "is a
 * comment". These are the rules where a later loosening is both
 * catastrophic and silent, so they get executed.
 *
 * The goal-space EVENT create rule carries five separate security clauses —
 * member gate, uid binding, a closed `kind` enum that deliberately excludes
 * the server-owned `cheered`, a `hasOnly` field allowlist keeping
 * `supporterIds` server-written, and a 200-char text cap.
 * Each is asserted against its own rejection, alongside an acceptance so
 * that "deny everything" cannot pass this file.
 *
 * Same emulator-gated harness as the sibling specs. The projectId is
 * distinct on purpose: vitest runs these files in parallel workers against
 * one emulator, and a shared projectId means one file's clearFirestore()
 * wipes another's seeds mid-test.
 */
import { describe, it, beforeAll, afterAll, beforeEach } from "vitest";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const REQUIRE_EMULATOR = process.env.REQUIRE_FIRESTORE_EMULATOR === "1";
if (REQUIRE_EMULATOR && !EMULATOR_HOST) {
  throw new Error(
    "FIRESTORE_EMULATOR_HOST is required when REQUIRE_FIRESTORE_EMULATOR=1."
  );
}
const suite = EMULATOR_HOST ? describe : describe.skip;

const MEMBER = "gs-member-uid";
const OTHER = "gs-other-uid";
const SPACE = "gs-space-1";
const PROJECT_ID = "tropos-goalspaces-rules-test";

suite("firestore.rules — goal spaces and server-only ledgers", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
    // Membership is Admin-SDK-written (joinGoalSpace); seeded directly.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "goalSpaces", SPACE, "members", MEMBER),
        { uid: MEMBER, joinedAt: serverTimestamp() }
      );
      await setDoc(doc(ctx.firestore(), "goalSpaces", SPACE), {
        name: "Test space",
        active: true,
      });
    });
  });

  const asMember = () => env.authenticatedContext(MEMBER).firestore();
  const asOther = () => env.authenticatedContext(OTHER).firestore();

  /** The minimal event a member is allowed to write: createdAt is the
   *  writer's clock in ms, as useGoalSpaces writes it. */
  const validEvent = (overrides: Record<string, unknown> = {}) => ({
    id: "e1",
    uid: MEMBER,
    kind: "session_completed",
    createdAt: Date.now(),
    ...overrides,
  });

  const eventRef = (db: ReturnType<typeof asMember>, id = "e1") =>
    doc(db, "goalSpaces", SPACE, "events", id);

  describe("space and member documents", () => {
    it("lets a member read the space and its roster", async () => {
      const db = asMember();
      await assertSucceeds(getDoc(doc(db, "goalSpaces", SPACE)));
      await assertSucceeds(
        getDoc(doc(db, "goalSpaces", SPACE, "members", MEMBER))
      );
    });

    it("refuses a non-member — membership is the whole gate", async () => {
      const db = asOther();
      await assertFails(getDoc(doc(db, "goalSpaces", SPACE)));
      await assertFails(
        getDoc(doc(db, "goalSpaces", SPACE, "members", MEMBER))
      );
    });

    it("refuses a signed-out reader", async () => {
      const db = env.unauthenticatedContext().firestore();
      await assertFails(getDoc(doc(db, "goalSpaces", SPACE)));
    });

    it("lets nobody write the space, member or not", async () => {
      /* Spaces are created and mutated only by the callables. A member
         with write access could rename the space or edit its focus. */
      await assertFails(
        setDoc(doc(asMember(), "goalSpaces", SPACE), { name: "hijacked" })
      );
      await assertFails(
        setDoc(doc(asOther(), "goalSpaces", "brand-new"), { name: "mine" })
      );
    });

    it("stops a user adding themselves to the roster", async () => {
      /* The join flow is a callable. If members were self-writable, the
         membership gate above would protect nothing — anyone could write
         their own member doc and then read the space. */
      await assertFails(
        setDoc(doc(asOther(), "goalSpaces", SPACE, "members", OTHER), {
          uid: OTHER,
        })
      );
    });
  });

  describe("meet-ups — member-read, server-written (Run26 call 4)", () => {
    const meetupRef = (db: ReturnType<typeof asMember>, id = "m1") =>
      doc(db, "goalSpaces", SPACE, "meetups", id);
    const meetup = {
      organiserUid: MEMBER,
      sport: "run",
      title: "Saturday long run",
      place: "Tooting Lido gate",
      note: null,
      startsAt: Date.now() + 86_400_000,
      timeZone: "Europe/London",
      going: [MEMBER],
      createdAt: Date.now(),
    };

    beforeEach(async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(meetupRef(ctx.firestore()), meetup);
      });
    });

    it("lets a member read a meet-up", async () => {
      await assertSucceeds(getDoc(meetupRef(asMember())));
    });

    it("refuses a non-member and a signed-out reader", async () => {
      /* A time and a place reach only the people the organiser invited. */
      await assertFails(getDoc(meetupRef(asOther())));
      await assertFails(
        getDoc(meetupRef(env.unauthenticatedContext().firestore()))
      );
    });

    it("lets no client plan, join or call one off, member or not", async () => {
      /* The callable holds the word filter, restriction and the block
         check. A member writing here directly would skip all three, and
         could add someone else to the list. */
      const db = asMember();
      await assertFails(setDoc(meetupRef(db, "m2"), meetup));
      await assertFails(updateDoc(meetupRef(db), { going: [MEMBER, OTHER] }));
      await assertFails(deleteDoc(meetupRef(db)));
      await assertFails(setDoc(meetupRef(asOther(), "m3"), meetup));
    });

    it("lets no client write the reminder, the repeat or pace groups (Run27 call 10)", async () => {
      /* The hourly sweep reads remindAt and repeatAt to decide what to send
         and what to plan: a member writing them could send a reminder now,
         stop one, or plan meet-ups week after week past the cap. Pace
         groups meet the word filter only in the callable. */
      const db = asMember();
      for (const patch of [
        { remindAt: Date.now() },
        { remindedAt: Date.now() },
        { repeatAt: Date.now() },
        { repeat: "weekly" },
        { paceGroups: "5:30 /km" },
      ]) {
        await assertFails(updateDoc(meetupRef(db), patch));
        await assertFails(setDoc(meetupRef(db, "m4"), { ...meetup, ...patch }));
      }
      // Anchored: the member still reads the meet-up the server wrote.
      await assertSucceeds(getDoc(meetupRef(db)));
    });
  });

  describe("renaming a Circle — the server's (Run27 call 11)", () => {
    it("refuses the owner renaming it directly", async () => {
      /* The renameGoalSpace callable holds the word filter, restriction and
         the owner check, and changes each member's journey link with the
         name. A direct write would skip all of them. */
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "goalSpaces", SPACE), {
          name: "Test space",
          title: "Spring half",
          ownerId: MEMBER,
          active: true,
        });
      });
      const db = asMember();
      await assertFails(
        updateDoc(doc(db, "goalSpaces", SPACE), { title: "Autumn 10K" })
      );
      await assertSucceeds(getDoc(doc(db, "goalSpaces", SPACE)));
    });
  });

  describe("events — the client-creatable subset", () => {
    it("accepts a member's own event of an allowed kind", async () => {
      await assertSucceeds(setDoc(eventRef(asMember()), validEvent()));
    });

    it("accepts every kind the rule lists, and no others", async () => {
      /* Enumerated rather than sampled: the list is the contract, and a
         kind quietly dropped from it would silently stop a feature. */
      const db = asMember();
      for (const kind of ["joined", "session_completed", "routine_shared"]) {
        await assertSucceeds(
          setDoc(eventRef(db, `ok-${kind}`), validEvent({ kind }))
        );
      }
      for (const kind of [
        "cheered",
        "weekly_check_in",
        "milestone",
        "needs_support",
        "arbitrary",
      ]) {
        await assertFails(
          setDoc(eventRef(db, `no-${kind}`), validEvent({ kind }))
        );
      }
    });

    it("keeps a cheer server-only", async () => {
      /* Called out separately from the sweep above because it is the one
         with a live server owner: `circleWeek` writes one document a member
         a day, and a client's own would cheer twice, or for someone else. */
      await assertFails(
        setDoc(
          eventRef(asMember(), `cheer_${OTHER}_2027-01-01`),
          validEvent({ kind: "cheered" })
        )
      );
    });

    it("keeps what the Circle sees of a member's week server-only", async () => {
      const mine = doc(asMember(), "goalSpaces", SPACE, "members", MEMBER);
      for (const change of [
        { week: { weekKey: "2026-12-28", planned: 7 } },
        { status: { weekKey: "2026-12-28", value: "push", at: 1 } },
        { sharesWeek: false },
      ])
        await assertFails(updateDoc(mine, change));
    });

    it("refuses a non-member's event", async () => {
      await assertFails(
        setDoc(eventRef(asOther()), validEvent({ uid: OTHER }))
      );
    });

    it("refuses an event once the Circle has ended (active: false)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await updateDoc(doc(ctx.firestore(), "goalSpaces", SPACE), {
          active: false,
        });
      });
      await assertFails(setDoc(eventRef(asMember()), validEvent()));
    });

    it("stops a member posting an event as somebody else", async () => {
      // The uid binding: without it a member could forge another member's
      // activity into the shared feed.
      await assertFails(
        setDoc(eventRef(asMember()), validEvent({ uid: OTHER }))
      );
    });

    it("refuses server-written fields smuggled in by the client", async () => {
      /* `supporterIds`, who cheered, is server-owned; the `hasOnly`
         allowlist is what keeps it that way. Asserted with the exact
         field name the rule's comment names, plus arbitrary ones. */
      const db = asMember();
      await assertFails(
        setDoc(eventRef(db, "f1"), validEvent({ weeklyFocus: "consistency" }))
      );
      await assertFails(
        setDoc(eventRef(db, "f2"), validEvent({ supporterIds: [OTHER] }))
      );
      await assertFails(
        setDoc(eventRef(db, "f3"), validEvent({ somethingElse: 1 }))
      );
      // Admission is a server transaction's receipt, never a caller's way
      // to exempt their own events from the per-Circle allowance.
      await assertFails(
        setDoc(
          eventRef(db, "forged-receipt"),
          validEvent({ _rateLimitAccepted: true })
        )
      );
      await assertSucceeds(
        setDoc(eventRef(db, "receipt-update"), validEvent())
      );
      await assertFails(
        updateDoc(eventRef(db, "receipt-update"), { _rateLimitAccepted: true })
      );
    });

    it("caps text at 200 characters, and accepts exactly 200", async () => {
      // The pair matters: a cap tested only from above could be off by one
      // in the direction that silently rejects legitimate text.
      const db = asMember();
      await assertSucceeds(
        setDoc(eventRef(db, "t200"), validEvent({ text: "x".repeat(200) }))
      );
      await assertFails(
        setDoc(eventRef(db, "t201"), validEvent({ text: "x".repeat(201) }))
      );
    });

    it("refuses text that is not a string", async () => {
      await assertFails(
        setDoc(eventRef(asMember(), "tnum"), validEvent({ text: 42 }))
      );
    });

    it("takes createdAt as the writer's clock, never one ahead of the server's", async () => {
      /* The timeline orders by createdAt (survey item 20): a future one
         pinned an event above every other. */
      const HOUR = 3_600_000;
      await assertFails(
        setDoc(
          eventRef(asMember(), "future"),
          validEvent({ createdAt: Date.now() + 24 * HOUR })
        )
      );
      for (const bad of ["2026-10-20", serverTimestamp(), null]) {
        await assertFails(
          setDoc(eventRef(asMember(), "bad"), validEvent({ createdAt: bad }))
        );
      }
      await assertFails(
        setDoc(eventRef(asMember(), "missing"), {
          id: "missing",
          uid: MEMBER,
          kind: "session_completed",
        })
      );
      // Queued offline and sent later: older than the server's time, and true.
      await assertSucceeds(
        setDoc(
          eventRef(asMember(), "queued"),
          validEvent({ createdAt: Date.now() - 6 * HOUR })
        )
      );
    });

    it("accepts text: null, the shape a text-less event was written with", async () => {
      await assertSucceeds(
        setDoc(eventRef(asMember(), "tnull"), validEvent({ text: null }))
      );
    });

    it("refuses a member whose account is mid-deletion", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "accountDeletionRequests", MEMBER), {
          uid: MEMBER,
          status: "running",
        });
      });
      await assertFails(setDoc(eventRef(asMember(), "frozen"), validEvent()));
    });

    it("makes events append-only", async () => {
      /* No update, no delete — a member cannot retract or rewrite what the
         space has already seen. Seeded past the create rule so the denial
         is about update/delete rather than about creation. */
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), "goalSpaces", SPACE, "events", "seeded"),
          { id: "seeded", uid: MEMBER, kind: "session_completed" }
        );
      });
      const db = asMember();
      await assertFails(updateDoc(eventRef(db, "seeded"), { kind: "joined" }));
      await assertFails(deleteDoc(eventRef(db, "seeded")));
    });

    it("lets a member read events and a non-member not", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), "goalSpaces", SPACE, "events", "seeded"),
          { id: "seeded", uid: MEMBER, kind: "session_completed" }
        );
      });
      await assertSucceeds(getDoc(eventRef(asMember(), "seeded")));
      await assertFails(getDoc(eventRef(asOther(), "seeded")));
    });

    it("refuses an unauthenticated caller outright", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), "goalSpaces", SPACE, "events", "seeded"),
          { id: "seeded", uid: MEMBER, kind: "session_completed" }
        );
      });
      const db = env.unauthenticatedContext().firestore();
      await assertFails(getDoc(eventRef(db, "seeded")));
      await assertFails(setDoc(eventRef(db, "anon"), validEvent()));
    });

    it("accepts weekKey as null — what publishEvent sends — or a YYYY-MM-DD week", async () => {
      const db = asMember();
      await assertSucceeds(
        setDoc(eventRef(db, "wk-null"), validEvent({ weekKey: null }))
      );
      await assertSucceeds(
        setDoc(eventRef(db, "wk-date"), validEvent({ weekKey: "2026-08-30" }))
      );
    });

    it("refuses a weekKey that is not a date key", async () => {
      // The field is member-readable; without a shape it is a second free
      // text slot beside the one the 200-char cap bounds.
      const db = asMember();
      for (const [i, weekKey] of [
        "2026/08/30",
        "30-08-2026",
        "x".repeat(300),
        42,
      ].entries()) {
        await assertFails(
          setDoc(eventRef(db, `wk-bad-${i}`), validEvent({ weekKey }))
        );
      }
    });

    it("bounds id at 64 chars and requires a string", async () => {
      const db = asMember();
      await assertSucceeds(
        setDoc(eventRef(db, "id-64"), validEvent({ id: "i".repeat(64) }))
      );
      await assertFails(
        setDoc(eventRef(db, "id-65"), validEvent({ id: "i".repeat(65) }))
      );
      await assertFails(setDoc(eventRef(db, "id-num"), validEvent({ id: 7 })));
    });
  });

  describe("server-only ledgers", () => {
    beforeEach(async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "scanUsage", MEMBER), { count: 3 });
        await setDoc(doc(db, "trialLedger", MEMBER), { grantedAt: 1 });
        await setDoc(doc(db, "globalRestrictedUids", MEMBER), { at: 1 });
        await setDoc(doc(db, "goalSpaceInvites", "ABC123"), { spaceId: SPACE });
        await setDoc(doc(db, "config", "app"), { minVersion: "1.0.0" });
      });
    });

    it("shows a user their own scan quota and nobody else's", async () => {
      /* The quota indicator reads this. Writes are Admin-SDK only — a
         client write would reset the counter and uncap Gemini spend,
         which is the one bug in this file with a direct cash cost. */
      await assertSucceeds(getDoc(doc(asMember(), "scanUsage", MEMBER)));
      await assertFails(getDoc(doc(asOther(), "scanUsage", MEMBER)));
      await assertFails(
        setDoc(doc(asMember(), "scanUsage", MEMBER), { count: 0 })
      );
    });

    it("hides the trial ledger from its own subject", async () => {
      /* Deliberately stricter than scanUsage: the tombstone outlives
         account deletion so the 7-day trial cannot be re-farmed by
         self-deleting and re-onboarding. The owner has no read either.
         No rule names it since Compat1 (19 December 2026): the default
         deny holds it. */
      await assertFails(getDoc(doc(asMember(), "trialLedger", MEMBER)));
      await assertFails(
        setDoc(doc(asMember(), "trialLedger", MEMBER), { grantedAt: 0 })
      );
      await assertFails(deleteDoc(doc(asMember(), "trialLedger", MEMBER)));
    });

    it("keeps the retired crews and weights closed to everyone", async () => {
      /* Their rules went with Compat1: crews were retired on 20 July 2026
         and nothing in the app ever wrote a person's `weights`. With no
         rule, the default deny refuses every read and write, the owner's
         included. */
      for (const ref of [
        doc(asMember(), "groups", "crew-1"),
        doc(asMember(), "groups", "crew-1", "members", MEMBER),
        doc(asMember(), "users", MEMBER, "weights", "w-1"),
      ]) {
        await assertFails(getDoc(ref));
        await assertFails(setDoc(ref, { at: 1 }));
      }
    });

    it("lets a restricted user see their own marker but not clear it", async () => {
      // Self-service un-restriction would make the moderation flag
      // decorative.
      await assertSucceeds(
        getDoc(doc(asMember(), "globalRestrictedUids", MEMBER))
      );
      await assertFails(getDoc(doc(asOther(), "globalRestrictedUids", MEMBER)));
      await assertFails(
        deleteDoc(doc(asMember(), "globalRestrictedUids", MEMBER))
      );
    });

    it("keeps invite codes unreadable", async () => {
      /* A bearer index: a client read lets anyone enumerate codes and
         walk into private spaces. Denied for members too — knowing one
         space does not entitle you to the code table. */
      await assertFails(getDoc(doc(asMember(), "goalSpaceInvites", "ABC123")));
      await assertFails(
        setDoc(doc(asMember(), "goalSpaceInvites", "NEW999"), {
          spaceId: SPACE,
        })
      );
    });

    it("serves config to signed-in clients, read-only", async () => {
      await assertSucceeds(getDoc(doc(asMember(), "config", "app")));
      await assertFails(
        setDoc(doc(asMember(), "config", "app"), { minVersion: "99.0.0" })
      );
      await assertFails(
        getDoc(doc(env.unauthenticatedContext().firestore(), "config", "app"))
      );
    });
  });
});
