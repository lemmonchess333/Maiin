import { useState, type CSSProperties } from "react";
import { Minus, Plus } from "lucide-react";
import { formatClock } from "@/utils/formatters";
import { PACES, PACES_START } from "@/website/data/paces";
import { useInBrowser } from "@/website/parts/useInBrowser";
import PaceLadder, { Predictions } from "@/website/running/PaceLadder";

const LAST = PACES.length - 1;

/** "55 minutes", "55 minutes 30 seconds", "1 hour 5 minutes" */
function spoken(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [
    h > 0 && `${String(h)} hour`,
    m > 0 && `${String(m)} minutes`,
    s > 0 && `${String(s)} seconds`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** One 10K time, and everything the app works out from it. Each step of
 *  the line is a row the app itself printed (`data/paces.ts`). */
export default function PaceFinder() {
  const [row, setRow] = useState<number>(PACES_START);
  const works = useInBrowser();
  const paces = PACES[row];
  const step = (by: number) =>
    setRow((r) => Math.min(LAST, Math.max(0, r + by)));
  return (
    <div className="site-card pace-finder">
      <div className="pace-time">
        <div>
          <label htmlFor="ten-k">Your 10K time</label>
          <output htmlFor="ten-k">{formatClock(paces.tenKS)}</output>
        </div>
        <Predictions paces={paces} title="What that predicts" />
      </div>
      <div className={works ? "pace-slide" : "pace-slide invisible"}>
        <button
          type="button"
          aria-label="30 seconds faster"
          disabled={row === 0}
          onClick={() => step(-1)}
        >
          <Minus className="size-[20px]" aria-hidden="true" />
        </button>
        <input
          id="ten-k"
          type="range"
          min={0}
          max={LAST}
          value={row}
          aria-valuetext={spoken(paces.tenKS)}
          style={{ "--at": `${String((row / LAST) * 100)}%` } as CSSProperties}
          onChange={(event) => setRow(Number(event.target.value))}
        />
        <button
          type="button"
          aria-label="30 seconds slower"
          disabled={row === LAST}
          onClick={() => step(1)}
        >
          <Plus className="size-[20px]" aria-hidden="true" />
        </button>
      </div>
      <PaceLadder paces={paces} />
    </div>
  );
}
