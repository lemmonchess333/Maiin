import { MIN_DEFICIT_BMI } from "@/lib/goalWeightPlan";
import { cn } from "@/lib/utils";

/** Where to find support with food or weight, under any line that names the
 *  limit. */
export function BeatSupportLink() {
  return (
    <a
      href="https://www.beateatingdisorders.org.uk/"
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center rounded-md font-medium text-foreground underline underline-offset-2 break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      Support from Beat (UK)
    </a>
  );
}

/**
 * Calm maintenance notice shown when current or target BMI is below 18.5
 * (CAP Code 13.3 / legal audit 6.4).
 */
export default function DeficitBmiNotice({
  className,
}: {
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-xl bg-muted/40 p-3 text-sm text-muted-foreground space-y-1",
        className
      )}
    >
      <p className="break-words">
        Tropos does not set a calorie deficit below a BMI of{" "}
        <span className="font-mono tabular-nums">{MIN_DEFICIT_BMI}</span>, so
        your target stays at maintenance.
      </p>
      <BeatSupportLink />
    </div>
  );
}
