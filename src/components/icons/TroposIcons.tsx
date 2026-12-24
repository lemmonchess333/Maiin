import type { ReactNode, SVGProps } from "react";

/**
 * Tropos's own icons for its own ideas: the sports, the kinds of run, the
 * gyms, food, water, body weight, rest and the streak. Drawn on the tab
 * bar's grid (`TabIcons.tsx`), with its round caps and joins. Tools and
 * arrows (search, edit, delete, close) stay lucide.
 *
 * They drop in where a lucide icon stood: size one with a class
 * ("size-4") or `size`. `filled` is the state form: done, on, open, or a
 * small mark beside data (14 px and under). The outline is an action or
 * a label.
 *
 * A line keeps its weight as the icon shrinks, so a 14 px icon is as
 * strong as the words beside it: the stroke is set from the drawn size.
 */

/** Stroke in grid units by drawn size, so a line stays 1.3 to 1.8 px. */
const STROKES: readonly (readonly [px: number, stroke: number])[] = [
  [12, 2.6],
  [14, 2.4],
  [16, 2.2],
  [18, 2.05],
  [20, 1.9],
  [24, 1.8],
];

/** The drawn size a class asks for: "size-3.5" is 14, "size-[18px]" 18.
 *  The last one wins, as it does in `cn`. */
function classPx(className: string | undefined): number | null {
  let px: number | null = null;
  for (const m of (className ?? "").matchAll(
    /(?:^|\s)(?:size|w)-(?:\[([\d.]+)px\]|([\d.]+))(?=\s|$)/g
  ))
    px = m[1] ? Number(m[1]) : Number(m[2]) * 4;
  return px;
}

function strokeAt(px: number): number {
  let best = STROKES[0];
  for (const row of STROKES)
    if (Math.abs(row[0] - px) <= Math.abs(best[0] - px)) best = row;
  return best[1];
}

export interface TroposIconProps extends SVGProps<SVGSVGElement> {
  /** The state form: done, on, open, or a small mark beside data. */
  filled?: boolean;
  /** Drawn size in px, where no size class is given. */
  size?: number;
}

/** One of the set, as a component. */
export type TroposIcon = ReturnType<typeof make>;

function make(name: string, outline: ReactNode, filledForm?: ReactNode) {
  function Icon({
    filled = false,
    size = 24,
    className,
    ...props
  }: TroposIconProps) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeAt(classPx(className) ?? size)}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        data-icon={name}
        className={className}
        {...props}
      >
        {filled ? (filledForm ?? outline) : outline}
      </svg>
    );
  }
  Icon.displayName = name;
  return Icon;
}

/** A run. */
export const RunIcon = make(
  "RunIcon",
  <>
    <circle cx="15.1" cy="4.4" r="2.35" fill="currentColor" stroke="none" />
    <path d="M6.3 11 9 8.5l4 .3 2.9 3.2 3.3-.5" />
    <path d="M12.6 9l-2.1 5 3.9 2.7-.9 4.5" />
    <path d="M9.7 16.3l-1.6 2.5-4.1-.3" />
  </>,
  <>
    <circle cx="15.2" cy="4.4" r="2.3" fill="currentColor" stroke="none" />
    <g strokeWidth="2.7">
      <path d="M6.4 10.9 9 8.4l4 .3 2.9 3.2 3.3-.5" strokeWidth="2.1" />
      <path d="M12.5 9.2l-2 4.7" strokeWidth="3.6" />
      <path
        d="M10.6 14.1l3.8 2.6-.9 4.3M9.7 16.1l-1.6 2.5-3.9-.3"
        strokeWidth="2.3"
      />
    </g>
  </>
);

/** A walk. */
export const WalkIcon = make(
  "WalkIcon",
  <>
    <circle cx="12.8" cy="4.1" r="2.2" fill="currentColor" stroke="none" />
    <path d="M12.2 8.6l-1.3 5.6 3.5 2.9 1 4.2" />
    <path d="M10.7 15l-.8 2.7-2.3 3.5" />
    <path d="M7.7 13.1l.7-3 3.8-1.5 2.3 2.9 2.8 .8" />
  </>
);

/** A ride. */
export const BikeIcon = make(
  "BikeIcon",
  <>
    <circle cx="5.7" cy="16.9" r="3.3" />
    <circle cx="18.3" cy="16.9" r="3.3" />
    <circle cx="16" cy="4.5" r="2.1" fill="currentColor" stroke="none" />
    <path d="M12.2 17.2v-4.2l-3.1-2.5 4.4-3.4 2.4 3h2.9" />
  </>
);

