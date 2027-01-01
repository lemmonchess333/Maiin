/**
 * Firestore rules unit tests — the owner-only user subcollections that had
 * no rules test, the block list, and the server-written space-post children.
 *
 * Every block here is short and reads as obviously right — `allow read: if
 * isOwner(uid)` needs no explanation — which is exactly why none had a test:
 * nothing executed them. A rule no test executes is a comment, and the
 * failure it would miss is silent: a later "helpful" widening of
 * progressPhotos or checkins to `request.auth != null` ships green. What
 * each block INTENDS, asserted:
 *
 *   - owner-writable, owner-readable (progressPhotos, progressCheckins,
 *     privacyZones, checkins, trainingBlocks, journeys,
 *     nutritionCommitments; blocks/{uid}/users): the owner reads and
 *     writes; another signed-in user and an unauthenticated caller can do
 *     neither.
 *   - customExercises, crossTraining, customIntervals: the owner's, each
 *     held to the shape the app writes; a deleted item leaves a mark that an
 *     ordinary write cannot replace, and no client removes the document.
 *   - shoes: the owner's, with a role that is one of the five or null.
 *   - errors: the owner creates and reads a crash report; nobody else can.
 *   - performance: owner-read; no client writes it, the owner included.
 *   - devices: server-only in both directions, owner included.
 *   - communityGoal: the community goal's credits, server-only in both
 *     directions, owner included. A client that could write its own
 *     credit, or delete one, could move the total everyone reads.
 *   - _engine: the server's own records. An account may read whether it is
 *     a moderator, by that one document; nothing else, and no writes.
 *   - hiddenPosts (App1 Q38): the owner reads, hides and unhides; the
 *     record is an id and a time; nobody else reads or writes it.
 *   - spaces/{id}/posts/{id}/likes and comments: any signed-in user reads,
 *     a comment only while its post is up; no client writes — not the
 *     liker, not the post's author.
 *
 * Same emulator-gated harness as the sibling specs, with its own projectId
 * so a parallel worker's clearFirestore() cannot wipe these seeds.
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
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  where,
} from "firebase/firestore";

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const REQUIRE_EMULATOR = process.env.REQUIRE_FIRESTORE_EMULATOR === "1";
if (REQUIRE_EMULATOR && !EMULATOR_HOST) {
  throw new Error(
    "FIRESTORE_EMULATOR_HOST is required when REQUIRE_FIRESTORE_EMULATOR=1."
  );
}
const suite = EMULATOR_HOST ? describe : describe.skip;

const OWNER = "osc-owner-uid";
const OTHER = "osc-other-uid";
const PROJECT_ID = "tropos-owner-subcollections-rules-test";

suite(
  "firestore.rules — owner subcollections, blocks, space-post children",
  () => {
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
    });

    const asOwner = () => env.authenticatedContext(OWNER).firestore();
    const asOther = () => env.authenticatedContext(OTHER).firestore();
    const asAnon = () => env.unauthenticatedContext().firestore();

    /** Seed past the rules so a denial is about the read/write under test. */
    const seed = (path: string, data: Record<string, unknown>) =>
      env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), path), data);
      });

    const unseed = (path: string) =>
      env.withSecurityRulesDisabled(async (ctx) => {
        await deleteDoc(doc(ctx.firestore(), path));
      });

    describe("settings/emailState — server writes only (App1 Q55)", () => {
      // The unsubscribe token every chosen email links with, and what has
      // been sent. A client that could write it could reset what was sent,
      // or set its own token; its owner may still read it.
      const path = `users/${OWNER}/settings/emailState`;

      it("owner reads it, and cannot create, change or erase it", async () => {
        const ref = doc(asOwner(), path);
        await assertFails(setDoc(ref, { unsubscribeToken: "x".repeat(43) }));
        await seed(path, {
          unsubscribeToken: "T".repeat(43),
          weeklyReview: { key: "2026-11-09", state: "sent" },
        });
        await assertSucceeds(getDoc(ref));
        await assertFails(updateDoc(ref, { weeklyReview: null }));
        await assertFails(
          setDoc(ref, { unsubscribeToken: "y".repeat(43) }, { merge: true })
        );
        await assertFails(deleteDoc(ref));
      });

      it("nobody else reads or writes it", async () => {
        await seed(path, { unsubscribeToken: "T".repeat(43) });
        for (const db of [asOther(), asAnon()]) {
          await assertFails(getDoc(doc(db, path)));
          await assertFails(setDoc(doc(db, path), { unsubscribeToken: "z" }));
        }
      });

      it("the owner's other settings stay theirs to write", async () => {
        await assertSucceeds(
          setDoc(doc(asOwner(), `users/${OWNER}/settings/reminders`), {
            reviewEnabled: true,
          })
        );
      });
    });

    describe.each(["challengeAnnouncement", "challengeReminder"])(
      "%s ledger — server writes only",
      (prefix) => {
        const path = `users/${OWNER}/settings/${prefix}-2026-11`;

        it.each([false, true])(
          "owner cannot create, update or erase a delivery claim (deleting=%s)",
          async (deleting) => {
            if (deleting)
              await seed(`accountDeletionRequests/${OWNER}`, {
                status: "running",
              });
            const ref = doc(asOwner(), path);
            await assertFails(setDoc(ref, { status: "sent" }));
            await seed(path, {
              status: "sending",
              attemptId: "server-attempt",
            });
            await assertSucceeds(getDoc(ref));
            await assertFails(updateDoc(ref, { status: "retryable" }));
            await assertFails(deleteDoc(ref));
            for (const db of [asOther(), asAnon()]) {
              await assertFails(getDoc(doc(db, path)));
              await assertFails(setDoc(doc(db, path), { status: "sent" }));
              await assertFails(deleteDoc(doc(db, path)));
            }
          }
        );

        it("ordinary push settings stay owner-writable", async () => {
          const ref = doc(asOwner(), `users/${OWNER}/settings/push`);
          await assertSucceeds(
            setDoc(ref, { enabled: true, challenges: false })
          );
          await assertSucceeds(
            updateDoc(ref, { challenges: true, challengeReminders: true })
          );
          await assertSucceeds(getDoc(ref));
          await assertSucceeds(deleteDoc(ref));
        });

        it("ordinary push settings still respect account deletion", async () => {
          await seed(`accountDeletionRequests/${OWNER}`, { status: "running" });
          const path = `users/${OWNER}/settings/push`;
          await assertFails(setDoc(doc(asOwner(), path), { enabled: true }));
          await seed(path, { enabled: false });
          await assertFails(updateDoc(doc(asOwner(), path), { enabled: true }));
          await assertFails(deleteDoc(doc(asOwner(), path)));
        });
      }
    );

    /* hourlyPropsBundle reads every settings document whose
       `propsBundleDueAt` has passed, a thousand at a time, oldest first.
       A thousand such documents under one account kept every real bundle
       out of that read, so the field is the server's, and so are the
       bundle and the push budget themselves. */
    describe("the props bundle and the push budget: server writes only", () => {
      it.each(["propsBundle", "pushBudget"])(
        "the owner reads %s and cannot create, change or delete it",
        async (name) => {
          const path = `users/${OWNER}/settings/${name}`;
          const ref = doc(asOwner(), path);
          await assertFails(setDoc(ref, { entries: [] }));
          await seed(path, { day: "2026-11-18", count: 1 });
          await assertSucceeds(getDoc(ref));
          await assertFails(updateDoc(ref, { count: 0 }));
          await assertFails(deleteDoc(ref));
          await assertFails(getDoc(doc(asOther(), path)));
        }
      );

      it("no settings document of the owner's may carry a bundle's due time", async () => {
        const due = new Date(0);
        for (const name of ["push", "p0", "reminders"]) {
          await assertFails(
            setDoc(doc(asOwner(), `users/${OWNER}/settings/${name}`), {
              propsBundleDueAt: due,
            })
          );
        }
        const ref = doc(asOwner(), `users/${OWNER}/settings/push`);
        await assertSucceeds(setDoc(ref, { enabled: true }));
        await assertFails(updateDoc(ref, { propsBundleDueAt: due }));
        await assertSucceeds(updateDoc(ref, { enabled: false }));
        // An ordinary settings document is still the owner's to delete.
        await assertSucceeds(deleteDoc(ref));
      });
    });

    describe("owner-only subcollections — owner reads and writes, nobody else", () => {
      const OWNER_WRITABLE = [
        "progressPhotos",
        "progressCheckins",
        "privacyZones",
        "checkins",
        "trainingBlocks",
        "nutritionCommitments",
      ];

      for (const sub of OWNER_WRITABLE) {
        const path = `users/${OWNER}/${sub}/d1`;

        it(`${sub}: the owner creates, reads, updates and deletes`, async () => {
          const ref = doc(asOwner(), path);
          await assertSucceeds(setDoc(ref, { createdAt: 1 }));
          await assertSucceeds(getDoc(ref));
          await assertSucceeds(updateDoc(ref, { createdAt: 2 }));
          await assertSucceeds(deleteDoc(ref));
        });

        it(`${sub}: another signed-in user can neither read nor write`, async () => {
          await seed(path, { createdAt: 1 });
          const ref = doc(asOther(), path);
          await assertFails(getDoc(ref));
          await assertFails(setDoc(ref, { createdAt: 2 }));
          await assertFails(deleteDoc(ref));
        });

        it(`${sub}: an unauthenticated caller can neither read nor write`, async () => {
          await seed(path, { createdAt: 1 });
          const ref = doc(asAnon(), path);
          await assertFails(getDoc(ref));
          await assertFails(setDoc(ref, { createdAt: 2 }));
          await assertFails(deleteDoc(ref));
        });
      }
    });

    it("journeys: the owner reads their list of Circles, and only the server writes it", async () => {
      const path = `users/${OWNER}/journeys/c1`;
      await seed(path, { goalSpaceId: "c1" });
      const own = doc(asOwner(), path);
      await assertSucceeds(getDoc(own));
      await assertFails(updateDoc(own, { goalSpaceId: "c2" }));
      await assertFails(deleteDoc(own));
      await assertFails(
        setDoc(doc(asOwner(), `users/${OWNER}/journeys/c2`), { createdAt: 1 })
      );
      for (const db of [asOther(), asAnon()]) {
        await assertFails(getDoc(doc(db, path)));
        await assertFails(setDoc(doc(db, path), { createdAt: 1 }));
      }
    });

    describe("what a person adds for themselves", () => {
      const EXERCISE = {
        name: "Belt Squat",
        category: "Legs",
        muscleGroup: "Quadriceps & Glutes",
        equipment: "Machine",
        caloriesPerMinute: 6.5,
        createdAtMs: 1,
      };
      const SESSION = {
        date: "2026-12-28",
        sport: "bike",
        effort: "easy",
        durationMin: 45,
        createdAtMs: 1,
      };
      const SPEC = { reps: 5, workDistance: 1000, restDuration: 90 };
      const INTERVAL = { name: "Track", spec: SPEC, createdAtMs: 1 };
      /** What the app writes, with nothing given and with everything, and
       *  what no version of it does. */
      const LISTS: {
        folder: string;
        item: Record<string, unknown>;
        full: Record<string, unknown>;
        refused: Record<string, unknown>[];
      }[] = [
        {
          folder: "customExercises",
          item: EXERCISE,
          full: {
            ...EXERCISE,
            name: "x".repeat(60),
            mechanic: "isolation",
            tip: "x".repeat(160),
          },
          refused: [
            { name: "" },
            { name: "x".repeat(61) },
            { name: 5 },
            { category: "Neck" },
            { equipment: "Rocks" },
            { muscleGroup: "x".repeat(61) },
            { caloriesPerMinute: 0 },
            { caloriesPerMinute: 51 },
            { mechanic: "compound" },
            { tip: "x".repeat(161) },
          ],
        },
        {
          folder: "crossTraining",
          item: SESSION,
          full: {
            ...SESSION,
            distanceM: 22000,
            avgHr: 131,
            note: "x".repeat(140),
          },
          refused: [
            { date: "28 Dec" },
            { sport: "golf" },
            { effort: "max" },
            { durationMin: 0 },
            { durationMin: 601 },
            { distanceM: 0 },
            { distanceM: 2000001 },
            { avgHr: 39 },
            { avgHr: 231 },
            { note: "x".repeat(141) },
          ],
        },
        {
          folder: "customIntervals",
          item: INTERVAL,
          full: {
            ...INTERVAL,
            name: "x".repeat(48),
            spec: {
              reps: 30,
              workDuration: 180,
              workPace: 230,
              restDuration: 600,
              warmupDuration: 600,
              cooldownDuration: 300,
            },
          },
          refused: [
            { name: "x".repeat(49) },
            { spec: "5 x 1 km" },
            { spec: { ...SPEC, reps: 0 } },
            { spec: { ...SPEC, reps: 31 } },
            { spec: { ...SPEC, workDuration: 180 } },
            { spec: { reps: 5, restDuration: 90 } },
            { spec: { ...SPEC, workDistance: 100001 } },
            { spec: { ...SPEC, restDuration: 9 } },
            { spec: { ...SPEC, workPace: 3601 } },
            { spec: { ...SPEC, music: "loud" } },
          ],
        },
      ];

      describe.each(LISTS)("$folder", ({ folder, item, full, refused }) => {
        const path = `users/${OWNER}/${folder}/custom-1`;
        const mine = () => doc(asOwner(), path);

        it("is the owner's to add to, read and change", async () => {
          await assertSucceeds(setDoc(mine(), item));
          await assertSucceeds(getDoc(mine()));
          await assertSucceeds(
            getDocs(collection(asOwner(), `users/${OWNER}/${folder}`))
          );
          await assertSucceeds(setDoc(mine(), full));
        });

        it("is nobody else's to read or write", async () => {
          await seed(path, item);
          for (const db of [asOther(), asAnon()]) {
            await assertFails(getDoc(doc(db, path)));
            await assertFails(
              getDocs(collection(db, `users/${OWNER}/${folder}`))
            );
            await assertFails(setDoc(doc(db, path), item));
            await assertFails(
              setDoc(doc(db, path), { deletedAt: serverTimestamp() })
            );
            await assertFails(deleteDoc(doc(db, path)));
          }
        });

        it("holds an item to the shape the app writes", async () => {
          for (const wrong of [
            ...refused,
            { createdAtMs: "today" },
            { createdAtMs: -1 },
            { somethingElse: true },
          ])
            await assertFails(setDoc(mine(), { ...item, ...wrong }));
          for (const field of Object.keys(item)) {
            const { [field]: _gone, ...rest } = item;
            await assertFails(setDoc(mine(), rest));
          }
          await assertFails(
            setDoc(doc(asOwner(), `users/${OWNER}/${folder}/a b`), item)
          );
        });

        it("keeps a deleted item deleted, whichever phone writes next", async () => {
          await seed(path, item);
          await assertSucceeds(
            setDoc(mine(), { deletedAt: serverTimestamp() })
          );
          await assertFails(setDoc(mine(), item));
          await assertFails(setDoc(mine(), item, { merge: true }));
          await assertFails(updateDoc(mine(), item));
          await assertFails(deleteDoc(mine()));
          // Deleted on two phones: the second mark is no harm.
          await assertSucceeds(
            setDoc(mine(), { deletedAt: serverTimestamp() })
          );
        });

        it("takes one back from a backup, and a change to it after", async () => {
          await seed(path, { deletedAt: new Date(0) });
          await assertSucceeds(
            setDoc(mine(), { ...item, deletedAt: null }, { merge: true })
          );
          await assertSucceeds(setDoc(mine(), full));
        });

        it("takes no mark but the server's own time, alone", async () => {
          await seed(path, item);
          await assertFails(setDoc(mine(), { deletedAt: new Date(0) }));
          await assertFails(
            setDoc(mine(), { ...item, deletedAt: serverTimestamp() })
          );
          await assertFails(deleteDoc(mine()));
        });

        it("is frozen while the account is being deleted", async () => {
          await seed(path, item);
          await seed(`accountDeletionRequests/${OWNER}`, { status: "running" });
          await assertFails(setDoc(mine(), item));
          await assertFails(setDoc(mine(), { deletedAt: serverTimestamp() }));
          await assertFails(
            setDoc(doc(asOwner(), `users/${OWNER}/${folder}/new`), item)
          );
        });
      });
    });

    describe("users/{uid}/shoes — a pair, and what it is for", () => {
      const path = `users/${OWNER}/shoes/s1`;
      const PAIR = { name: "Pegasus", totalKm: 120 };

      it("takes each role, none, and one taken off", async () => {
        const ref = doc(asOwner(), path);
        await assertSucceeds(setDoc(ref, PAIR));
        for (const role of [
          "daily",
          "tempo",
          "race",
          "trail",
          "recovery",
          null,
        ])
          await assertSucceeds(updateDoc(ref, { role }));
        await assertSucceeds(updateDoc(ref, { totalKm: 130 }));
        await assertSucceeds(deleteDoc(ref));
      });

      it("refuses any other role, and anybody else", async () => {
        await seed(path, PAIR);
        for (const role of ["slippers", 1, ["race"]]) {
          await assertFails(updateDoc(doc(asOwner(), path), { role }));
          await assertFails(
            setDoc(doc(asOwner(), `users/${OWNER}/shoes/s2`), { ...PAIR, role })
          );
        }
        for (const db of [asOther(), asAnon()]) {
          await assertFails(getDoc(doc(db, path)));
          await assertFails(updateDoc(doc(db, path), { role: "race" }));
        }
      });

      it("is frozen while the account is being deleted", async () => {
        await seed(path, PAIR);
        await seed(`accountDeletionRequests/${OWNER}`, { status: "running" });
        const ref = doc(asOwner(), path);
        await assertFails(updateDoc(ref, { role: "race" }));
        await assertFails(deleteDoc(ref));
      });
    });

    describe("users/{uid}/errors — owner creates and reads crash reports", () => {
      // The append-only half (no owner update or delete) is pinned beside the
      // Diagnostics read in firestore.rules.test.ts.
      const path = `users/${OWNER}/errors/e1`;

      it("the owner logs a crash and reads it back", async () => {
        const ref = doc(asOwner(), path);
        await assertSucceeds(setDoc(ref, { message: "boom", createdAt: 1 }));
        await assertSucceeds(getDoc(ref));
      });

      it("nobody else can read, or plant into, another user's crash log", async () => {
        await seed(path, { message: "boom", createdAt: 1 });
        for (const db of [asOther(), asAnon()]) {
          await assertFails(getDoc(doc(db, path)));
          await assertFails(
            setDoc(doc(db, `users/${OWNER}/errors/e2`), {
              message: "planted",
              createdAt: 1,
            })
          );
        }
      });
    });

    describe("users/{uid}/performance — server-written, owner-read", () => {
      const path = `users/${OWNER}/performance/2026-08-31`;

      it("the owner reads a week; another user and an anonymous caller cannot", async () => {
        await seed(path, { performanceIndex: 72 });
        await assertSucceeds(getDoc(doc(asOwner(), path)));
        await assertFails(getDoc(doc(asOther(), path)));
        await assertFails(getDoc(doc(asAnon(), path)));
      });

      it("no client writes it — the owner included", async () => {
        // A writable index would let a user forge the score the rollup owns.
        await seed(path, { performanceIndex: 72 });
        for (const db of [asOwner(), asOther(), asAnon()]) {
          await assertFails(setDoc(doc(db, path), { performanceIndex: 100 }));
          await assertFails(deleteDoc(doc(db, path)));
        }
      });
    });

    describe("users/{uid}/medals — server-written, owner-read (Soc15)", () => {
      const path = `users/${OWNER}/medals/monthly-2026-11-01`;
      const medal = {
        challengeId: "monthly-2026-11-01",
        name: "November Mileage",
        metric: "total_km",
        tier: "silver",
        value: 31.2,
      };

      it("the owner reads a medal; another user and an anonymous caller cannot", async () => {
        await seed(path, medal);
        await assertSucceeds(getDoc(doc(asOwner(), path)));
        await assertFails(getDoc(doc(asOther(), path)));
        await assertFails(getDoc(doc(asAnon(), path)));
      });

      it("no client writes one — the owner included", async () => {
        // A writable medal would let a person award themselves gold.
        await seed(path, medal);
        for (const db of [asOwner(), asOther(), asAnon()]) {
          await assertFails(setDoc(doc(db, path), { ...medal, tier: "gold" }));
          await assertFails(updateDoc(doc(db, path), { tier: "gold" }));
          await assertFails(deleteDoc(doc(db, path)));
        }
        await assertFails(
          setDoc(doc(asOwner(), `users/${OWNER}/medals/weekly-new`), medal)
        );
      });
    });

    describe("users/{uid}/devices — server-only in both directions", () => {
      const path = `users/${OWNER}/devices/token-hash-a`;

      it("owner, another user and an anonymous caller are all denied read and write", async () => {
        await seed(path, { token: "fcm-token" });
        for (const db of [asOwner(), asOther(), asAnon()]) {
          await assertFails(getDoc(doc(db, path)));
          await assertFails(setDoc(doc(db, path), { token: "forged" }));
          await assertFails(deleteDoc(doc(db, path)));
        }
      });
    });

    describe("users/{uid}/communityGoal — server-only in both directions", () => {
      const goal = "group-goal-2026-11-01";
      const credit = `users/${OWNER}/communityGoal/${goal}_run-1`;
      const tally = `users/${OWNER}/communityGoal/${goal}`;

      it("owner, another user and an anonymous caller are all denied read and write", async () => {
        await seed(credit, { challengeId: goal, runId: "run-1", meters: 5000 });
        await seed(tally, { challengeId: goal, runs: 1, meters: 5000 });
        for (const db of [asOwner(), asOther(), asAnon()]) {
          for (const path of [credit, tally]) {
            await assertFails(getDoc(doc(db, path)));
            await assertFails(setDoc(doc(db, path), { meters: 500000 }));
            await assertFails(deleteDoc(doc(db, path)));
          }
        }
        await assertFails(
          setDoc(doc(asOwner(), `users/${OWNER}/communityGoal/${goal}_run-2`), {
            challengeId: goal,
            runId: "run-2",
            meters: 5000,
          })
        );
      });
    });

    describe("users/{uid}/_engine — a moderator's own record, and nothing else", () => {
      const engine = `users/${OWNER}/_engine`;
      const role = { role: "moderator", addedBy: "tropos-owner" };

      beforeEach(async () => {
        await seed(`${engine}/moderator`, role);
        await seed(`${engine}/identityRemoval`, { startedAt: 1 });
      });

      it("the account reads its own; nobody else reads it", async () => {
        await assertSucceeds(getDoc(doc(asOwner(), `${engine}/moderator`)));
        await assertFails(getDoc(doc(asOther(), `${engine}/moderator`)));
        await assertFails(getDoc(doc(asAnon(), `${engine}/moderator`)));
      });

      it("an account that is not one reads that it has no record", async () => {
        await assertSucceeds(
          getDoc(doc(asOther(), `users/${OTHER}/_engine/moderator`))
        );
      });

      it("nobody lists the collection or reads the server's other records", async () => {
        for (const db of [asOwner(), asOther(), asAnon()]) {
          await assertFails(getDocs(collection(db, engine)));
          await assertFails(
            getDocs(
              query(collection(db, engine), where("role", "==", "moderator"))
            )
          );
          await assertFails(
            getDocs(
              query(
                collectionGroup(db, "_engine"),
                where("role", "==", "moderator")
              )
            )
          );
          await assertFails(getDoc(doc(db, `${engine}/identityRemoval`)));
        }
      });

      it("no client writes one — its own account included", async () => {
        // Whoever could write this would be a moderator.
        for (const db of [asOwner(), asOther(), asAnon()]) {
          await assertFails(setDoc(doc(db, `${engine}/moderator`), role));
          await assertFails(
            updateDoc(doc(db, `${engine}/moderator`), { addedBy: "me" })
          );
          await assertFails(deleteDoc(doc(db, `${engine}/moderator`)));
          await assertFails(
            setDoc(doc(db, `users/${OTHER}/_engine/moderator`), role)
          );
        }
      });
    });

    describe("blocks/{uid}/users/{targetUid}", () => {
      const path = `blocks/${OWNER}/users/${OTHER}`;

      it("the blocker writes, reads and lifts a block", async () => {
        const ref = doc(asOwner(), path);
        await assertSucceeds(setDoc(ref, { blockedAt: 1 }));
        await assertSucceeds(getDoc(ref));
        await assertSucceeds(deleteDoc(ref));
      });

      it("the blocked user cannot see, alter or remove the block against them", async () => {
        // A block must be invisible to its target: a readable list tells a
        // user who blocked them, and a writable one lets them lift it.
        await seed(path, { blockedAt: 1 });
        const ref = doc(asOther(), path);
        await assertFails(getDoc(ref));
        await assertFails(setDoc(ref, { blockedAt: 2 }));
        await assertFails(deleteDoc(ref));
      });

      it("an unauthenticated caller can neither read nor write a block", async () => {
        await seed(path, { blockedAt: 1 });
        const ref = doc(asAnon(), path);
        await assertFails(getDoc(ref));
        await assertFails(setDoc(ref, { blockedAt: 2 }));
        await assertFails(deleteDoc(ref));
      });
    });

    describe("users/{uid}/hiddenPosts — the owner's own list, an id and a time (App1 Q38)", () => {
      const path = `users/${OWNER}/hiddenPosts/act-1`;

      it("the owner hides a post, reads the list and unhides it", async () => {
        const ref = doc(asOwner(), path);
        await assertSucceeds(
          setDoc(ref, { hiddenAt: serverTimestamp(), authorId: OTHER })
        );
        await assertSucceeds(getDoc(ref));
        // Hidden again (Undo after Unhide): the record is written again.
        await assertSucceeds(setDoc(ref, { hiddenAt: serverTimestamp() }));
        await assertSucceeds(deleteDoc(ref));
      });

      it("the record holds only the time it was hidden and the author's id", async () => {
        const ref = doc(asOwner(), path);
        await assertFails(
          setDoc(ref, {
            hiddenAt: serverTimestamp(),
            authorId: OTHER,
            authorName: "Maya",
          })
        );
        await assertFails(setDoc(ref, { hiddenAt: 1 }));
        await assertFails(
          setDoc(ref, { hiddenAt: serverTimestamp(), authorId: "" })
        );
        await assertFails(
          setDoc(ref, { hiddenAt: serverTimestamp(), authorId: 7 })
        );
      });

      it("nobody else reads or writes it, the author of the post included", async () => {
        await seed(path, { hiddenAt: 1, authorId: OTHER });
        for (const db of [asOther(), asAnon()]) {
          const ref = doc(db, path);
          await assertFails(getDoc(ref));
          await assertFails(setDoc(ref, { hiddenAt: serverTimestamp() }));
          await assertFails(deleteDoc(ref));
        }
      });

      it("the owner writes nothing once the account is being deleted", async () => {
        await seed(`accountDeletionRequests/${OWNER}`, { status: "running" });
        await seed(path, { hiddenAt: 1 });
        const ref = doc(asOwner(), path);
        await assertFails(setDoc(ref, { hiddenAt: serverTimestamp() }));
        await assertFails(deleteDoc(ref));
      });
    });

    describe("spaces/{id}/posts/{id}/likes and comments — signed-in read, server-only write", () => {
      const post = "spaces/runners/posts/p1";
      const like = `${post}/likes/${OTHER}`;
      const comment = `${post}/comments/c1`;

      beforeEach(async () => {
        await seed(post, {
          authorId: OWNER,
          authorName: "Owner",
          body: "Long run done.",
          likeCount: 1,
          commentCount: 1,
        });
        await seed(like, { createdAt: 1 });
        await seed(comment, { authorId: OTHER, text: "Nice.", createdAt: 1 });
      });

      it("any signed-in user reads a like and a comment; an anonymous caller cannot", async () => {
        for (const db of [asOwner(), asOther()]) {
          await assertSucceeds(getDoc(doc(db, like)));
          await assertSucceeds(getDoc(doc(db, comment)));
        }
        await assertFails(getDoc(doc(asAnon(), like)));
        await assertFails(getDoc(doc(asAnon(), comment)));
      });

      it("nobody reads a comment while its post is down", async () => {
        const db = asOther();
        const comments = `${post}/comments`;
        await assertSucceeds(getDocs(collection(db, comments)));
        await unseed(post);
        for (const reader of [asOwner(), db]) {
          await assertFails(getDoc(doc(reader, comment)));
          await assertFails(getDocs(collection(reader, comments)));
        }
      });

      it("no client writes a like — not the liker, not the post's author", async () => {
        // The callable flips the like doc and the post's likeCount in one
        // transaction; a direct write would leave the two disagreeing.
        await assertFails(setDoc(doc(asOther(), like), { createdAt: 2 }));
        await assertFails(deleteDoc(doc(asOther(), like)));
        await assertFails(
          setDoc(doc(asOwner(), `${post}/likes/${OWNER}`), { createdAt: 1 })
        );
        await assertFails(deleteDoc(doc(asOwner(), like)));
      });

      it("no client writes a comment — not its author, not the post's author", async () => {
        await assertFails(
          setDoc(doc(asOther(), `${post}/comments/c2`), {
            authorId: OTHER,
            text: "planted",
            createdAt: 1,
          })
        );
        await assertFails(
          updateDoc(doc(asOther(), comment), { text: "edited" })
        );
        await assertFails(deleteDoc(doc(asOther(), comment)));
        await assertFails(deleteDoc(doc(asOwner(), comment)));
      });
    });
  }
);
