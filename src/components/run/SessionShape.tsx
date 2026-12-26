const GAP = 2;
const WIDTH = 7;
const HEIGHT = 44;

/** A planned session as a row of bars, each as tall as its effort
 *  (`sessionBars`). Decoration: the words beside it say what it is. Takes
 *  its colour from the text colour. */
export default function SessionShape({
  bars,
  className,
}: {
  bars: readonly number[];
  className?: string;
}) {
  const width = bars.length * (WIDTH + GAP) - GAP;
  return (
    <svg
      viewBox={`0 0 ${width} ${HEIGHT}`}
      fill="currentColor"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {bars.map((effort, i) => {
        const height = HEIGHT * effort;
        return (
          <rect
            key={i}
            x={i * (WIDTH + GAP)}
            y={HEIGHT - height}
            width={WIDTH}
            height={height}
            rx={3}
            // The rests stand back, so the work is what is counted.
            opacity={effort < 0.4 ? 0.5 : 1}
          />
        );
      })}
    </svg>
  );
}
