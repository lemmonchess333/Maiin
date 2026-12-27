import "./PlanView.css";
import { useState } from "react";
import type { PlanKey, SitePlan } from "@/website/data/types";
import PlanGrid, { type PlanPlace } from "@/website/parts/PlanGrid";
import SessionPanel from "@/website/running/SessionPanel";

/** Where each plan opens: the told week's fast run, and the longest run of
 *  the longer plans. */
const OPENS_AT: Record<PlanKey, "hard" | "long"> = {
  "5k": "hard",
  "10k": "hard",
  half: "long",
  marathon: "long",
};

function opening({ key, plan, longestKm }: SitePlan): PlanPlace {
  const kind = OPENS_AT[key];
  for (const { week, days } of kind === "hard" ? [plan[5]] : plan) {
    const day = days.find(
      ({ sessions: [first] }) =>
        first.kind === kind && (kind === "hard" || first.km === longestKm)
    );
    if (day) return { week, day: day.key };
  }
  throw new Error(`the ${key} plan has no ${kind} run to open at`);
}

const KEY = [
  ["easy", "Easy run"],
  ["hard", "Faster run"],
  ["long", "Long run"],
  ["lift", "Lift"],
  ["race", "Race day"],
] as const;

/** A whole plan and the session pressed in it. Give it the plan's key as
 *  its `key`, so another plan starts at its own opening. */
export default function PlanView({ plan }: { plan: SitePlan }) {
  const [place, setPlace] = useState(() => opening(plan));
  return (
    <div className="plan-view">
      <div className="min-w-0">
        <PlanGrid
          plan={plan}
          selected={place}
          onSelect={setPlace}
          detail={<SessionPanel plan={plan} place={place} />}
        />
        <ul className="plan-key mt-5" aria-label="What the colours mean">
          {KEY.map(([kind, name]) => (
            <li key={kind}>
              <i className="plan-cell" data-kind={kind} aria-hidden="true" />
              {name}
            </li>
          ))}
        </ul>
      </div>
      <aside aria-label="The session you chose" aria-live="polite">
        <SessionPanel plan={plan} place={place} photo />
      </aside>
    </div>
  );
}
