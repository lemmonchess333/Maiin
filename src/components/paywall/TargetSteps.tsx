/**
 * A target through the weeks as a stepped line, today's in grey and the
 * weeks after it in the food colour. A line, not columns: columns that show
 * a 7% change have to start above zero, and drew it as a halving. It has no
 * figures, so the words beside it say the size; hidden from a screen reader.
 */
export default function TargetSteps({
  steps,
  className,
}: {
  steps: readonly number[];
  className?: string;
}) {
  const lo = Math.min(...steps);
  const span = Math.max(...steps) - lo;
  const y = (value: number) =>
    span === 0 ? 50 : Math.round(12 + (1 - (value - lo) / span) * 76);
  const width = 100 / steps.length;
  const x = (i: number) => Math.round(i * width * 100) / 100;
  const after = steps
    .slice(1)
    .map((value, i) => `V ${y(value)} H ${x(i + 2)}`)
    .join(" ");
  const line = {
    fill: "none",
    strokeWidth: 3,
    strokeLinejoin: "round",
    vectorEffect: "non-scaling-stroke",
  } as const;
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      width="100%"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        d={`M ${x(1)} ${y(steps[0])} ${after}`}
        className="stroke-nutrition"
        {...line}
      />
      <path
        d={`M 0 ${y(steps[0])} H ${x(1)}`}
        className="stroke-muted-foreground/75 dark:stroke-muted-foreground/60"
        {...line}
      />
    </svg>
  );
}
