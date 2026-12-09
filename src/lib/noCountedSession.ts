import type { UserProfile } from "./auth";

/**
 * Whether the profile alone says this account has no counted session yet.
 *
 * The server stamps `launchMilestones` empty at setup and writes
 * `firstSession` on the first session that counts
 * (functions/lib/launchMilestones.js). So an account with the map and no
 * `firstSession` has no counted session on the server, and a screen can
 * know that from the profile, before any of its own reads answer: it is
 * what lets Progress and Train's Run tab wait in the shape a new account
 * will get, not the shape of an account with history.
 *
 * It says nothing of meals, of a session that does not count, or of one
 * saved a moment ago or still waiting to sync. Use it to choose a
 * placeholder's shape, never to say something is so. An account set up
 * before the stamp has no map, and answers false.
 */
export function noCountedSessionYet(
  profile: Pick<UserProfile, "launchMilestones"> | null | undefined
): boolean {
  return (
    profile?.launchMilestones !== undefined &&
    profile.launchMilestones.firstSession === undefined
  );
}
