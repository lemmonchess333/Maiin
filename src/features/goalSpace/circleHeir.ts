/**
 * Who a Circle passes to when its owner leaves, and what the owner's Leave
 * says about it.
 *
 * The server decides: `leaveGoalSpace` (functions/lib/goalSpaceMembership.js)
 * hands a live Circle to the member who joined earliest, ties by uid, and
 * skips anyone who cannot take it on (a restricted account, or one being
 * deleted). The app reads the order the same way from the members it has
 * loaded, so the owner is told who it will be before they go; it cannot see
 * who is restricted, so the line says plainly what happens if that person
 * can't take it. circleHeir.cross.test.ts pins `heirOrder` to the server's.
 */
import type { GoalSpaceMember } from "./goalSpaceTypes";

type Joined = Pick<GoalSpaceMember, "uid"> & { joinedAt?: unknown };

/** The members who could take the Circle on when `departingUid` leaves, in
 *  the order it is offered: earliest join first, then by uid. A member with
 *  no join time comes last. */
export function heirOrder(members: Joined[], departingUid: string): string[] {
  const joined = (m: Joined) =>
    typeof m.joinedAt === "number" && Number.isFinite(m.joinedAt)
      ? m.joinedAt
      : Infinity;
  return members
    .filter((m) => typeof m.uid === "string" && m.uid !== departingUid)
    .sort((a, b) => {
      const ja = joined(a);
      const jb = joined(b);
      if (ja !== jb) return ja < jb ? -1 : 1;
      return a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
    })
    .map((m) => m.uid);
}

/** What the owner's Leave says: who will look after the Circle, and what
 *  happens if they can't; or that it ends, when nobody else is in it. */
export function ownerLeaveLines(
  members: GoalSpaceMember[],
  ownerUid: string
): { lead: string; detail: string | null } {
  const order = heirOrder(members, ownerUid);
  if (order.length === 0) {
    return {
      lead: "No one else is in the circle, so it ends when you leave.",
      detail: null,
    };
  }
  const heir = members.find((m) => m.uid === order[0]);
  const name = heir?.displayName?.trim() || "The next member";
  return {
    lead: `${name} will look after the circle.`,
    detail:
      order.length > 1
        ? "If they can’t take it on, it goes to whoever joined next."
        : "If they can’t take it on, the circle ends.",
  };
}
