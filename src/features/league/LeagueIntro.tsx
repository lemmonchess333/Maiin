import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { cardClasses } from "@/components/ui/cardClasses";
import InlineNumerals from "@/components/ui/InlineNumerals";
import TierBadge from "./TierBadge";
import { LEAGUE_TIERS, tierName, type LeagueTier } from "./leagueRules";

/**
 * The league page before there is a group to show: what a league is, in
 * one look (owner, 24 December 2026). The five badges stand on the page
 * with the person's own the largest, then a heading, how points work in
 * one line, and `children`: Join for someone who has not, or what they are
 * waiting for. It was three grey paragraphs in two cards. How a week moves
 * you is under it (`LeagueMoves`).
 *
 * The badges are sized in px, so all five and their names fit one line on
 * the narrowest phone; at large text the row wraps.
 */
export default function LeagueIntro({
  tier,
  title,
  children,
}: {
  /** Where the person is, or would start. */
  tier: LeagueTier;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby="league-intro"
      className="flex flex-col items-center gap-5 pt-2 text-center"
    >
      <ol
        aria-label="The tiers, lowest first"
        className="flex w-full flex-wrap items-end justify-around gap-x-[6px] gap-y-3"
      >
        {LEAGUE_TIERS.map((t) => (
          <li
            key={t}
            aria-current={t === tier ? "true" : undefined}
            className="flex min-w-0 flex-col items-center gap-1.5"
          >
            <TierBadge tier={t} size={t === tier ? 64 : 40} />
            <span
              className={cn(
                "text-micro",
                t === tier
                  ? "font-bold text-foreground"
                  : "font-medium text-muted-foreground"
              )}
            >
              {tierName(t)}
            </span>
          </li>
        ))}
      </ol>
      <div className="space-y-2">
        <h2 id="league-intro" className="text-h2 font-extrabold text-balance">
          {title}
        </h2>
        <p className="text-sm text-foreground text-pretty">
          <InlineNumerals>
            Do your whole week’s plan and you score 100.
          </InlineNumerals>
        </p>
      </div>
      {children}
    </section>
  );
}

/** How a week moves you between tiers, for someone with no group yet. The
 *  rules are `leagueRules`' (a quarter up, a quarter down, and down for a
 *  week with no sessions). */
export function LeagueMoves() {
  return (
    <section
      aria-labelledby="league-moves"
      className={cardClasses({ tone: "flat", className: "space-y-3" })}
    >
      <h2 id="league-moves" className="text-base font-bold leading-snug">
        Each Monday
      </h2>
      <ul className="space-y-3 text-sm leading-snug text-foreground">
        <li className="flex items-start gap-[12px]">
          <ArrowUp className="size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 text-pretty">
            The top quarter of a group move up a tier.
          </span>
        </li>
        <li className="flex items-start gap-[12px]">
          <ArrowDown
            className="size-5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="min-w-0 text-pretty">
            The bottom quarter move down. So does anyone with no sessions that
            week.
          </span>
        </li>
      </ul>
    </section>
  );
}
