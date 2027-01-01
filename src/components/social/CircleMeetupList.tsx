/**
 * A Circle's meet-ups in its sheet (Run26 call 4): what is coming up, when
 * and where, who is in, and the one answer the viewer can give. The
 * organiser is in by planning it and can call it off, as can the Circle's
 * owner; any other member says they're in or that they can't make it.
 *
 * Calling one off asks first, in the card itself: a dialog over the sheet
 * would sit outside the sheet's focus trap. A weekly one (Run27 call 10)
 * says so beside its time, and calling it off ends the series, which the
 * question says.
 *
 * A run's pace groups show as typed, under the place.
 *
 * Presentational: the reads and the callable live in `useGoalSpaces`, and
 * CirclesSection hands the answers in. Times show in this phone's zone
 * (`meetupWhen`); names come from the Circle's own member docs.
 */
import { useState } from "react";
import {
  formatShortMonth,
  formatShortWeekday,
  formatTimeOfDay,
} from "@/utils/formatters";
import { Calendar, MapPin, Plus } from "lucide-react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { Button } from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import {
  callOffLine,
  goingLine,
  goingMembers,
  type CircleMeetup,
} from "@/features/goalSpace/circleMeetups";
import type { GoalSpaceMember } from "@/features/goalSpace/goalSpaceTypes";

export default function CircleMeetupList({
  meetups,
  members,
  viewerUid,
  ownerUid,
  canPlan,
  busyId,
  onPlan,
  onAnswer,
  onCancel,
}: {
  /** Already filtered to the ones not yet over, soonest first. */
  meetups: readonly CircleMeetup[];
  members: readonly GoalSpaceMember[];
  viewerUid: string;
  ownerUid: string;
  /** False in an ended Circle and in a Circle of one that its owner can
   *  invite to, where a plan reaches nobody. */
  canPlan: boolean;
  /** The meet-up an answer or a call-off is in flight for. */
  busyId: string | null;
  onPlan: () => void;
  onAnswer: (meetup: CircleMeetup, going: boolean) => void;
  onCancel: (meetup: CircleMeetup) => void;
}) {
  /* The meet-up whose call-off is waiting on a second tap. */
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  if (meetups.length === 0 && !canPlan) return null;
  return (
    <section className="space-y-2" aria-label="Meet-ups">
      <SectionHeading
        size="compact"
        as="h3"
        action={
          canPlan ? (
            <Button
              variant="ghost"
              className="px-0 text-sm font-medium gap-1"
              leftIcon={<Plus className="size-4" aria-hidden />}
              onClick={onPlan}
            >
              Plan a meet-up
            </Button>
          ) : undefined
        }
      >
        Coming up
      </SectionHeading>
      {meetups.length === 0 && (
        <p className="text-xs text-muted-foreground">No meet-ups planned.</p>
      )}
      {meetups.length > 0 && (
        <ul className="space-y-2">
          {meetups.map((m) => {
            const organiser = m.organiserUid === viewerUid;
            const going = m.going.includes(viewerUid);
            const canCancel = organiser || ownerUid === viewerUid;
            const busy = busyId === m.id;
            const start = new Date(m.startsAt);
            const simpleJoin = !going && !canCancel;
            const rsvp = !organiser && (
              <Button
                variant={going ? "ghost" : "secondary"}
                size="sm"
                className={simpleJoin ? "min-h-[44px] ml-auto" : "min-h-[44px]"}
                loading={busy}
                onClick={() => onAnswer(m, !going)}
              >
                {going ? "Can’t make it" : "I’m in"}
              </Button>
            );
            const Icon = m.sport === "lift" ? LiftIcon : RunIcon;
            return (
              <li
                key={m.id}
                className="space-y-2 rounded-2xl bg-card p-4 surface-flat"
                data-testid="circle-meetup"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <time
                    dateTime={start.toISOString()}
                    className="flex shrink-0 flex-col items-center self-start min-w-[44px]"
                  >
                    <span
                      className={
                        m.sport === "lift"
                          ? "text-xs font-semibold text-lifting-strong"
                          : "text-xs font-semibold text-running-strong"
                      }
                    >
                      {formatShortMonth(start)}
                    </span>
                    <span className="text-h2 font-figure font-extrabold">
                      {start.getDate()}
                    </span>
                  </time>
                  <div className="min-w-0 flex-1 basis-[9em] space-y-1">
                    <p className="text-base font-semibold text-foreground break-words">
                      {m.title}
                    </p>
                    <p className="text-xs font-medium text-foreground">
                      <Icon
                        aria-hidden
                        className="inline-block align-text-bottom size-4 mr-1"
                      />
                      {formatShortWeekday(start)} · {formatTimeOfDay(start)}
                      {m.repeat === "weekly" && (
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          · Every week
                        </span>
                      )}
                    </p>
                    <p className="flex items-start gap-1 text-xs text-muted-foreground break-words">
                      <MapPin
                        className="mt-px size-3.5 shrink-0"
                        aria-label="Where"
                      />
                      <span className="min-w-0">{m.place}</span>
                    </p>
                    {m.paceGroups && (
                      <p className="text-xs text-muted-foreground break-words">
                        Pace groups: {m.paceGroups}
                      </p>
                    )}
                    {m.note && (
                      <p className="text-xs text-muted-foreground break-words">
                        {m.note}
                      </p>
                    )}
                    <p className="text-xs text-foreground">
                      {goingLine(goingMembers(m, members), viewerUid)}
                    </p>
                  </div>
                  {simpleJoin && rsvp}
                </div>
                {simpleJoin ? null : confirmingId === m.id ? (
                  <div
                    className="space-y-2"
                    role="group"
                    aria-label="Call it off?"
                  >
                    <p className="text-xs text-foreground">{callOffLine(m)}</p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-[44px]"
                        onClick={() => setConfirmingId(null)}
                      >
                        Keep it
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="min-h-[44px]"
                        loading={busy}
                        onClick={() => {
                          setConfirmingId(null);
                          onCancel(m);
                        }}
                      >
                        Call it off
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap justify-end gap-2">
                    {(going || organiser) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-[44px]"
                        disabled={busy}
                        leftIcon={<Calendar className="size-3.5" aria-hidden />}
                        onClick={() => {
                          void import("@/features/goalSpace/meetupCalendar").then(
                            ({ downloadMeetupIcs }) => downloadMeetupIcs(m)
                          );
                        }}
                      >
                        Add to calendar
                      </Button>
                    )}
                    {rsvp}
                    {canCancel && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-[44px]"
                        disabled={busy}
                        onClick={() => setConfirmingId(m.id)}
                      >
                        Call it off
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
