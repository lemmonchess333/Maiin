import Avatar from "@/components/Avatar";
import SectionHeading from "@/components/ui/SectionHeading";
import type { CircleRecentLine } from "@/features/goalSpace/circleWeek";
import { getTimeAgo } from "@/lib/timeAgo";

/** What has happened in a Circle lately, in its sheet. */
export default function CircleRecent({
  lines,
}: {
  lines: readonly CircleRecentLine[];
}) {
  return (
    <section className="space-y-2">
      <SectionHeading size="compact" as="h3">
        Recent
      </SectionHeading>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing yet. Cheers and shared sessions show here.
        </p>
      ) : (
        <div className="rounded-2xl bg-card px-4 surface-flat">
          {lines.map((line) => (
            <div
              key={line.id}
              className="row-divider flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1 py-2.5 [--row-start:48px] [--row-end:0px]"
            >
              <Avatar
                photoURL={line.photoURL}
                displayName={line.name}
                size="md"
              />
              <p className="min-w-[min(7em,100%)] flex-1 text-sm break-words text-foreground">
                <span className="font-semibold">{line.name}</span>{" "}
                <span className="text-muted-foreground">
                  {line.did} · {getTimeAgo(new Date(line.at))}
                </span>
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
