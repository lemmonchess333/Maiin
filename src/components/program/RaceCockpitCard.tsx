/**
 * RaceCockpitCard — the Programme Run cockpit's race-prep identity card.
 *
 * Training-plan primitive (see CLAUDE.md → "Training plan primitives").
 * Replaces the plain RaceHeader one-liner with a proper command-centre
 * header that answers, at a glance: what race, how far away, what
 * week/phase, and how far through the cycle.
 *
 * Renders ONLY when a race goal is active (the race_goal overlay of the
 * locked 2-state model). It carries no mode language — there is no
 * user-facing freeform/structured/race_prep toggle (Run9a).
 *
 * A race bound to its race Space opens on that race's place: a band of
 * its Space cover across the card's top, the race's name on it (the
 * owner's exception in DESIGN_GUIDE §14m rule 26). A goal with no race,
 * or a race with no cover, keeps the
 * plain card.
 *
 * Palette: coral (running) accents only, on a standard card surface. The
 * phase rail reflects the REAL engine phases (Base · Build · Taper ·
 * Race from getPhaseForWeek) — no invented "Peak" segment, so the active
 * highlight always corresponds to a phase the scheduler can emit.
 */

import { RaceIcon } from "@/components/icons/TroposIcons";
import { Fragment, type ReactNode } from "react";
import {
  ChevronRight,
  SlidersHorizontal,
  Timer,
  UserPlus,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import SectionLabel from "@/components/ui/SectionLabel";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { haptic } from "@/lib/haptic";
import { spaceDef } from "@/features/spaces/spaceDefs";
import { spaceEditorialImage } from "@/lib/editorialImages";
import { resolveRaceDistancePhoto } from "@/lib/planPhotos";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonthYear } from "@/utils/formatters";
import { SeasonRail } from "./PhaseRail";

interface RaceCockpitCardProps {
  /** Readable distance — "Marathon", "Half Marathon", "10K", "5K". */
  distanceLabel: string;
  /** Optional user-entered event name ("London Marathon 2026"). When
   *  present it becomes the card heading and the distance demotes into
   *  the meta sub-line; when absent, the distance stays the heading. */
  eventName?: string;
  /** Local "YYYY-MM-DD" target date. */
  targetDate: string;
  daysToRace: number;
  /** Stored 0-based week index (null when the plan has no counters). */
  currentWeek: number | null;
  totalWeeks: number | null;
  /** "Base" | "Build" | "Taper" | "Race" (null when no progress). */
  phaseLabel: string | null;
  /** The plan's phases and the weeks each holds (`RaceCockpitViewModel`). */
  phaseWeeks?: readonly { label: string; weeks: number }[];
  inTaper: boolean;
  /** This week is a runner's first back from a break, whatever the plan's
   *  phase (`returnWeekOf`). */
  returning?: boolean;
  compressed: boolean;
  /** Finish-safely plan — implies `compressed` but gets its own copy, since
   *  a below-floor plan has no long-run progression to shorten. */
  belowFloor?: boolean;
  /** A compressed block with no build, which tapers from its first week
   *  (deep dive D8; the view model's `noBuild`). */
  noBuild?: boolean;
  /** raceGoal.eventSpaceId (races plan PR4) — when it resolves to a
   *  known race space, the card offers a quiet "Race community" link.
   *  Manual goals lack the binding and render no row. */
  raceSpaceId?: string;
  /** The plan's coming weeks (`RaceWeeksAhead`, R23), under the phase
   *  rail: where the plan is, then what is ahead of it. */
  weeksAhead?: ReactNode;
  /** Opens the Adjust this week sheet. Omitted while the week cannot be
   *  adjusted (recovery, just after the race), and the row goes with it. */
  onAdjustWeek?: () => void;
  /** Opens the Race pacing & fueling sheet cleanly inside the race card. */
  onRaceStrategy?: () => void;
  /** Omit Social rows (Train together / Race community) on Train so social stays on Social. */
  hideSocialRows?: boolean;
  /** Omit "week X of Y" when the parent header already displays it. */
  hideWeekCount?: boolean;
  onEdit: () => void;
}

