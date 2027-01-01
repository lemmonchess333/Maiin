import { FilterChip } from "@/components/ui/FilterChip";
import SectionHeading from "@/components/ui/SectionHeading";
import {
  CIRCLE_STATUSES,
  type CircleStatus,
} from "@/features/goalSpace/goalSpaceTypes";

const LABEL: Record<CircleStatus, string> = {
  on_track: "On track",
  push: "Want a push",
  easy: "Easy week",
};

/** How the viewer's week is going, in one tap, for their own row in the
 *  Circle. A second tap takes it back. */
export default function CircleStatusPicker({
  value,
  onPick,
}: {
  value: CircleStatus | null;
  onPick: (status: CircleStatus | null) => unknown;
}) {
  return (
    <section className="space-y-2">
      <SectionHeading size="compact" as="h3">
        How’s your week?
      </SectionHeading>
      <div
        role="group"
        aria-label="How’s your week?"
        className="flex flex-wrap gap-2"
      >
        {CIRCLE_STATUSES.map((status) => (
          <FilterChip
            key={status}
            picked={value === status}
            className="min-h-[44px] flex-1 before:hidden"
            onClick={() => void onPick(value === status ? null : status)}
          >
            {LABEL[status]}
          </FilterChip>
        ))}
      </div>
    </section>
  );
}
