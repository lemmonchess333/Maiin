/**
 * How many people are in a Circle, and whether another one fits. Said in
 * words only where it changes what the reader can do: a full Circle offers
 * no code to send.
 */
export interface CircleCapacity {
  memberCount: number;
  maxMembers: number;
}

/** No room for another member — `joinGoalSpace` refuses with "circle full". */
export function isFull(space: CircleCapacity): boolean {
  return space.memberCount >= space.maxMembers;
}

/**
 * A circle of one that its owner can invite to: its card and its sheet
 * lead with Invite someone, and its sheet offers no status to set, which in
 * a circle of one reaches nobody. The count is the summary's own, so no read
 * is added for it. A member left alone without the code (only the owner's
 * summary carries it) keeps the status, as there is no invite to lead with.
 */
export function leadsWithInvite(circle: {
  space: CircleCapacity;
  inviteCode: string | null;
}): boolean {
  return circle.space.memberCount === 1 && !!circle.inviteCode;
}
