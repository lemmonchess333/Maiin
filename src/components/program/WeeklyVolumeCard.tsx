import { useMemo, useState } from "react";
import { dataColour } from "@/lib/theme";
import {
  weeklyVolumeByJudgementMuscle,
  classifyVolume,
  JUDGEMENT_MUSCLE_ORDER,
  JUDGEMENT_MUSCLE_LABEL,
  type VolumeStatus,
} from "@/features/program/volumeModel";
import {
  targetKit,
  weeklyVolumeTargets,
  type TargetKit,
} from "@/features/program/volumeTargets";
import type {
  Experience,
  PrimaryGoal,
  WorkoutDay,
} from "@/features/program/programTypes";
import {
  SettingsGroup,
  SettingsItem,
  SettingsRow,
} from "@/components/settings/SettingsList";

/**
 * Weekly sets-per-muscle summary (D-LIFT-1, read-only). Surfaces the hard-set
 * tally per JUDGEMENT group for the viewed week, each against what the days
 * and session length can fit (`weeklyVolumeTargets`, Lift4 (5)) under its
 * goal's ceiling — the same groups and bands the generator acts on, so what
 * this card flags is what the engine actually manages. (The old canonical view judged a lateral raise
 * and a rear-delt flye against one "Shoulders" band — the incoherence the
 * judgement layer exists to end; see volumeModel's taxonomy-split notes.)
 * Hides when there's no attributable resistance volume.
 */
/* Cohesive Lifting-domain register (matching MuscleWeekCard on Progress):
   on-target and high volume render in lifting purple; below-target stays
   calm neutral chrome instead of stacking a 3-colour amber/green/purple
   traffic light across 14 rows on a lifting screen. */
const STATUS_COLOR: Record<VolumeStatus, string> = {
  low: "hsl(var(--muted-foreground))",
  optimal: dataColour("lifting"),
  high: dataColour("lifting"),
};
/* Said to a screen reader on every row, and drawn on the two that differ:
   "on target" stood in purple on up to fourteen rows, so the one that was
   short had to be found among them. A short row says how many it wants. */
const STATUS_LABEL: Record<VolumeStatus, string> = {
  low: "below target",
  optimal: "on target",
  high: "high",
};

export default function WeeklyVolumeCard({
  workouts,
  primaryGoal,
  experience,
  sessionMinutes,
  kit,
}: {
  workouts: WorkoutDay[];
  primaryGoal?: PrimaryGoal;
  /** The lifter's level: a beginner's bands are the lower tier. */
  experience?: Experience;
  /** The session length the plan is built for. */
  sessionMinutes?: number;
  /** The person's kit, injuries and bodyweight, as their profile holds
   *  them: what fits is read from the plan these would build. */
  kit?: Partial<TargetKit> | null;
}) {
  /* Collapsed by default (owner declutter call, 2026-07-11): the full
     per-muscle table is standing scroll mass on the lift tab. The summary
     line carries the actionable read (how many muscles are below target);
     the table expands in place for the detailed look. */
  const [expanded, setExpanded] = useState(false);
  const days = workouts.length;
  const targets = useMemo(
    () =>
      weeklyVolumeTargets({
        goal: primaryGoal,
        experience,
        days,
        sessionMinutes,
        ...targetKit(kit),
      }),
    [primaryGoal, experience, days, sessionMinutes, kit]
  );
  const volume = weeklyVolumeByJudgementMuscle(workouts);
  if (volume.length === 0) return null;

  /* Zero-volume groups are the ones that MOST need saying, and they were the
     only ones the card could not say. `weeklyVolumeByJudgementMuscle` returns
     only groups with sets > 0, so a plan containing no direct side-delt or
     calf work rendered twelve rows instead of fourteen and the absence read
     as nothing at all — no row, no warning, no number. That is exactly
     backwards: 4 sets shows as "below target" while 0 sets is invisible.
     (Found 2026-08-04 on the operator's own live plan, which carries zero of
     both because its slots predate the generator gaining them — an existing
     plan takes planBuilder's preserve branch and never receives generator
     improvements.)

     Only groups with a real floor are surfaced at zero: front delts carry
     low = 0 because pressing covers them, so a "0 · on target" row there
     would be noise rather than a finding. */
  const tallied = new Map(volume.map((v) => [v.muscle, v.sets]));
  const rows = JUDGEMENT_MUSCLE_ORDER.map((muscle) => {
    const sets = tallied.get(muscle) ?? 0;
    const landmark = targets.get(muscle)!;
    return { muscle, sets, landmark, status: classifyVolume(sets, landmark) };
  }).filter(({ sets, landmark }) => sets > 0 || landmark.low > 0);
  // A group whose band has no floor (front delts: pressing covers it) can
  // never be "below target", so the count stays meaningful per group.
  const lowCount = rows.filter(({ status }) => status === "low").length;
  const summary =
    lowCount === 0
      ? "All muscles on target"
      : `${lowCount} ${lowCount === 1 ? "muscle" : "muscles"} below target`;

  return (
    /* A row of Lift plan's own list, as Nutrition's burn calculator is: its
       own card had a larger corner and a bolder name than every row round
       it. */
    <SettingsGroup>
      <SettingsRow
        label="Weekly volume"
        description={
          /* -strong step, not the identity: 13px text (DS2). */
          <span className={lowCount > 0 ? "text-warning-strong" : undefined}>
            {summary}
          </span>
        }
        expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      />
      {expanded && (
        <SettingsItem>
          <ul className="space-y-3">
            {rows.map(({ muscle, sets, landmark, status }) => {
              // Bar fills relative to the top of the band (high), capped at 100%.
              const pct = Math.min(100, (sets / landmark.high) * 100);
              return (
                <li key={muscle} className="flex items-center gap-3">
                  <span className="text-sm text-foreground w-24 shrink-0">
                    {JUDGEMENT_MUSCLE_LABEL[muscle]}
                  </span>
                  <div className="flex-1 h-1.5 rounded-full track-cut overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        background: STATUS_COLOR[status],
                      }}
                    />
                  </div>
                  <span className="min-w-16 text-right text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {sets}
                    </span>
                    {status === "low"
                      ? ` of ${landmark.low}`
                      : status === "high"
                        ? " high"
                        : " sets"}
                    <span className="sr-only">, {STATUS_LABEL[status]}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="pt-3 text-xs text-muted-foreground">
            Sets a week, against targets for your days and time.
          </p>
        </SettingsItem>
      )}
    </SettingsGroup>
  );
}
