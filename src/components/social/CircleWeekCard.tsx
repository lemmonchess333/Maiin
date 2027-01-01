import { useState } from "react";
import { UserPlus } from "lucide-react";
import Avatar from "@/components/Avatar";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import SportMark from "@/components/ui/SportMark";
import type {
  CircleMemberRow,
  CircleWeekView,
} from "@/features/goalSpace/circleWeek";
import { cn } from "@/lib/utils";
import CircleWeekBar from "./CircleWeekBar";
import ProfileLink from "./ProfileLink";
import ReactionMark from "./ReactionMark";

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/* The days' columns and the cheer's, the same under the letters and in each
   row. In px: they are marks and a control, which keep their size when the
   phone's text grows. */
const DAYS = "flex w-[126px] shrink-0";
const DAY = "flex w-[18px] items-center justify-center";
const CHEER = "flex w-[44px] shrink-0 justify-end";

function Marks({
  days,
  todayIndex,
}: {
  days: CircleMemberRow["days"];
  todayIndex: number;
}) {
  return (
    <>
      {days.map((kind, i) => (
        <span key={i} className={DAY}>
          {kind ? (
            <SportMark kind={kind} size={12} />
          ) : (
            <span
              className={cn(
                "size-[5px] rounded-full bg-muted-foreground",
                i > todayIndex ? "opacity-20" : "opacity-45"
              )}
            />
          )}
        </span>
      ))}
    </>
  );
}

/** A row's name and its marks side by side, or the marks under the name once
 *  a name would have less than 4.5em beside them (larger text, or a narrow
 *  phone). Either way the marks stay under their letters. */
const ROW = "flex min-h-[56px] flex-wrap items-center justify-end";
const WHO = "flex min-w-[min(calc(46px+4.5em),100%)] flex-1 items-center";

/**
 * A Circle's week, at the top of its sheet: everyone's sessions against
 * everyone's plans, and a row for each member with the days they trained
 * and a hand to cheer them with. In the order they joined, the viewer
 * first: it says who is in it and how the week is going, and ranks nobody.
 *
 * `friends` draws empty places under a person who is still alone in it.
 */
export default function CircleWeekCard({
  view,
  friends = 0,
  onCheer,
  onOpenProfile,
  showDays,
}: {
  view: CircleWeekView;
  friends?: number;
  onCheer: (uid: string) => void;
  onOpenProfile: () => void;
  /** False in an ended Circle: its people, and no week. */
  showDays: boolean;
}) {
  return (
    <section
      aria-label={showDays ? "This week" : "Members"}
      className="rounded-2xl bg-card p-4 surface-flat"
    >
      {showDays && view.planned > 0 && (
        <div className="mb-4 space-y-3">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-figure text-hero font-bold text-foreground">
              {view.done} of {view.planned}
            </span>
            <span className="text-sm text-muted-foreground">
              planned sessions done
            </span>
          </p>
          <CircleWeekBar bar={view.bar} />
        </div>
      )}
      {showDays && (
        <div aria-hidden className="flex justify-end pb-1">
          <svg width={126} height={16} className="shrink-0">
            {LETTERS.map((letter, i) => (
              <text
                key={i}
                x={9 + i * 18}
                y={8}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={12}
                className={
                  i === view.todayIndex
                    ? "fill-foreground font-bold"
                    : "fill-muted-foreground font-medium"
                }
              >
                {letter}
              </text>
            ))}
          </svg>
          <span className={CHEER} />
        </div>
      )}
      <ul aria-label="Members">
        {view.rows.map((row) => (
          <li key={row.uid} className={ROW}>
            <ProfileLink
              uid={row.uid}
              onClick={onOpenProfile}
              className={cn(WHO, "rounded-xl", PRESS_BUTTON)}
            >
              <Avatar
                photoURL={row.photoURL}
                displayName={row.name}
                size="md"
              />
              <span className="ml-[10px] min-w-0 flex-1 pr-1">
                <span
                  dir="auto"
                  className="block truncate text-sm font-semibold text-foreground"
                >
                  {row.name}
                </span>
                {showDays && row.note && (
                  <span
                    className={cn(
                      "block truncate text-xs",
                      row.asks
                        ? "font-semibold text-foreground"
                        : "text-muted-foreground"
                    )}
                  >
                    {row.note}
                  </span>
                )}
              </span>
            </ProfileLink>
            {showDays && (
              <>
                <span role="img" aria-label={row.daysSpoken} className={DAYS}>
                  <Marks days={row.days} todayIndex={view.todayIndex} />
                </span>
                <span className={CHEER}>
                  {row.cheer && (
                    <CheerButton
                      name={row.name}
                      sent={row.cheer === "sent"}
                      onCheer={() => onCheer(row.uid)}
                    />
                  )}
                </span>
              </>
            )}
          </li>
        ))}
        {Array.from({ length: friends }, (_, i) => (
          <li key={i} aria-hidden className={cn(ROW, i > 0 && "opacity-50")}>
            <span className={WHO}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground text-muted-foreground">
                <UserPlus className="size-4" />
              </span>
              <span className="ml-[10px] min-w-0 flex-1 truncate pr-1 text-sm text-muted-foreground">
                A friend
              </span>
            </span>
            <span className={DAYS}>
              <Marks days={Array(7).fill(null)} todayIndex={-1} />
            </span>
            <span className={CHEER} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One hand, one member, once a day: filled with a tick once it is given,
 *  as props are on a post. The button stays where it is, so focus does, and
 *  a second tap does nothing. */
function CheerButton({
  name,
  sent,
  onCheer,
}: {
  name: string;
  sent: boolean;
  onCheer: () => void;
}) {
  const [tapped, setTapped] = useState(false);
  return (
    <button
      type="button"
      aria-label={sent ? `Cheered ${name} on` : `Cheer ${name} on`}
      aria-disabled={sent || undefined}
      onClick={() => {
        if (sent) return;
        setTapped(true);
        onCheer();
      }}
      className={cn(
        "flex size-[44px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        !sent && PRESS_BUTTON
      )}
    >
      <span
        className={cn(
          "flex size-[36px] items-center justify-center rounded-full",
          !sent && "bg-muted dark:chip-edge"
        )}
      >
        <ReactionMark
          filled={sent}
          active={sent && tapped}
          confirmed={sent}
          className={cn("size-[18px]", !sent && "text-foreground")}
        />
      </span>
    </button>
  );
}
