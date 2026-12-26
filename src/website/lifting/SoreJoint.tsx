import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { SWAPS } from "@/website/lifting/figures";
import { thumb } from "@/website/lifting/thumbs";
import type { SoreJoint as Joint } from "@/website/lifting/types";
import { inWords } from "@/website/home/facts";
import Segmented from "@/website/parts/Segmented";

const JOINTS: readonly { value: Joint; label: string }[] = [
  { value: "lower_back", label: "Lower back" },
  { value: "shoulder", label: "Shoulders" },
  { value: "knee", label: "Knees" },
  { value: "elbow", label: "Elbows" },
  { value: "wrist", label: "Wrists" },
];

/** As many as setup lists before it counts the rest. */
const SHOWN = 4;

/** Setup's question, and the list it answers with. */
export default function SoreJoint() {
  const [joint, setJoint] = useState<Joint>("shoulder");
  const swaps = SWAPS[joint];
  const more = swaps.length - SHOWN;
  return (
    <div className="site-container sore-joint">
      <div>
        <h3 className="site-h3">Tell it what to work around</h3>
        <p className="site-lede mt-3 text-muted-foreground">
          Choose a joint in setup or later, and Tropos picks other lifts. This
          is what changes in a three-day plan. It isn’t medical advice.
        </p>
        <p className="mt-4 text-muted-foreground">
          If you can’t do a pull-up yet, say so in setup and your plan starts
          with an easier pull.
        </p>
      </div>
      <div className="min-w-0">
        <Segmented
          label="Working around"
          options={JOINTS}
          value={joint}
          onChange={setJoint}
          className="sore-joint-pick"
        />
        <ul className="sore-swaps" aria-live="polite">
          {swaps.slice(0, SHOWN).map((swap) => (
            <li key={swap.fromId}>
              <img
                src={thumb(swap.toId)}
                alt=""
                width={64}
                height={64}
                loading="lazy"
                decoding="async"
              />
              <p>
                <span className="text-muted-foreground">{swap.fromName}</span>
                <span className="flex items-center gap-2">
                  <ArrowRight
                    className="size-[18px] shrink-0 text-lifting-strong"
                    aria-hidden="true"
                  />
                  <span className="sr-only">becomes</span> <b>{swap.toName}</b>
                </span>
              </p>
            </li>
          ))}
          {more > 0 && (
            <li className="text-muted-foreground">And {inWords(more)} more.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