/** A swim. */
export const SwimIcon = make(
  "SwimIcon",
  <>
    <circle cx="18.1" cy="9.5" r="2.25" fill="currentColor" stroke="none" />
    <path d="M5.8 12.7l4.7-3.3-2.7-2.4 4.2-2 5.2 6.2" />
    <path d="M2.8 16.1c1.5 1.2 3.1 1.2 4.6 0s3.1-1.2 4.6 0 3.1 1.2 4.6 0 3.1-1.2 4.6 0" />
    <path d="M5.1 19.9c1.5 .9 2.9 .8 4.3-.2 1.7-1.2 3.5-1.2 5.2 0 1.4 1 2.8 1.1 4.3 .2" />
  </>
);

/** The rowing machine. */
export const RowIcon = make(
  "RowIcon",
  <>
    <circle cx="6.7" cy="4.7" r="2.2" fill="currentColor" stroke="none" />
    <path d="M5.6 9l2 6.3 6.6-.6 2.7 1.3" />
    <path d="M5.9 10.2l4.3 1.2 7.6-.6" />
    <circle cx="19.3" cy="13.8" r="2.3" />
    <path d="M2.8 19.5h18.4" />
    <path d="M5.7 17.3h4" />
  </>
);

/** The SkiErg. */
export const SkiErgIcon = make(
  "SkiErgIcon",
  <>
    <circle cx="8.6" cy="5.3" r="2.2" fill="currentColor" stroke="none" />
    <path d="M18.5 2.8v17.4M14.5 20.5h7" />
    <path d="M18.4 5.2l-3.3 4.9-6.9-.5" />
    <path d="M8.1 9.7l-2.3 4.6 3.8 2.3-.8 4" />
  </>
);

/** The elliptical. */
export const EllipticalIcon = make(
  "EllipticalIcon",
  <>
    <circle cx="9.6" cy="4.2" r="2.2" fill="currentColor" stroke="none" />
    <path d="M9.3 8.4l-.3 5 3.5 2.1-.3 2.9" />
    <path d="M9 13.4l-2.1 2.1-.9 2.3" />
    <path d="M9.3 8.9l2.7 2.6 4.3-1.4" />
    <path d="M15.8 5.7l2.7 14.6" />
    <path d="M4 18.3l3.3 1M10.3 19.3l3.5-.8M2.8 21.7h18.4" />
  </>
);

/** A run indoors. */
export const TreadmillIcon = make(
  "TreadmillIcon",
  <>
    <path d="M2.8 20.2h14.7" />
    <path d="M17.5 20.2 20.2 7.7h-2.7" />
    <circle cx="11.5" cy="4.2" r="2" fill="currentColor" stroke="none" />
    <path d="M5.5 9.5 7.7 7.9l3 .3 1.9 2.3 2.3-.3" />
    <path d="M10.3 8.4l-1.4 3.5 2.7 1.9-.5 3" />
    <path d="M8.3 13.5l-1.2 1.9-2.7-.2" />
  </>
);

/** Shoes, and a run with no plan. */
export const ShoeIcon = make(
  "ShoeIcon",
  <>
    <g transform="translate(12 12) scale(1.08) translate(-12 -12.7)">
      <path d="M3.7 8.2c1.5 1.1 3.4 .8 4.5-.6l1-1.2 5.1 5c1 1 2.2 1.5 3.5 1.8 2 .5 3.4 1.3 3.4 3v.3c0 1.6-1.2 2.7-2.9 2.7H4.9a2 2 0 0 1-2-2c0-3 .4-6 .8-9Z" />
      <path d="M3 15.7h18" />
      <path d="M10.3 11.2l1.5-1.5M12.9 13.2l1.2-1.7" />
    </g>
  </>,
  <>
    <g transform="translate(12 12) scale(1.08) translate(-12 -12.7)">
      <path
        stroke="none"
        fill="currentColor"
        d="M3.3 7.2c.1-.6 .7-.8 1.2-.4 1.2 .8 2.3 .5 3.1-.5l.9-1.1c.4-.5 1.1-.5 1.5-.1l1.5 1.5-1.5 1.5a.65 .65 0 0 0 .9 .9l1.5-1.5 1 1-1.2 1.2a.65 .65 0 0 0 .9 .9l1.3-1.2c.8 .7 1.9 1.2 3.1 1.5 2 .5 3.7 1.3 4.2 3.1H2.3c.1-2.3 .6-4.6 1-6.8ZM2.2 15.5h19.9v.3c0 2.2-1.6 3.7-3.8 3.7H5a2.8 2.8 0 0 1-2.8-2.8Z"
      />
    </g>
  </>
);

