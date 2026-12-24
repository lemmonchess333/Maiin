import { useState, type CSSProperties } from "react";
import { CIRCUITS, MOVES } from "@/website/lifting/figures";
import { thumb } from "@/website/lifting/thumbs";
import type { CircuitImpact, CircuitKit } from "@/website/lifting/types";
import Segmented from "@/website/parts/Segmented";

type Minutes = "10" | "20" | "30";

const MINUTES: readonly { value: Minutes; label: string }[] = [
  { value: "10", label: "10 min" },
  { value: "20", label: "20 min" },
  { value: "30", label: "30 min" },
];
const KIT: readonly { value: CircuitKit; label: string }[] = [
  { value: "minimal", label: "No kit" },
  { value: "full_gym", label: "With kit" },
];
const IMPACT: readonly { value: CircuitImpact; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "low", label: "Low impact" },
];

/** The app's built-in circuits, all twelve of these behind three choices. */
export default function Circuits() {
  const [minutes, setMinutes] = useState<Minutes>("20");
  const [kit, setKit] = useState<CircuitKit>("minimal");
  const [impact, setImpact] = useState<CircuitImpact>("standard");
  const { rounds, work, rest, moves } =
    CIRCUITS[kit][Number(minutes) as 10 | 20 | 30][impact];
  return (
    <section className="site-section" aria-labelledby="circuit-title">
      <div className="site-container circuits">
        <div>
          <h2 id="circuit-title" className="site-h2">
            No gym today
          </h2>
          <p className="site-lede mt-4 max-w-[30em] text-muted-foreground">
            Circuits of 10, 20 or 30 minutes, with or without kit, standard or
            low impact. Free.
          </p>
          <div className="circuit-picks">
            <Segmented
              label="How long"
              options={MINUTES}
              value={minutes}
              onChange={setMinutes}
            />
            <Segmented
              label="Kit"
              options={KIT}
              value={kit}
              onChange={setKit}
            />
            <Segmented
              label="Impact"
              options={IMPACT}
              value={impact}
              onChange={setImpact}
            />
          </div>
        </div>
        <div className="site-card circuit" aria-live="polite">
          <p className="circuit-head">
            <b className="site-session">{minutes}-minute circuit</b>
            <span className="text-muted-foreground">
              {rounds} rounds of {moves.length} moves,{" "}
              <span className="whitespace-nowrap">
                {work} s on and {rest} s off
              </span>
            </span>
          </p>
          <ol
            className="circuit-moves"
            style={{ "--on": work / (work + rest) } as CSSProperties}
          >
            {moves.map((move) => (
              <li key={move}>
                <img
                  src={thumb(move)}
                  alt=""
                  width={88}
                  height={88}
                  loading="lazy"
                  decoding="async"
                />
                <b>{MOVES[move]}</b>
                <span className="circuit-rounds" aria-hidden="true">
                  {Array.from({ length: rounds }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
