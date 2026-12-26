import { useId, useState, type CSSProperties } from "react";
import { rangeFillPct } from "@/lib/rangeFill";
import { capital } from "@/website/home/facts";
import { ACTIVE_DAYS, OTHERS } from "@/website/social/challengeFigures";

const TIERS = ["bronze", "silver", "gold"] as const;
const MONTH = 31;

/** One challenge's three medals, won as the days add up, and five more. */
export default function Challenges() {
  const id = useId();
  const [days, setDays] = useState(14);
  const won = TIERS.filter((tier) => days >= ACTIVE_DAYS[tier]);
  const next = TIERS.find((tier) => days < ACTIVE_DAYS[tier]);
  const most = won.at(-1);
  return (
    <section
      id="challenges"
      aria-labelledby="challenges-title"
      className="site-section"
    >
      <div className="site-container">
        <div className="social-head">
          <h2 id="challenges-title" className="site-h2">
            Challenges, with three medals in each
          </h2>
          <p className="site-lede text-muted-foreground">
            New ones each week, month and season. Join one and the sessions you
            already log count toward it. The medals stay on your profile.
          </p>
        </div>

        <div className="site-card ladder">
          <ul>
            {TIERS.map((tier) => (
              <li key={tier} data-won={days >= ACTIVE_DAYS[tier] || undefined}>
                <img
                  src={`/medals/active-days-${tier}.webp`}
                  alt=""
                  width={512}
                  height={512}
                  loading="lazy"
                  decoding="async"
                />
                <b>{capital(tier)}</b>
                <span className="text-muted-foreground">
                  {ACTIVE_DAYS[tier]} days
                </span>
              </li>
            ))}
          </ul>
          <div className="ladder-slide">
            <p className="flex flex-wrap items-baseline gap-x-3">
              <b className="site-figure">{days}</b>
              <label htmlFor={id} className="text-lg font-semibold">
                days trained in January
              </label>
            </p>
            <input
              id={id}
              type="range"
              min={0}
              max={MONTH}
              value={days}
              aria-valuetext={`${String(days)} days`}
              style={
                { "--range-pct": rangeFillPct(days, 0, MONTH) } as CSSProperties
              }
              onChange={(e) => setDays(Number(e.target.value))}
            />
            <p role="status" className="text-muted-foreground">
              {most && next && `${capital(most)} is yours. `}
              {!next && "That’s all three."}
              {next &&
                `${String(ACTIVE_DAYS[next] - days)} more ${
                  ACTIVE_DAYS[next] - days === 1 ? "day" : "days"
                } to ${next}.`}
            </p>
          </div>
        </div>

        <ul className="medals">
          {OTHERS.map((medal) => (
            <li key={medal.art}>
              <img
                src={`/medals/${medal.art}.webp`}
                alt=""
                width={512}
                height={512}
                loading="lazy"
                decoding="async"
              />
              <div>
                <h3 className="text-lg font-bold">{medal.name}</h3>
                <p className="text-muted-foreground">
                  {medal.tier}: {medal.goal}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
