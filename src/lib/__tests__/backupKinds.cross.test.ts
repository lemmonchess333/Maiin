/**
 * A Tropos backup is what a person keeps when they delete their account, so
 * every collection the deletion erases is either in the backup or named here
 * with why it is not. A new collection has to be decided about.
 */
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { BACKUP_KINDS } from "@/lib/backupFormat";

const require = createRequire(import.meta.url);
const { USER_SUBCOLLECTIONS } =
  require("../../../functions/accountDeletion.js") as {
    USER_SUBCOLLECTIONS: readonly string[];
  };

/** The person's own, and said to be missing where the backup is exported
 *  and where the account is deleted. */
const SAID_TO_BE_LEFT_OUT = [
  // Photos, and the check-ins that point at them.
  "progressPhotos",
  "progressCheckins",
  // The plan, and what is set or promised against it.
  "programState",
  "trainingBlocks",
  "journeys",
  "nutritionCommitments",
];

/** Settings of this account and this phone, or drawn around a home. */
const SETTINGS = ["settings", "devices", "privacyZones", "hiddenPosts"];

/** Worked out from the sessions, meals and runs, and worked out again. */
const DERIVED = [
  "healthWorkoutExports",
  "lifetime",
  "communityGoal",
  "pulseCredits",
  "spaceWeeks",
  "medals",
  "leagueResults",
  "segmentEfforts",
  "liftEfforts",
  "performance",
  "streaks",
  "public",
  "errors",
  "logs",
  "stats",
];

/** The server's own notes on moderating an account, which nobody reads
 *  from a phone (functions/lib/profileRemoval.js). */
const SERVER_ONLY = ["_engine"];

describe("what a backup holds of an account", () => {
  it("is every collection of it, or one left out on purpose", () => {
    expect(
      [
        ...BACKUP_KINDS.map((kind) => kind.collection),
        ...SAID_TO_BE_LEFT_OUT,
        ...SETTINGS,
        ...DERIVED,
        ...SERVER_ONLY,
      ].sort()
    ).toEqual([...USER_SUBCOLLECTIONS].sort());
  });
});
