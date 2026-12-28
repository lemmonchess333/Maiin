import { useId } from "react";
import { AnimatePresence, m } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import type { LiftUnit } from "@/lib/liftLoad";
import { DURATION_FAST, EASE_OUT, SPRING_PLATE } from "@/lib/motion";
import { plateLook } from "@/lib/plateLook";
import type { PlateCount } from "@/lib/plateMath";

/* The drawing's own units: 353 across, as wide as the sheet on a phone. */
const WIDTH = 353;
const HEIGHT = 140;
const MIDDLE = HEIGHT / 2;
/** The thick end the plates go on, and how much of it they may fill. */
const SLEEVE = 118;
const COLLAR = 11;
const ROOM = 103;
const GAP = 2;
/** How far out a plate starts as it slides on. */
const FROM = 34;

/** One side's plates, out from the collar. A stack too thick for the sleeve
 *  is drawn thinner, never cut. */
function stack(perSide: readonly PlateCount[], unit: LiftUnit) {
  const each = perSide.flatMap(({ plate, count }) =>
    Array.from({ length: count }, (_, i) => ({
      key: `${plate}-${i}`,
      plate,
      ...plateLook(plate, unit),
    }))
  );
  const thick = each.reduce((sum, { width }) => sum + width + GAP, 0);
  const by = Math.min(1, ROOM / thick);
  let at = SLEEVE - COLLAR - 1;
  return each.map((plate) => {
    const width = plate.width * by;
    at -= width;
    const x = at;
    at -= GAP * by;
    return { ...plate, width, x };
  });
}

/**
 * The whole bar with its plates on, painted as competition plates are, so
 * the picture matches the rack (owner, 26 December 2026, DESIGN_DECISIONS
 * §14bd). It was one end of a bar with purple blocks on it.
 *
 * A plate added slides on at both ends at once, and the plates outside it
 * move over for it; one taken off slides out. Reduce Motion puts them
 * straight there. The figure over it and the chips under it say the same in
 * words, so it is not read out.
 */
export default function Barbell({
  perSide,
  unit,
}: {
  perSide: readonly PlateCount[];
  unit: LiftUnit;
}) {
  const reduced = useReducedMotion();
  const id = `bar${useId().replace(/\W/g, "")}`;
  const steel = `url(#${id}-steel)`;
  const plates = stack(perSide, unit);

  /* One end, drawn on the left; the right is its reflection, with the
     numbers turned back. */
  const end = (mirrored: boolean) => (
    <g
      data-barbell-end=""
      transform={mirrored ? `translate(${WIDTH} 0) scale(-1 1)` : undefined}
    >
      <rect y={MIDDLE - 8.5} width={SLEEVE} height={17} rx={4} fill={steel} />
      <AnimatePresence initial={false}>
        {plates.map(({ key, plate, paint, height, width, x }) => (
          <m.g
            key={key}
            data-plate={plate}
            data-plate-paint={paint}
            initial={reduced ? false : { x: x - FROM, opacity: 0 }}
            animate={{ x, opacity: 1 }}
            exit={
              reduced
                ? { opacity: 0, transition: { duration: 0, ease: EASE_OUT } }
                : {
                    x: x - FROM,
                    opacity: 0,
                    transition: { duration: DURATION_FAST, ease: EASE_OUT },
                  }
            }
            transition={reduced ? { duration: 0 } : SPRING_PLATE}
          >
            <g transform={`translate(0 ${MIDDLE - height / 2})`}>
              <rect
                width={width}
                height={height}
                rx={Math.min(5, width / 3)}
                className="plate-body"
              />
              {[`${id}-light`, `${id}-lip`].map((shade) => (
                <rect
                  key={shade}
                  width={width}
                  height={height}
                  rx={Math.min(5, width / 3)}
                  fill={`url(#${shade})`}
                />
              ))}
            </g>
            {width >= 15 && (
              <text
                x={mirrored ? -width / 2 : width / 2}
                y={MIDDLE}
                transform={mirrored ? "scale(-1 1)" : undefined}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={width >= 20 ? 15 : 12}
                className="plate-number font-bold"
              >
                {plate}
              </text>
            )}
          </m.g>
        ))}
      </AnimatePresence>
      <rect
        x={SLEEVE - COLLAR}
        y={MIDDLE - 16}
        width={COLLAR}
        height={32}
        rx={4}
        fill={steel}
        className="bar-edge"
      />
    </g>
  );

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      data-testid="barbell"
      className="barbell mx-auto block w-full max-w-[353px]"
    >
      <defs>
        <linearGradient id={`${id}-steel`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" className="steel-1" />
          <stop offset="0.3" className="steel-2" />
          <stop offset="0.52" className="steel-3" />
          <stop offset="0.82" className="steel-4" />
          <stop offset="1" className="steel-5" />
        </linearGradient>
        {/* Light from above, and the plate's own rim at its outer face. */}
        <linearGradient id={`${id}-light`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="white" stopOpacity="0.26" />
          <stop offset="0.16" stopColor="white" stopOpacity="0.05" />
          <stop offset="0.44" stopColor="black" stopOpacity="0" />
          <stop offset="1" stopColor="black" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id={`${id}-lip`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="black" stopOpacity="0.3" />
          <stop offset="0.14" stopColor="black" stopOpacity="0.16" />
          <stop offset="0.15" stopColor="black" stopOpacity="0" />
        </linearGradient>
        <pattern
          id={`${id}-grip`}
          width="2.6"
          height="2.6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(30)"
        >
          <path d="M0 0H2.6M0 0V2.6" className="bar-grip" />
        </pattern>
      </defs>
      <rect
        x={SLEEVE - 2}
        y={MIDDLE - 5}
        width={WIDTH - 2 * SLEEVE + 4}
        height={10}
        fill={steel}
      />
      <rect
        x={SLEEVE + 18}
        y={MIDDLE - 5}
        width={WIDTH - 2 * SLEEVE - 36}
        height={10}
        fill={`url(#${id}-grip)`}
      />
      {end(false)}
      {end(true)}
    </svg>
  );
}
