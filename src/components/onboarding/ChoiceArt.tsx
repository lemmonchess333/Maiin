import ExerciseThumb from "@/components/program/ExerciseThumb";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { runPoseUrl, type RunPose } from "@/lib/runPoses";
import { cn } from "@/lib/utils";

/** What an onboarding choice shows beside its words (DS3). */
export type ChoiceArtSpec =
  /** An exercise's cut-out drawing, as Train and the finish screen show it. */
  | { kind: "exercise"; id: string }
  /** A runner, as a run card draws one (`runPoses.ts`). */
  | { kind: "run"; pose: RunPose }
  /** Both disciplines together: the runner beside the lifter. */
  | { kind: "hybrid" }
  /** A run's route, longer for a runner who runs more. */
  | { kind: "route"; distance: 1 | 2 | 3 }
  /** A level, as one to three of the brand mark's chevrons. */
  | { kind: "level"; level: 1 | 2 | 3 };

/* One dark tile under every drawing in setup. The drawn man is near white,
   1.31:1 on a light card, so there two thirds of each drawing went missing.
   The tile is the dark theme's own card (`dark on-photo` works its colours
   out again inside it), so on a dark card it is not seen, and the coral and
   the purple on it are dark's too. */
const TILE =
  "dark on-photo bg-card size-12 shrink-0 overflow-hidden rounded-xl flex items-center justify-center";

/** Who stands for lifting beside the runner. */
const HYBRID_LIFTER = "db-curl";

/* Routes on a 24 grid, as switchbacks: a short curve for someone
   starting out, then one more turn for each step up, never crossing
   itself. A small dot where it starts, a larger one where it ends. */
const ROUTES: Record<
  1 | 2 | 3,
  { d: string; start: [number, number]; end: [number, number] }
> = {
  1: { d: "M8.5 15.5c3.5 0 6-2.5 7-6", start: [8.5, 15.5], end: [15.5, 9.5] },
  2: {
    d: "M5 17.5c4.5 0 12-.5 12-4.5s-7.5-3-9-6",
    start: [5, 17.5],
    end: [8, 7],
  },
  3: {
    d: "M4 20c5 0 14-.5 14-4.5s-12-2-12-5.5 8.5-3.5 13-5",
    start: [4, 20],
    end: [19, 5],
  },
};

function RouteGlyph({ distance }: { distance: 1 | 2 | 3 }) {
  const route = ROUTES[distance];
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-8"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={route.d} />
      <circle
        cx={route.start[0]}
        cy={route.start[1]}
        r={1.5}
        fill="currentColor"
        stroke="none"
      />
      <circle
        cx={route.end[0]}
        cy={route.end[1]}
        r={2.3}
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

/* The mark's chevron, three high: the ones a level has drawn solid, the
   rest faint, so a level reads as a step on a scale of three. */
const CHEVRON_ROWS = [17.5, 12.5, 7.5] as const;

function LevelGlyph({ level }: { level: 1 | 2 | 3 }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-8"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {CHEVRON_ROWS.map((y, i) => (
        <polyline
          key={y}
          points={`6.5,${y + 2.5} 12,${y - 2} 17.5,${y + 2.5}`}
          strokeOpacity={i < level ? 1 : 0.25}
        />
      ))}
    </svg>
  );
}

/**
 * The drawing beside an onboarding choice (DS3): 48 px, the size the
 * exercise rows use, so a goal or a setup reads as a picture of the
 * training it leads to rather than a generic icon repeated down the
 * list. Decorative: the choice's words carry its name.
 *
 * The route is running's coral and the level lifting's purple. The runner
 * is the run card's own cut-out, as an exercise is the lift card's.
 */
export default function ChoiceArt({ art }: { art: ChoiceArtSpec }) {
  if (art.kind === "exercise")
    return <ExerciseThumb exerciseId={art.id} className={TILE} />;
  if (art.kind === "run") {
    return (
      <div aria-hidden="true" data-choice-art="run" className={TILE}>
        <img
          src={runPoseUrl(art.pose)}
          alt=""
          draggable={false}
          className="h-[88%] w-auto"
        />
      </div>
    );
  }
  if (art.kind === "hybrid") {
    const lifter = getFormArtCutout(HYBRID_LIFTER);
    return (
      <div
        aria-hidden="true"
        data-choice-art="hybrid"
        className={cn(TILE, "gap-[1px]")}
      >
        <img
          src={runPoseUrl("run-easy")}
          alt=""
          draggable={false}
          className="h-[36px] w-auto"
        />
        {lifter && (
          <img
            src={formArtCutoutUrl(lifter)}
            alt=""
            draggable={false}
            className="h-[36px] w-auto"
          />
        )}
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      data-choice-art={art.kind}
      className={cn(
        TILE,
        art.kind === "route" ? "text-running" : "text-lifting"
      )}
    >
      {art.kind === "route" ? (
        <RouteGlyph distance={art.distance} />
      ) : (
        <LevelGlyph level={art.level} />
      )}
    </div>
  );
}
