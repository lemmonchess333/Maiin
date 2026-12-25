/**
 * "How many pull-ups can you do?" (H5): asked where a plan would hand them
 * out (`asksPullUps`), in setup, Add lifting and Settings. Under five, the
 * plan starts with an easier pull. Nothing is chosen until the person
 * chooses it, and an unanswered question changes nothing.
 */
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  PULL_UPS_OPTIONS,
  underFivePullUps,
  type PullUps,
} from "@/features/program/programLabels";

export default function PullUpsQuestion({
  heading: Heading = "h2",
  headingClassName = "text-base font-semibold",
  value,
  onChange,
}: {
  heading?: "h2" | "h3";
  headingClassName?: string;
  value: PullUps | undefined;
  onChange: (pullUps: PullUps) => void;
}) {
  return (
    <div className="space-y-2">
      <Heading className={headingClassName}>
        {/* Whole, where a narrow phone broke it at the hyphen. */}
        How many <span className="whitespace-nowrap">pull-ups</span> can you do?
      </Heading>
      <SegmentedControl
        ariaLabel="How many pull-ups can you do?"
        layout="fill-wrap"
        options={PULL_UPS_OPTIONS.map((option) => ({ ...option }))}
        value={value}
        onChange={onChange}
      />
      <p className="text-xs text-muted-foreground">
        {underFivePullUps(value)
          ? "Your plan starts with an easier pull."
          : "In a row, from straight arms. Under 5, your plan starts with an easier pull."}
      </p>
    </div>
  );
}
