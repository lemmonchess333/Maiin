import { useRef, useState } from "react";
import SectionLabel from "@/components/ui/SectionLabel";
import SectionHeading from "@/components/ui/SectionHeading";
import {
  SettingsGroup,
  SettingsItem,
} from "@/components/settings/SettingsList";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { paceBandLabel, paceLabel } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import {
  benchmarkFromRaceTime,
  easyRunAdvice,
  isOldRace,
  manualRunFitness,
  paceTableFromFitness,
  type RaceDistanceKey,
  type RaceTimeError,
} from "@/lib/runPaces";
import {
  oldRacePacesLine,
  RACE_AGE_OPTIONS,
  raceIsOld,
  type RaceAge,
} from "@/lib/raceAge";
import { usePaceInsight } from "@/hooks/usePaceInsight";
import PaceInsightCard from "@/components/run/PaceInsightCard";
import { formatDayMonth } from "@/utils/formatters";
import type { UserProfile } from "@/lib/auth";

/**
 * Adaptive Paces — "Your running fitness" settings card.
 *
 * Lets the user set a benchmark (a recent race / time-trial) from which all
 * training paces are derived, and shows the resulting personalised paces. The
 * benchmark is the locked-decision "ask" capture path (§10); the silent-derive
 * path lives in useRunFitnessAutoDerive, and since Pgm8 R1 derives only from
 * a race, a time trial or a tempo, which the pending note says.
 *
 * Writes `profile.runFitness` through `updateProfile` (guarded write chain +
 * allow-list fixed in Phase 0). Distances in metres, paces in sec/km — the
 * canonical contracts.
 */

const RACE_OPTIONS: { value: RaceDistanceKey; label: string }[] = [
  { value: "5k", label: "5K" },
  { value: "10k", label: "10K" },
  { value: "half", label: "Half" },
  { value: "marathon", label: "Marathon" },
];

const RACE_TIME_ERRORS: Record<RaceTimeError, string> = {
  format: "Enter a time like 22:30 (or 1:45:00 for longer races).",
  implausible: "That time doesn’t look right. Check it and try again.",
};

