import type { CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import {
  BOTH_OR_ONE,
  RUNNERS_WHO_LIFT,
} from "@/website/hybrid/researchFigures";
import { inWords } from "@/website/home/facts";

/** The chart's ends, in the review's own units. */
const LOW = -0.6;
const HIGH = 0.4;
const at = (value: number) =>
  `${(((value - LOW) / (HIGH - LOW)) * 100).toFixed(1)}%`;
const [LEAST, MOST] = RUNNERS_WHO_LIFT.percent;

function Source({ name, href }: { name: string; href: string }) {
  return (
    <a className="site-link" href={href}>
      {name}
      <ArrowUpRight className="size-[18px]" aria-hidden="true" />
    </a>
  );
}

/** The two questions a person who does both asks, and one review for each,
 *  drawn from its own numbers with its limits beside it. */
export default function Research() {
  return (
    <section
      className="dark site-dark site-section"
      aria-label="What the research says"
    >
      <div className="site-container research">
        <article>
          <h2 className="site-h2">Does running cost you muscle?</h2>
          <p className="research-figure">
            <b className="site-figure">{BOTH_OR_ONE.studies}</b>
            <span>studies of doing both, set against lifting alone</span>
          </p>
          <div className="pooled">
            <p className="pooled-ends" aria-hidden="true">
              <span>Less</span>
              <span style={{ left: at(0) }}>The same</span>
              <span>More</span>
            </p>
            <ul style={{ "--same": at(0) } as CSSProperties}>
              {BOTH_OR_ONE.rows.map((row) => (
                <li key={row.name}>
                  <p>
                    <b>{row.name}</b> <span>{row.found}</span>
                  </p>
                  <span
                    className="pooled-line"
                    aria-hidden="true"
                    style={
                      {
                        "--from": at(row.range[0]),
                        "--to": at(row.range[1]),
                        "--at": at(row.at),
                      } as CSSProperties
                    }
                  />
                </li>
              ))}
            </ul>
          </div>
          <p className="research-says">
            Muscle size and maximum strength grew as much with both. Explosive
            strength grew a little less, mostly when both were done in one
            session.
          </p>
          <p className="research-limits">
            <b>Its limits.</b> Most of the studies were rated medium quality,
            and people averaged two or three endurance sessions a week.
          </p>
          <Source {...BOTH_OR_ONE.source} />
        </article>

        <article>
          <h2 className="site-h2">Does lifting help your running?</h2>
          <p className="research-figure" data-sport="run">
            <b className="site-figure">
              {LEAST} to {MOST}%
            </b>
            <span>less oxygen used at the same pace</span>
          </p>
          <div className="economy">
            {[
              { name: "Running", from: 100, to: 100 },
              {
                name: "Running and lifting",
                from: 100 - MOST,
                to: 100 - LEAST,
              },
            ].map((bar) => (
              <div key={bar.name}>
                <p>{bar.name}</p>
                <span
                  aria-hidden="true"
                  style={
                    {
                      "--from": `${String(bar.from)}%`,
                      "--to": `${String(bar.to)}%`,
                    } as CSSProperties
                  }
                />
              </div>
            ))}
          </div>
          <p className="research-says">
            A review of {RUNNERS_WHO_LIFT.studies} studies of runners.{" "}
            {RUNNERS_WHO_LIFT.measured} of them measured running economy, and in
            most of those it got better with strength work.
          </p>
          <p className="research-limits">
            <b>Its limits.</b> Not every study saw a gain. The review suggests{" "}
            {inWords(2)} or {inWords(3)} strength sessions a week.
          </p>
          <Source {...RUNNERS_WHO_LIFT.source} />
        </article>
      </div>
    </section>
  );
}
