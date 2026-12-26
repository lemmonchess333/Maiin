import "@/website/parts/LiftFigure.css";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useInBrowser } from "@/website/parts/useInBrowser";
import { RotateCcw } from "lucide-react";
import squat1 from "@/website/home/art/squat-1.webp";
import squat2 from "@/website/home/art/squat-2.webp";
import squat3 from "@/website/home/art/squat-3.webp";
import squat4 from "@/website/home/art/squat-4.webp";
import curl1 from "@/website/lifting/art/db-curl-1.webp";
import curl2 from "@/website/lifting/art/db-curl-2.webp";
import curl3 from "@/website/lifting/art/db-curl-3.webp";
import row1 from "@/website/lifting/art/barbell-row-1.webp";
import row2 from "@/website/lifting/art/barbell-row-2.webp";
import row3 from "@/website/lifting/art/barbell-row-3.webp";
import row4 from "@/website/lifting/art/barbell-row-4.webp";
import { FACTS } from "@/website/data/facts";
import { listed } from "@/website/home/facts";
import { GUIDES } from "@/website/lifting/figures";
import Segmented from "@/website/parts/Segmented";

/** Each lift's poses, from its start to its far end, in one box. */
const POSES: Record<
  string,
  { width: number; height: number; poses: readonly string[]; short: string }
> = {
  squat: {
    width: 720,
    height: 1097,
    poses: [squat1, squat2, squat3, squat4],
    short: "Squat",
  },
  "barbell-row": {
    width: 900,
    height: 798,
    poses: [row1, row2, row3, row4],
    short: "Row",
  },
  "db-curl": {
    width: 480,
    height: 1050,
    // Held at the top: its third and fourth frames are one drawing.
    poses: [curl1, curl2, curl3, curl3],
    short: "Curl",
  },
};

const OPTIONS = GUIDES.map((guide) => ({
  value: guide.id,
  label: POSES[guide.id].short,
}));

/** One lift at a time, drawn move by move as the app's guide draws it. */
export default function FormGuide() {
  const [id, setId] = useState(GUIDES[1].id);
  const [rep, setRep] = useState(0);
  const [near, setNear] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const scripted = useInBrowser();
  const guide = GUIDES.find((g) => g.id === id)!;
  const { width, height, poses } = POSES[id];

  // The poses it moves through come a screen before they are reached, and
  // never with Reduce Motion.
  useEffect(() => {
    if (
      typeof IntersectionObserver === "undefined" ||
      !window.matchMedia("(prefers-reduced-motion: no-preference)").matches
    )
      return;
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        watch.disconnect();
        setNear(true);
      },
      { rootMargin: "100% 0px" }
    );
    watch.observe(stage.current!);
    return () => watch.disconnect();
  }, []);

  return (
    <section className="site-white site-section" aria-labelledby="form-title">
      <div className="site-container">
        <div className="site-lavender form-guide">
          <div className="form-guide-words">
            <h2 id="form-title" className="site-h2">
              See the lift before you do it
            </h2>
            <p className="site-lede mt-4 text-muted-foreground">
              Over {FACTS.drawnOver} exercises, each drawn with the muscles it
              works lit.
            </p>
            <Segmented
              label="A lift"
              options={OPTIONS}
              value={id}
              onChange={(next) => {
                setId(next);
                setRep((n) => n + 1);
              }}
              className="mt-6"
            />
          </div>
          <div ref={stage} className="form-guide-stage">
            <div
              key={id}
              className="lift-figure"
              data-rep={rep === 0 ? undefined : rep % 2 ? "odd" : "even"}
              data-lift={id}
              style={
                {
                  aspectRatio: `${String(width)} / ${String(height)}`,
                } as CSSProperties
              }
              aria-hidden="true"
            >
              {(near ? poses : poses.slice(0, 1)).map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt=""
                  width={width}
                  height={height}
                  loading={i === 0 ? "lazy" : undefined}
                  decoding="async"
                  draggable={false}
                />
              ))}
            </div>
          </div>
          <div className="form-guide-steps">
            <p>
              <b className="block text-xl font-bold">{guide.name}</b>
              <span className="text-lifting-strong">{guide.main}</span>
              <span className="text-muted-foreground">
                , helped by {listed(guide.helping).toLowerCase()}
              </span>
            </p>
            <ol>
              {guide.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <button
              type="button"
              className={
                scripted && near ? "site-again" : "site-again invisible"
              }
              onClick={() => setRep((n) => n + 1)}
            >
              <RotateCcw className="size-[16px]" aria-hidden="true" />
              Show the movement
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