export default function RunFitnessSection({
  profile,
  updateProfile,
}: {
  profile: UserProfile;
  updateProfile: (
    patch: Partial<UserProfile>,
    opts?: { throwOnError?: boolean; allowProtected?: boolean }
  ) => Promise<unknown>;
}) {
  const fitness = profile.runFitness ?? null;
  const paceTable = paceTableFromFitness(fitness);
  // Pace Insights: the adaptive recalibration suggestion.
  const { insight, accept, dismiss } = usePaceInsight();

  const [editing, setEditing] = useState(false);
  const [distance, setDistance] = useState<RaceDistanceKey>("5k");
  const [timeStr, setTimeStr] = useState("");
  /** C2: how long ago it was; no answer is assumed. */
  const [age, setAge] = useState<RaceAge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const [pendingAction, setPendingAction] = useState<
    "confirm" | "remove" | null
  >(null);
  const pendingRef = useRef(false);

  /** RUN-EV-08 explicit acceptance: keep the derived benchmark, flip it to
   *  confirmed so prescriptions may use it. Full-object write — the
   *  optimistic local patch replaces the field wholesale, so a partial
   *  nested write would blank the benchmark until the next hydration. */
  async function handleConfirmDerived() {
    if (!fitness || pendingRef.current) return;
    pendingRef.current = true;
    setError(null);
    setPendingAction("confirm");
    try {
      await updateProfile(
        { runFitness: { ...fitness, pendingConfirmation: false } },
        { throwOnError: true }
      );
      haptic("success");
    } catch {
      setError("Couldn’t save. Check your connection and try again.");
    } finally {
      pendingRef.current = false;
      setPendingAction(null);
    }
  }

  /** RUN-EV-08 reversal: clear the auto-derived benchmark entirely —
   *  everything falls back to template paces, as if it never fired. */
  async function handleRemoveDerived() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    haptic("light");
    setError(null);
    setPendingAction("remove");
    try {
      await updateProfile({ runFitness: null }, { throwOnError: true });
    } catch {
      setError("Couldn’t remove. Check your connection and try again.");
    } finally {
      pendingRef.current = false;
      setPendingAction(null);
    }
  }

  async function handleSave() {
    if (savingRef.current) return;
    const entry = benchmarkFromRaceTime(distance, timeStr);
    if ("error" in entry) {
      setError(RACE_TIME_ERRORS[entry.error]);
      return;
    }
    if (age === null) {
      setError("Say when it was, so an old time doesn’t set today’s paces.");
      return;
    }
    savingRef.current = true;
    setError(null);
    setSaving(true);
    try {
      await updateProfile(
        { runFitness: manualRunFitness(entry, new Date(), raceIsOld(age)) },
        { throwOnError: true }
      );
      haptic("success");
      setEditing(false);
      setTimeStr("");
      setAge(null);
    } catch {
      setError("Couldn’t save. Check your connection and try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <SectionHeading>Your running fitness</SectionHeading>

      {insight && (
        <PaceInsightCard
          insight={insight}
          onAccept={accept}
          onDismiss={dismiss}
        />
      )}

      <SettingsGroup>
        <SettingsItem className="space-y-3">
          {paceTable ? (
            <>
              {/* "Update" drops under the heading, at the right, once the
                heading would be narrower than 8em (double text): beside it
                the button ran off the screen. */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-[min(100%,8em)] flex-1">
                  <p className="text-base font-medium text-foreground">
                    Personalised paces
                  </p>
                  <p className="text-xs text-muted-foreground">
                    From your{" "}
                    {fitness?.source === "derived"
                      ? fitness?.sourceRunAt
                        ? `run on ${formatDayMonth(new Date(fitness.sourceRunAt))}`
                        : "recent runs"
                      : isOldRace(fitness)
                        ? "past race"
                        : "recent race"}{" "}
                    · VDOT <span>{paceTable.vdot}</span>
                  </p>
                </div>
                <Button
                  variant="secondary"
                  className="ml-auto"
                  onClick={() => {
                    haptic("light");
                    setEditing((v) => !v);
                    setError(null);
                  }}
                >
                  {editing ? "Cancel" : "Update"}
                </Button>
              </div>

              {/* RUN-EV-08 two-tier consent: an auto-derived benchmark lands
                pending — it already informs predictions and this grid, but
                session pace targets stay on template paces until the user
                explicitly accepts it here (or removes it). */}
              {fitness?.pendingConfirmation && (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    {isOldRace(fitness)
                      ? "From over three months ago, so it sets your goals and predictions, and your session paces wait for a newer race, time trial or tempo. Use it now if you’re as fit as you were then."
                      : "Set from a race, time trial or tempo you ran. Accept it to set your session paces, or remove it to keep standard paces."}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      loading={pendingAction === "confirm"}
                      disabled={pendingAction !== null}
                      onClick={() => void handleConfirmDerived()}
                    >
                      Use for pace targets
                    </Button>
                    <Button
                      variant="ghost"
                      loading={pendingAction === "remove"}
                      disabled={pendingAction !== null}
                      onClick={() => void handleRemoveDerived()}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              )}

              {/* Paces grid. One pace per row under 10em of card (double
                text): two abreast, a tile was narrower than "5:34 /km",
                and a pace is never cut. A range still wraps after its
                dash where one row is too narrow for it. Wide-first. */}
              <div className="grid grid-cols-2 @max-[10em]:grid-cols-1 gap-x-4 gap-y-3">
                {/* F2: an easy band that could only be walked is not given. */}
                {easyRunAdvice(paceTable) === "by_feel" ? (
                  <PaceRow label="Easy" words="By feel" />
                ) : (
                  <PaceRow label="Easy" band={paceTable.easy} />
                )}
                {/* Named for the sessions run at them (Run21 (2)): the
                  physiology names, threshold and VO2 max, are the "Coaches
                  also call this" line in each run's "Why this run". */}
                <PaceRow label="Tempo" band={paceTable.threshold} />
                <PaceRow label="Intervals" band={paceTable.interval} />
                <PaceRow label="10K race" value={paceTable.race["10k"]} />
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-[min(100%,8em)] flex-1">
                <p className="text-base font-medium text-foreground">
                  Set your fitness
                </p>
                <p className="text-xs text-muted-foreground">
                  Add a recent race to set your paces.
                </p>
              </div>
              {!editing && (
                <Button
                  variant="sport"
                  className="ml-auto"
                  onClick={() => {
                    haptic("light");
                    setEditing(true);
                  }}
                >
                  Add
                </Button>
              )}
            </div>
          )}

          {error && !editing && (
            <p role="alert" className="text-xs text-destructive-strong">
              {error}
            </p>
          )}

          {editing && (
            <div className="space-y-3 pt-1">
              <div>
                <SectionLabel as="span">Recent race distance</SectionLabel>
                <SegmentedControl
                  ariaLabel="Benchmark race distance"
                  value={distance}
                  onChange={(v) => setDistance(v as RaceDistanceKey)}
                  layout="fill-wrap"
                  options={RACE_OPTIONS.map((o) => ({
                    value: o.value,
                    label: o.label,
                  }))}
                />
              </div>
              <div>
                <label
                  htmlFor="benchmark-time"
                  className="text-xs text-muted-foreground"
                >
                  Finish time
                </label>
                <input
                  id="benchmark-time"
                  type="text"
                  inputMode="decimal"
                  placeholder={distance === "5k" ? "22:30" : "1:45:00"}
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                  className="ds-input mt-1"
                />
              </div>
              <div>
                <SectionLabel as="span">When was it?</SectionLabel>
                <SegmentedControl<RaceAge>
                  ariaLabel="When was it?"
                  value={age}
                  onChange={(next) => {
                    setAge(next);
                    setError(null);
                  }}
                  layout="fill-wrap"
                  options={[...RACE_AGE_OPTIONS]}
                />
                {age !== null && raceIsOld(age) && (
                  <p
                    role="status"
                    className="mt-2 text-xs text-muted-foreground"
                  >
                    {oldRacePacesLine(null)}
                  </p>
                )}
              </div>
              {error && (
                <p role="alert" className="text-xs text-destructive-strong">
                  {error}
                </p>
              )}
              <Button
                variant="sport"
                fullWidth
                loading={saving}
                onClick={handleSave}
              >
                Save fitness
              </Button>
            </div>
          )}
        </SettingsItem>
      </SettingsGroup>
    </div>
  );
}

function PaceRow({
  label,
  band,
  value,
  words,
}: {
  label: string;
  band?: [number, number];
  value?: number;
  /** In the place of a pace. */
  words?: string;
}) {
  const unit = useDistanceUnit();
  return (
    <div>
      <SectionLabel>{label}</SectionLabel>
      <p className="text-base font-semibold text-foreground">
        {words
          ? words
          : band
            ? paceBandLabel(band, unit)
            : value
              ? /* `paceLabel` already appends the unit (runLabels.ts:66), so
                 the extra `paceUnitLabel` here printed it twice — the 10K
                 tile read "5:34/km/km". */
                paceLabel(value, unit)
              : "—"}
      </p>
    </div>
  );
}
