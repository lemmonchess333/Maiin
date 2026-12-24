import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import TierBadge from "@/features/league/TierBadge";
import {
  GROUP_MIN,
  LEAGUE_TIERS,
  ordinal,
  tierName,
} from "@/features/league/leagueRules";
import { EASE_OUT_CSS } from "@/lib/motion";
import { sessionOn, WEEK6 } from "@/website/home/facts";
import Segmented from "@/website/parts/Segmented";
import { GROUP, MOVE_UP, standings } from "@/website/social/standings";

const PLANNED = WEEK6.days.reduce(
  (sum, day) => sum + day.sessions.filter((s) => s.kind !== "rest").length,
  0
);

type When = "friday" | "saturday";

/** A week's league, scored on each person's own plan: the row of someone
 *  who planned three and did three is above six of seven. */
export default function League() {
  const [when, setWhen] = useState<When>("friday");
  const list = useRef<HTMLOListElement>(null);
  const tops = useRef(new Map<string, number>());
  const rows = standings(when === "friday" ? PLANNED - 1 : PLANNED, PLANNED);
  const you = rows.find((row) => row.uid === "You");

  // A row that changes place slides to it, from where it was.
  useLayoutEffect(() => {
    const move = window.matchMedia?.(
      "(prefers-reduced-motion: no-preference)"
    ).matches;
    for (const row of list.current?.querySelectorAll<HTMLElement>(
      "[data-name]"
    ) ?? []) {
      const name = row.dataset.name ?? "";
      const was = tops.current.get(name);
      const now = row.offsetTop;
      tops.current.set(name, now);
      if (move && was !== undefined && was !== now)
        row.animate(
          { transform: [`translateY(${String(was - now)}px)`, "none"] },
          { duration: 480, easing: EASE_OUT_CSS }
        );
    }
  }, [when]);

  return (
    <section
      id="league"
      aria-labelledby="league-title"
      className="site-white site-section"
    >
      <div className="site-container league">
        <div>
          <h2 id="league-title" className="site-h2">
            A league scored against your own plan
          </h2>
          <p className="site-lede mt-4 text-muted-foreground">
            Points are the share of your plan you did. Three sessions of three
            beat six of seven, and more than you planned adds nothing.
          </p>
          <ol className="league-tiers" aria-label="The tiers, lowest first">
            {LEAGUE_TIERS.map((tier) => (
              <li key={tier}>
                <TierBadge tier={tier} size={56} />
                <span className="site-small font-semibold">
                  {tierName(tier)}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-muted-foreground">
            Groups of about {GROUP}, from Monday to Sunday. The top quarter move
            up a tier and the bottom quarter move down. It’s there if you join
            it, and it starts once {GROUP_MIN} people have.
          </p>
        </div>

        <div className="site-card league-card">
          <div className="league-row">
            <TierBadge tier="silver" size={44} />
            <p className="min-w-0 flex-1">
              <b className="block text-lg">Weekly league</b>
              <span className="text-muted-foreground" role="status">
                {ordinal(you?.rank ?? 0)} of {GROUP} ·{" "}
                {when === "friday" ? "2 days left" : "1 day left"}
              </span>
            </p>
          </div>
          <Segmented<When>
            label="When"
            options={[
              { value: "friday", label: "By Friday" },
              {
                value: "saturday",
                label: `After Saturday’s ${String(sessionOn("sat").km)} km`,
              },
            ]}
            value={when}
            onChange={setWhen}
            className="league-when"
          />
          <ol ref={list} className="league-list">
            {rows.map((row, i) => (
              <Fragment key={row.uid}>
                {i === MOVE_UP && (
                  <li className="league-line">
                    <ArrowUp className="size-4" aria-hidden="true" />
                    Top {MOVE_UP} move up a tier
                  </li>
                )}
                <li data-name={row.uid} data-you={row === you || undefined}>
                  <span className="league-rank">{row.rank}</span>
                  <b>{row.uid}</b>
                  <span className="league-pips">
                    <span className="sr-only">
                      {row.done} of {row.planned} sessions,
                    </span>
                    {Array.from({ length: row.planned }, (_, n) => (
                      <i
                        key={n}
                        aria-hidden="true"
                        data-done={n < row.done || undefined}
                      />
                    ))}
                  </span>
                  <span className="league-points">
                    <b>{row.points}</b> pts
                  </span>
                </li>
              </Fragment>
            ))}
          </ol>
          <p className="site-small text-muted-foreground">
            An example group. Your first name, photo and points show to the
            people in yours, and nobody else.
          </p>
        </div>
      </div>
    </section>
  );
}