/** Lifting: the Train tab's dumbbell, larger on its grid so it holds at 16 px. */
export const LiftIcon = make(
  "LiftIcon",
  <>
    <g>
      <rect x="5.5" y="5.3" width="3" height="13.4" rx="1.1" />
      <rect x="15.5" y="5.3" width="3" height="13.4" rx="1.1" />
      <rect x="2.4" y="8.3" width="3.1" height="7.4" rx="1.1" />
      <rect x="18.5" y="8.3" width="3.1" height="7.4" rx="1.1" />
    </g>
    <path d="M8.5 12h7" />
  </>,
  <>
    <g fill="currentColor">
      <rect x="5.5" y="5.3" width="3" height="13.4" rx="1.1" />
      <rect x="15.5" y="5.3" width="3" height="13.4" rx="1.1" />
      <rect x="2.4" y="8.3" width="3.1" height="7.4" rx="1.1" />
      <rect x="18.5" y="8.3" width="3.1" height="7.4" rx="1.1" />
    </g>
    <path d="M8.5 12h7" />
  </>
);

/** The plate calculator. */
export const PlatesIcon = make(
  "PlatesIcon",
  <>
    <path d="M2.5 12H6M17.5 12h4" />
    <g fill="currentColor">
      <rect x="6.3" y="4.2" width="2.9" height="15.6" rx="1" />
      <rect x="12.4" y="7" width="2.6" height="10" rx="1" />
    </g>
    <path d="M9.2 12h3.2" />
  </>
);

/** A gym with a barbell and a rack. */
export const RackIcon = make(
  "RackIcon",
  <>
    <path d="M6.5 3.5v17M17.5 3.5v17M4.3 20.5h4.4M15.3 20.5h4.4M6.5 4.5h11" />
    <path d="M2.3 10.5h19.4" />
    <path d="M4 8.3v4.4M20 8.3v4.4" strokeWidth="2.6" />
  </>
);

/** A home gym. */
export const KettlebellIcon = make(
  "KettlebellIcon",
  <>
    <path d="M8.3 10.1 7.3 5.6a1.9 1.9 0 0 1 1.9-2.3h5.6a1.9 1.9 0 0 1 1.9 2.3l-1 4.5" />
    <path d="M12 8.7a6.3 6.3 0 0 1 4.7 10.5c-.7 .8-1.5 1.3-2.5 1.3H9.8c-1 0-1.8-.5-2.5-1.3A6.3 6.3 0 0 1 12 8.7Z" />
  </>
);

/** Training with body weight. */
export const PullUpBarIcon = make(
  "PullUpBarIcon",
  <>
    <circle cx="12" cy="7.8" r="2.2" fill="currentColor" stroke="none" />
    <path d="M2.8 3.5h18.4" />
    <path d="M6.5 3.7v5.6l3.6 3h3.8l3.6-3V3.7" />
    <path d="M10.3 12.5v5l-.5 3.5M13.7 12.5v5l.5 3.5" />
  </>
);

/** A hotel gym, and training while away. */
export const SuitcaseIcon = make(
  "SuitcaseIcon",
  <>
    <rect x="4.5" y="7.5" width="15" height="12" rx="2" />
    <path d="M9 7.5V5a1.2 1.2 0 0 1 1.2-1.2h3.6A1.2 1.2 0 0 1 15 5v2.5M9 11v5M15 11v5" />
  </>
);

/** A tempo or threshold run: a pace held. */
export const TempoIcon = make(
  "TempoIcon",
  <>
    <path d="M5 18.4a8.8 8.8 0 1 1 14 0" />
    <path d="M12.3 13l3.5-4.3" />
    <circle cx="12" cy="13.4" r="1.6" fill="currentColor" stroke="none" />
  </>
);

/** Intervals: hard, easy, hard. */
export const IntervalsIcon = make(
  "IntervalsIcon",
  <>
    <path d="M2.8 17.8h3V6.3h4.1v11.5h4.2V6.3h4.1v11.5h3" />
  </>
);

/** A run that gets quicker in steps. */
export const ProgressionIcon = make(
  "ProgressionIcon",
  <>
    <path d="M3 18.5h4.5v-4H12v-4h4.5v-4H21" />
  </>
);

/** Hills. */
export const HillsIcon = make(
  "HillsIcon",
  <>
    <path d="M2.8 18c3.6 0 3.2-9.5 6.2-9.5 2.4 0 2.4 5 4 5s1.5-3 3.2-3c2.2 0 2.2 7.5 5 7.5" />
  </>,
  <>
    <path
      d="M2.6 19c3.9 0 3.4-11 6.6-11 2.5 0 2.5 5.2 4.1 5.2s1.5-2.7 3.1-2.7c2.2 0 2.3 8.5 5 8.5Z"
      fill="currentColor"
    />
  </>
);

