import type { ReactNode } from "react";

/**
 * What weekly leagues are and what joining shows, the words `LeagueJoin`
 * opens on. They are the same for everyone and need nothing read, so they
 * are their own piece: the card's placeholder (`LeagueCardSkeleton`) draws
 * these very words while the rest of the card loads, and the two cannot
 * come out different heights at any width or text size.
 *
 * It imports no drawing and no data, so the placeholder can load with the
 * page while the card's own code is still on its way. `badges` is the
 * drawing beside the heading: the three tiers on the card, a block their
 * size on the placeholder.
 */
export default function LeagueJoinWords({
  badges,
  headingLevel = "h3",
}: {
  badges: ReactNode;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  return (
    <>
      {/* The badges and their gap in px, so larger text keeps the room
          for the words beside them. */}
      <div className="flex flex-wrap items-start gap-[12px]">
        <div
          aria-hidden="true"
          className="flex shrink-0 items-end -space-x-[10px] pt-[2px]"
        >
          {badges}
        </div>
        {/* 12em or a line of its own: beside the badges at large text on
            a narrow phone, the words had a word a line. */}
        <div className="min-w-[min(12em,100%)] flex-1">
          <Heading className="text-base font-bold leading-snug text-foreground">
            Weekly leagues
          </Heading>
          <p className="mt-0.5 text-sm leading-snug text-muted-foreground text-pretty">
            Groups of about 20, scored against your own plan. The top move up a
            tier each Monday.
          </p>
        </div>
      </div>
      <p className="text-xs leading-snug text-muted-foreground text-pretty">
        Your first name, photo and weekly points show to the people in your
        group. Nobody else sees them, and you can leave at any time.
      </p>
    </>
  );
}