export default function RaceCockpitCard({
  distanceLabel,
  eventName,
  targetDate,
  daysToRace,
  currentWeek,
  totalWeeks,
  phaseWeeks = [],
  inTaper,
  returning = false,
  compressed,
  belowFloor = false,
  noBuild = false,
  raceSpaceId,
  weeksAhead,
  onAdjustWeek,
  onRaceStrategy,
  hideSocialRows = false,
  hideWeekCount = false,
  onEdit,
}: RaceCockpitCardProps) {
  const navigate = useNavigate();
  // Exact-id lookup (Q4): render the community row only when the
  // binding resolves to a real race space — a stale/unknown id (e.g.
  // a space merged away) degrades to no row, never a broken link.
  const raceSpace = raceSpaceId ? spaceDef(raceSpaceId) : undefined;
  const raceSpaceLinked = raceSpace?.kind === "race";
  const placePhoto = raceSpaceLinked
    ? spaceEditorialImage(raceSpace!.id)
    : null;
  const distanceCover = resolveRaceDistancePhoto(distanceLabel);
  const bandCover = placePhoto
    ? { src: placePhoto, focus: "center" }
    : distanceCover;
  const hasProgress = currentWeek != null && totalWeeks != null;

  // A key that does not parse shows as stored, rather than "Invalid Date".
  const target = parseLocalDate(targetDate);
  const dateLabel = Number.isNaN(target.getTime())
    ? targetDate
    : formatDayMonthYear(target);
  /* The date line's facts. When the event name takes the heading, the
     distance demotes into this line. */
  const dateFacts: ReactNode[] = [
    ...(eventName ? [distanceLabel] : []),
    dateLabel,
    ...(hasProgress && !hideWeekCount
      ? [
          <InlineNumerals key="week">{`week ${currentWeek! + 1} of ${totalWeeks!}`}</InlineNumerals>,
        ]
      : []),
  ];

  const hasRows =
    Boolean(onAdjustWeek) || Boolean(onRaceStrategy) || !hideSocialRows;

  return (
    <section
      aria-label="Race plan"
      className="overflow-hidden rounded-2xl bg-card p-4 space-y-4 surface-flat"
    >
      {/* The race's place (when bound to a Space) or its distance cover
          across the top, its name on the scrim. The band grows with larger
          text rather than cutting the name. */}
      <div className="relative isolate -mx-4 -mt-4 flex min-h-[96px] flex-col justify-end gap-0.5 px-4 pb-3 pt-6 text-stage-foreground">
        <img
          src={bandCover.src}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          className="absolute inset-0 -z-10 size-full object-cover"
          style={{ objectPosition: bandCover.focus ?? "center" }}
        />
        <span aria-hidden="true" className="race-band-scrim -z-10" />
        <SectionLabel
          as="span"
          className="inline-flex items-center gap-1.5 font-bold text-stage-foreground/85"
        >
          <RaceIcon className="size-3.5" aria-hidden="true" />
          Race plan
        </SectionLabel>
        <h3 className="text-xl font-extrabold">{eventName || distanceLabel}</h3>
      </div>
      {/* "Edit run plan" drops under the heading, at the right, once the
          heading would be narrower than 9em (a long event name, or larger
          text on the phone). It is the Run tab's one way into the run plan
          editor while a race is set. */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="space-y-1 min-w-[min(100%,9em)] flex-1">
          {/* What a race plan is opened for, at the size of an answer.
              It was one of four facts on a 14px line. */}
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            {daysToRace > 0 ? (
              <>
                <span className="text-4xl font-bold font-figure text-foreground">
                  {daysToRace}
                </span>
                <span className="text-base font-medium text-muted-foreground">
                  {daysToRace === 1 ? "day to go" : "days to go"}
                </span>
              </>
            ) : (
              <span className="text-4xl font-bold font-figure text-foreground">
                Today
              </span>
            )}
          </p>
          {/* The week sits on the date line. The rail below marks the
              phase, and the page header names the week too, so tiles for
              Week and Phase said both a third time. */}
          {/* Each fact keeps to one line, so a narrow card breaks the line
              between facts, never inside "week 1 of 10". A separator
              never starts or ends a line, as on MetaLine: each sits in a
              0.6em box held to the fact after it, and the line is drawn
              0.6em to the left in a clipped box, so the box that opens a
              line falls in the clipped strip (owner's recording, 29
              November 2026: a wrapped line began "· 315 days out"). */}
          <p className="overflow-hidden text-sm text-muted-foreground">
            <span className="-ml-[0.6em] block">
              {dateFacts.map((fact, i) => (
                <Fragment key={i}>
                  {i > 0 && " "}
                  <span className="whitespace-nowrap">
                    <span
                      aria-hidden="true"
                      data-meta-separator=""
                      className="inline-block w-[0.6em] whitespace-normal text-center"
                    >
                      {i > 0 ? "· " : ""}
                    </span>
                    {fact}
                  </span>
                </Fragment>
              ))}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={onEdit}
          className="ml-auto shrink-0 inline-flex items-center gap-0.5 min-h-[44px] px-2 -my-1 -mr-2 text-xs font-medium text-muted-foreground hover:text-foreground motion-safe:active:scale-[0.97] transition-transform rounded-md"
        >
          Edit run plan
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {hasProgress && phaseWeeks.length > 0 && (
        <SeasonRail phases={phaseWeeks} currentWeek={currentWeek!} />
      )}

      {/* What this week is, with the phase it stands in. It was the card's
          last line, alone under the actions. */}
      {(inTaper || returning) && (
        <SectionLabel className="text-running-strong">
          {returning ? "First week back" : "Taper week"}
        </SectionLabel>
      )}

      {weeksAhead}

      {/* The card's quiet rows, under the rail. A Circle and a race space
          are social, not a sport, so they are neutral rows rather than
          coral buttons.
          Adjust this week (Run13) opens the week's sheet. It lives here
          only: the race plan is what it adjusts, and the owner asked for
          one way into it.
          PROGRAM-CIRCLE-01 (slice 4a): Train together hands the race plan
          off to a Circle. Privacy fence: ONLY the space type, a readable
          title and the race date travel, never routes, GPS, paces or plan
          internals. */}
      {hasRows && (
        <div className="-mx-4">
          {onAdjustWeek && (
            <CardRow
              icon={SlidersHorizontal}
              label="Adjust this week"
              onClick={onAdjustWeek}
            />
          )}
          {onRaceStrategy && (
            <CardRow
              icon={Timer}
              label="Race pacing & fuelling"
              onClick={onRaceStrategy}
            />
          )}
          {!hideSocialRows && (
            <>
              <CardRow
                icon={UserPlus}
                label="Train together"
                onClick={() =>
                  navigate(
                    `/social?circleCreate=race&circleTitle=${encodeURIComponent(
                      `${distanceLabel} training`
                    )}&circleDate=${targetDate}`
                  )
                }
              />
              {raceSpaceLinked && (
                /* Races plan PR4: cockpit → race space cross-link. The community
                   is a place to visit, not an action to take. */
                <CardRow
                  icon={Users}
                  label="Race community"
                  onClick={() => navigate(`/space/${raceSpace!.id}`)}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* belowFloor is checked FIRST: it implies `compressed`, but the two
          say different things. A below-floor plan has no long-run
          progression to shorten — every non-race week is easy running — so
          the compressed copy below would describe training it does not
          contain. Wording matches the realign toast (`realignCopy.ts`) so the
          transient message and the persistent one agree. */}
      {belowFloor ? (
        <p className="text-xs text-muted-foreground">
          Mostly-easy plan: too few weeks for a full build at this distance, so
          every run is easy, with no quality sessions. Aim to finish strong, not
          to PR.
        </p>
      ) : (
        compressed && (
          /* RUN-EV-05: this line used to end "…the long-run progression
             shortened to keep it safe", which was wrong twice.

             The safety promise is the one the ledger asked to remove, and it
             WAS removed — from `realignCopy.ts`'s below-floor message in the
             2026-08-09 pass ("the old finish-safely / train-safely phrasing
             implied a safety promise") and from the below-floor branch above.
             This branch was missed, so the product went on promising safety in
             the one place it stayed persistent rather than transient.

             And the description was backwards. In the compressed-but-
             above-floor band the long-run progression is not shortened — it is
             the STEEPEST in the system, because the same build is packed into
             fewer weeks. Measured in racePlanSafetySweep.test.ts: a six-week
             marathon steps 12 km → 25 km in one week (+108%), a five-week half
             10 km → 20 km, against 25-33% steps with down weeks in a
             full-length plan.

             Whether that ramp should be capped is NOT settled here — RUN-EV-06
             holds the scheduler's long-run dose heuristics as an owner
             decision, and the handoff explicitly bars importing a universal
             10% rule as a default algorithm. So the dose is untouched and only
             the sentence describing it is corrected. Register matches
             realignCopy's "compressible" case ("a tighter build"). */
          <p className="text-xs text-muted-foreground">
            {noBuild
              ? "Compressed plan: no weeks for a build at this distance, so the plan tapers to race day with no tempo or intervals."
              : "Compressed plan: interval work is trimmed and the long-run build is packed into fewer weeks, with bigger jumps between long runs."}
          </p>
        )
      )}
    </section>
  );
}

/** One quiet row across the card: an icon, the words and a chevron, 52px
 *  tall, with a hairline between two. For the card's ways out to somewhere else, which
 *  must not compete with the session card's one filled button. */
function CardRow({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic("light");
        onClick();
      }}
      className="row-divider [--row-start:48px] flex w-full min-h-[52px] items-center justify-between gap-2 px-4 text-left text-base font-medium text-foreground active:bg-muted transition-colors"
    >
      <span className="flex items-center gap-3 min-w-0">
        <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="break-words">{label}</span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </button>
  );
}