/** The long run. */
export const LongRunIcon = make(
  "LongRunIcon",
  <>
    <path d="M9 4.5 4 19.5M15 4.5l5 15" />
    <path d="M12 5.5v1.5M12 10.5v2.2M12 16.4v3.1" />
  </>,
  <>
    <path
      stroke="none"
      fill="currentColor"
      fillRule="evenodd"
      d="M8.9 3.5h6.2a1 1 0 0 1 .95 .7l4.8 15a1 1 0 0 1-.95 1.3H4.1a1 1 0 0 1-.95-1.3l4.8-15a1 1 0 0 1 .95-.7ZM11.2 5.8v1.8h1.6V5.8ZM11.1 10.3v2.5h1.8v-2.5ZM11 15.4v3.4h2v-3.4Z"
    />
  </>
);

/** A race. The plain flag means report. */
export const RaceIcon = make(
  "RaceIcon",
  <>
    <path d="M5 21V4" />
    <path d="M5 4.5h14.5v9.5H5" />
    <path
      d="M9.8 4.5v4.75h4.85V14M5 9.25h4.8M14.65 9.25h4.85"
      strokeWidth="1"
    />
    <path
      d="M5 4.5h4.8v4.75H5ZM14.65 4.5h4.85v4.75h-4.85ZM9.8 9.25h4.85V14H9.8Z"
      fill="currentColor"
      stroke="none"
    />
  </>
);

/** A rest day. */
export const RestIcon = make(
  "RestIcon",
  <>
    <path
      d="M19.8 14.8A8.4 8.4 0 1 1 9.4 4.3a6.9 6.9 0 0 0 10.4 10.5Z"
      fill="currentColor"
    />
    <path d="M15 4h4.3L15 8.7h4.3" />
  </>
);

/** Light or dark. */
export const ThemeIcon = make(
  "ThemeIcon",
  <>
    <circle cx="12" cy="12" r="8.7" />
    <path d="M12 3.3a8.7 8.7 0 0 0 0 17.4Z" fill="currentColor" />
  </>
);

/** The streak, where one colour is wanted; the coloured flame is `StreakFlame`. */
export const StreakIcon = make(
  "StreakIcon",
  <>
    <path d="M12.7 2.6c.2 3.2 1.7 4.9 3.3 6.7 1.6 1.8 2.9 3.5 2.9 5.9a6.9 6.9 0 0 1-13.8 0c0-2.3 1.1-4.1 2.5-5.3 .1 1.5 .6 2.5 1.5 3-.1-4 .9-7.7 3.6-10.3Z" />
  </>,
  <>
    <path
      fill="currentColor"
      fillRule="evenodd"
      stroke="none"
      d="M13.2 1.5c.3 3.3 1.7 5.1 3.4 7 1.7 1.9 3.2 3.9 3.2 6.7a7.8 7.8 0 0 1-15.6 0c0-3.1 1.6-5.3 3.7-6.8 .1 1.3 .3 2.1 .8 2.7 .1-3.8 1.4-7.2 4.5-9.6ZM12 13.2c-1.7 1.3-2.8 2.4-2.8 4a2.8 2.8 0 0 0 5.6 0c0-1.6-1.1-2.7-2.8-4Z"
    />
  </>
);

/** A raised hand. For props. */
export const PropsIcon = make(
  "PropsIcon",
  <>
    <path d="M8.2 12.5V6.2a1.5 1.5 0 0 1 3 0V11M11.2 10.5V4.7a1.5 1.5 0 0 1 3 0V11M14.2 6.3a1.5 1.5 0 0 1 3 0v5.2M17.2 9a1.5 1.5 0 0 1 3 0v5.2a7 7 0 0 1-7 7h-.8a6.8 6.8 0 0 1-5.3-2.6L3.5 14.4a1.55 1.55 0 0 1 2.3-2.05l2.4 2.3v-2.5" />
  </>,
  <>
    <g fill="currentColor" stroke="none">
      <path d="M7.2 6.3a1.7 1.7 0 0 1 3.4 0v5h.6V4.2a1.7 1.7 0 0 1 3.4 0v7.1h.6V6a1.7 1.7 0 0 1 3.3 0v6h.6V9.4a1.6 1.6 0 0 1 3.2 0v4.8a7.9 7.9 0 0 1-7.9 7.9h-1.2a7.7 7.7 0 0 1-6-2.9L2.6 14.4a2 2 0 0 1 3-2.7l1.6 1.5Z" />
    </g>
  </>
);

