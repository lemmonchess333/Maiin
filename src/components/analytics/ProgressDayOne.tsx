import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { buttonClasses } from "@/components/ui/buttonClasses";

/**
 * Progress before the first session (owner, 29 November 2026, borrowed
 * from Repio and mocked on the design canvas as "Progress on day one").
 * The words and the button are the first-week card's own; the picture is
 * three of the page's own cards, empty, fanning in: the Performance card
 * with its lifting and running bars, the weeks' stacked bars and a trend
 * line. It shows what fills once the person trains, where an icon in a
 * hexagon said only that nothing was there (§0 rule 11: a first use is
 * not an empty state). The cards stand on the plain page: the mock's
 * purple light behind them is left out, as DS11 call 3 keeps every light
 * out from behind a hero (§14o); the tilt and the cards' own edges give
 * the depth.
 *
 * A drawing, so it is sized from the column's width and not the text
 * size: every position is a share of the stage and every card's insides
 * an SVG, which holds at 320 px and at double text. It is hidden from
 * assistive technology; the words say it. Built from the tokens, so it
 * follows the theme, and in markup, so it costs no image.
 *
 * Motion is CSS (`animations.css`, "Day one on Progress"): each card
 * lands 380 ms after the last, tilted back, and what it holds moves once
 * it has landed (the bars fill, the weeks rise, the line draws). Only
 * transform, opacity and a stroke's dash offset move. Under Reduce Motion
 * none of it runs and the picture stands as drawn.
 */

/** The stage's drawing units: the column at 390 px, and the picture's
 *  height in it. */
const STAGE_W = 358;
const STAGE_H = 316;

const pct = (n: number, of: number) => `${((n / of) * 100).toFixed(2)}%`;

/** Each card's place on the stage, and when it lands (ms). */
const CARDS = [
  { left: 8, top: 14, width: 210, land: 100 },
  { left: 92, top: 100, width: 200, land: 480 },
  { left: 160, top: 190, width: 186, land: 860 },
] as const;

/** The weeks card's columns: lifting under running, in drawing units. */
const WEEKS = [
  [18, 14],
  [24, 20],
  [22, 18],
  [30, 24],
] as const;

const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

/** A placeholder for a card's words: a rounded bar, in the quiet grey
 *  unless the words it stands for are coloured. Faded by `fillOpacity`,
 *  not a `/25` class: that is a `color-mix()`, which iOS 15's WebKit
 *  cannot read, and an SVG fill it cannot read paints black. */
function Words({
  x,
  y,
  w,
  h = 8,
  className = "fill-muted-foreground",
  opacity = 0.25,
}: {
  x: number;
  y: number;
  w: number;
  h?: number;
  className?: string;
  opacity?: number;
}) {
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      rx={h / 2}
      className={className}
      fillOpacity={opacity}
    />
  );
}

/** A track a bar fills: darker than the card on dark, as the page's own
 *  tracks are cut in (§14o), and a hairline grey on light. */
function Track({ x, y, w }: { x: number; y: number; w: number }) {
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={5}
      rx={2.5}
      className="fill-border dark:fill-track"
    />
  );
}

function Card({
  index,
  viewBox,
  children,
}: {
  index: number;
  viewBox: string;
  children: ReactNode;
}) {
  const at = CARDS[index];
  return (
    <div
      className="dayone-land absolute"
      data-dayone=""
      style={{
        left: pct(at.left, STAGE_W),
        top: pct(at.top, STAGE_H),
        width: pct(at.width, STAGE_W),
        ...delay(at.land),
      }}
    >
      <div className="dayone-tilt overflow-hidden rounded-[14px] bg-card surface-flat">
        <svg viewBox={viewBox} className="block h-auto w-full">
          {children}
        </svg>
      </div>
    </div>
  );
}

export function DayOnePicture() {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto w-full max-w-[358px]"
      style={{ aspectRatio: `${STAGE_W} / ${STAGE_H}` }}
      data-testid="progress-day-one-picture"
    >
      {/* The Performance card: its verdict, then lifting and running
          against the usual week. */}
      <Card index={0} viewBox="0 0 210 98">
        <Words x={14} y={14} w={90} />
        {/* The verdict, in its own purple ("Sharpening"). */}
        <Words
          x={14}
          y={32}
          w={120}
          h={14}
          className="fill-lifting-strong"
          opacity={0.55}
        />
        <Track x={14} y={62} w={182} />
        <rect
          x={14}
          y={62}
          width={182 * 0.7}
          height={5}
          rx={2.5}
          className="dayone-grow fill-lifting"
          style={delay(600)}
        />
        <Track x={14} y={79} w={182} />
        <rect
          x={14}
          y={79}
          width={182 * 0.52}
          height={5}
          rx={2.5}
          className="dayone-grow fill-running"
          style={delay(700)}
        />
      </Card>

      {/* The weeks: lifting under running, rising one after another. */}
      <Card index={1} viewBox="0 0 200 118">
        <Words x={14} y={14} w={70} />
        {WEEKS.map(([lift, run], i) => {
          const w = 34;
          const x = 14 + i * (w + 12);
          const base = 104;
          return (
            <g key={x} className="dayone-rise" style={delay(900 + i * 60)}>
              <rect
                x={x}
                y={base - lift}
                width={w}
                height={lift}
                rx={4}
                className="fill-lifting"
              />
              <rect
                x={x}
                y={base - lift - 2 - run}
                width={w}
                height={run}
                rx={4}
                className="fill-running"
              />
            </g>
          );
        })}
      </Card>

      {/* A trend: its name, its change and its line. */}
      <Card index={2} viewBox="0 0 186 106">
        <Words x={14} y={16} w={64} />
        <rect
          x={138}
          y={14}
          width={34}
          height={12}
          rx={4}
          className="fill-success"
          fillOpacity={0.5}
        />
        <path
          d="M16 82 C 36 80, 44 70, 62 72 S 92 58, 110 62 S 142 46, 172 42"
          pathLength={1}
          fill="none"
          strokeWidth={2.5}
          strokeLinecap="round"
          className="dayone-draw stroke-lifting-strong"
          style={delay(1250)}
        />
      </Card>
    </div>
  );
}

/**
 * The first-week card: the picture, then the words and the button the
 * card has always had.
 */
export default function ProgressDayOne() {
  return (
    <div className="space-y-4 pb-10 text-center" role="status">
      <DayOnePicture />
      <div className="space-y-4 px-[24px]">
        <div className="space-y-2">
          {/* Day one is a starting line (DS4 words rules): the first
              step, and what fills. The rules' rewrite of "No analytics
              yet". */}
          <p className="text-h3 font-bold text-foreground break-words tracking-tight text-balance">
            Your first week starts here
          </p>
          <p className="text-small text-muted-foreground max-w-[260px] mx-auto leading-relaxed text-pretty">
            Finish your first workout and this page draws your sessions, kg
            lifted and km run.
          </p>
        </div>
        {/* The screen's one filled button is neutral, as Home's and
            Train's Start are (§14m rule 12). */}
        <Link to="/program" className={buttonClasses({ variant: "neutral" })}>
          Start a workout
        </Link>
      </div>
    </div>
  );
}
