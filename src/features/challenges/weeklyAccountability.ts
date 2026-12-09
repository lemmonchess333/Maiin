/**
 * Phase 1 — accountability-first framing for the weekly challenge card.
 *
 * The weekly card leads with the next useful action, not a ranking. This pure
 * helper maps the two signals that matter — the user's own sessions this
 * week and the weekly session target — to a calm, action-first message + CTA.
 * A week with nothing in it yet is a PERSONAL goal, per the
 * design-for-the-user-base rule: the empty state is one of the most-seen states
 * across the user base, so it gets a real, personal call to action.
 *
 * Until 11 November 2026 a third signal, how many people the person FOLLOWS
 * had trained, gave a week with nothing in it a line of its own ("3 people
 * you follow trained this week"). It was counted from the friends board, and
 * went with it (Trim1 call 3(a)): nothing else counts other people's weeks
 * for someone who has not joined them in a challenge, a league or a Circle.
 *
 * The lines under the titles state the week's count and nothing more (house
 * voice). They closed on pep-talk tails ("one more keeps it
 * alive", "keep the streak alive", "Build your consistency"), and the first
 * said "one more" whatever the target was.
 *
 * Pure + injected so every state is unit-testable without Firestore.
 */
export interface WeeklyAccountability {
  title: string;
  sub: string;
  ctaLabel: string;
  /** Route the primary CTA navigates to. */
  ctaTo: string;
  /** Drives the success-tone (green) vs brand-tone (purple) styling. */
  goalMet: boolean;
}

export function getWeeklyAccountability(input: {
  /** The current user's workout_count this week. */
  myWeeklyCount: number;
  /** Weekly session target (challenge bronze tier; default 2). */
  target: number;
  /** The week's challenge, when there is one the person hasn't joined.
   *  Its Join button stands under this text, so the text names the
   *  challenge and the week's count rather than a verdict ("You've hit
   *  your 2-session week" read as done above "Join challenge"). */
  unjoined?: { name: string };
}): WeeklyAccountability {
  const { myWeeklyCount, target, unjoined } = input;

  if (unjoined) {
    const plural = (n: number) => (n === 1 ? "session" : "sessions");
    return {
      title: unjoined.name,
      sub:
        myWeeklyCount === 0
          ? `Train ${target} times this week.`
          : myWeeklyCount >= target
            ? `${myWeeklyCount} ${plural(myWeeklyCount)} this week.`
            : `${myWeeklyCount} of ${target} sessions this week.`,
      ctaLabel: "Join challenge",
      ctaTo: "/social?tab=together",
      goalMet: false,
    };
  }

  // State C — goal met: say so without repeating the same count when it equals the target.
  if (myWeeklyCount >= target) {
    return {
      title: `You’ve hit your ${target}-session week`,
      sub:
        myWeeklyCount === target
          ? "Target reached for the week."
          : `${myWeeklyCount} ${myWeeklyCount === 1 ? "session" : "sessions"} this week.`,
      ctaLabel: "View progress",
      ctaTo: "/history",
      goalMet: true,
    };
  }

  // State C′ — on the board but short of target: the count, and the
  // session that moves it.
  if (myWeeklyCount > 0) {
    return {
      title: "You’re on the board",
      sub: `${myWeeklyCount} of ${target} sessions this week.`,
      ctaLabel: "Do today’s session",
      ctaTo: "/program",
      goalMet: false,
    };
  }

  // State A — nothing yet this week: the personal goal.
  const targetWord = target === 2 ? "twice" : `${target} times`;
  return {
    title: `Train ${targetWord} this week`,
    sub: "No sessions yet this week.",
    ctaLabel: "Start today’s session",
    ctaTo: "/program",
    goalMet: false,
  };
}