/** Food: the Food tab's bowl. */
export const FoodIcon = make(
  "FoodIcon",
  <>
    <path d="M2.9 11.5h18.2a9.1 9.1 0 0 1-18.2 0Z" />
    <path d="M12 11.3c0-3.9 2-7 6.5-8.2-.1 4.2-2.4 7.1-6.5 8.2Z" />
  </>,
  <>
    <path d="M2.9 11.5h18.2a9.1 9.1 0 0 1-18.2 0Z" fill="currentColor" />
    <path
      d="M12 11.3c0-3.9 2-7 6.5-8.2-.1 4.2-2.4 7.1-6.5 8.2Z"
      fill="currentColor"
    />
  </>
);

/** Protein. */
export const ProteinIcon = make(
  "ProteinIcon",
  <>
    <path d="M10.1 14.2c-1.9-1.9-1.3-5.9 1.3-8.5 2.6-2.6 6.1-2.9 8-1s1.6 5.4-1 8-6.4 3.4-8.3 1.5Z" />
    <path d="M10 14.2l-3.2 3.1a1.9 1.9 0 1 0-2.7 2 1.9 1.9 0 1 0 3.7 .4c0-.4-.1-.7-.3-1l3.2-3.3" />
    <path d="M14.2 7.3c.9-.8 2-1.2 3-1.1" />
  </>,
  <>
    <path
      fill="currentColor"
      d="M10.1 14.2c-1.9-1.9-1.3-5.9 1.3-8.5 2.6-2.6 6.1-2.9 8-1s1.6 5.4-1 8-6.4 3.4-8.3 1.5Z"
    />
    <path d="M10 14.2l-3.2 3.1a1.9 1.9 0 1 0-2.7 2 1.9 1.9 0 1 0 3.7 .4c0-.4-.1-.7-.3-1l3.2-3.3" />
  </>
);

/** Carbs. */
export const CarbsIcon = make(
  "CarbsIcon",
  <>
    <g transform="translate(12 12) scale(1.1) translate(-12 -12)">
      <path d="M6.2 11.3A3.9 3.9 0 0 1 7.7 4h8.6a3.9 3.9 0 0 1 1.5 7.3v7a1.7 1.7 0 0 1-1.7 1.7H7.9a1.7 1.7 0 0 1-1.7-1.7Z" />
    </g>
  </>,
  <>
    <g transform="translate(12 12) scale(1.1) translate(-12 -12)">
      <path
        fill="currentColor"
        d="M6.2 11.3A3.9 3.9 0 0 1 7.7 4h8.6a3.9 3.9 0 0 1 1.5 7.3v7a1.7 1.7 0 0 1-1.7 1.7H7.9a1.7 1.7 0 0 1-1.7-1.7Z"
      />
    </g>
  </>
);

/** Fat. */
export const FatIcon = make(
  "FatIcon",
  <>
    <path d="M12 3c2.3 0 3.3 1.9 3.9 4 .7 2.4 2.9 3.7 2.9 7.2A6.8 6.8 0 0 1 12 21a6.8 6.8 0 0 1-6.8-6.8c0-3.5 2.2-4.8 2.9-7.2 .6-2.1 1.6-4 3.9-4Z" />
    <circle cx="12" cy="14.5" r="2.5" fill="currentColor" />
  </>,
  <>
    <path
      stroke="none"
      fill="currentColor"
      fillRule="evenodd"
      d="M12 2.1c2.9 0 4.1 2.3 4.7 4.6 .7 2.4 3 3.7 3 7.5a7.7 7.7 0 0 1-15.4 0c0-3.8 2.3-5.1 3-7.5 .6-2.3 1.8-4.6 4.7-4.6ZM12 11.1a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Z"
    />
  </>
);

/** Water. */
export const WaterIcon = make(
  "WaterIcon",
  <>
    <path d="M12 3.2c3.3 3.3 6.3 6.7 6.3 10.7a6.3 6.3 0 0 1-12.6 0c0-4 3-7.4 6.3-10.7Z" />
  </>,
  <>
    <path
      d="M12 3.2c3.3 3.3 6.3 6.7 6.3 10.7a6.3 6.3 0 0 1-12.6 0c0-4 3-7.4 6.3-10.7Z"
      fill="currentColor"
    />
  </>
);

/** Body weight: a scale you stand on. */
export const BodyWeightIcon = make(
  "BodyWeightIcon",
  <>
    <rect x="3.2" y="3.2" width="17.6" height="17.6" rx="4.3" />
    <path d="M7.3 12.3a4.7 4.7 0 0 1 9.4 0Z" />
    <path d="M12 12l1.6-2.5" />
  </>
);
