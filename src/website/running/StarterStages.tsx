import "./StarterStages.css";
import type { CSSProperties } from "react";
import { STARTER } from "@/website/data/starter";
import type { SiteStage } from "@/website/data/types";

/** The longest unbroken run of a stage, in seconds. */
const longestRun = (stage: SiteStage) =>
  Math.max(
    ...stage.steps.map((step) => (step.kind === "run" ? step.seconds : 0))
  );

/** "1 min", "90 s": the app's own way of saying a stretch. */
const stretch = (seconds: number) =>
  seconds % 60 === 0
    ? `${String(seconds / 60)} min`
    : seconds < 120
      ? `${String(seconds)} s`
      : `${String(Math.floor(seconds / 60))} min ${String(seconds % 60)} s`;

/** A figure and its unit stay on one line. */
const unbroken = (words: string) =>
  words.replace(/(\d) (min|s)\b/g, "$1\u00a0$2");

/** The longest session's length: every stage is drawn against it. */
const FULL = Math.max(
  ...STARTER.stages.map((stage) =>
    stage.steps.reduce((sum, step) => sum + step.seconds, 0)
  )
);

/** One stage as a bar: coral while it runs, pale while it walks, as long as
 *  it takes. */
export function StageBar({ stage }: { stage: SiteStage }) {
  return (
    <span className="stage-bar" aria-hidden="true">
      {stage.steps.map((step, i) => (
        <i
          key={i}
          data-kind={step.kind}
          style={
            {
              "--share": `${((step.seconds / FULL) * 100).toFixed(3)}%`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

/** The whole first 5K plan: nine stages, one under another, to one scale. */
export default function StarterStages() {
  return (
    <div className="site-card stages">
      <ol>
        {STARTER.stages.map((stage) => (
          <li key={stage.stage}>
            <b>
              <span className="sr-only">Stage </span>
              {stage.stage}
            </b>
            <div>
              <StageBar stage={stage} />
              <p>{unbroken(stage.about)}</p>
            </div>
            <span className="stage-longest">
              <b>{stretch(longestRun(stage))}</b>
              <span>longest run</span>
            </span>
          </li>
        ))}
      </ol>
      <ul className="stage-key" aria-label="What the colours mean">
        <li>
          <i data-kind="run" aria-hidden="true" />
          Running
        </li>
        <li>
          <i data-kind="walk" aria-hidden="true" />
          Walking
        </li>
      </ul>
    </div>
  );
}
