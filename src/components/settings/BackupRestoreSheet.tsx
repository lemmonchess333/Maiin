import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import type { ParsedBackup } from "@/lib/jsonArchiveImport";
import { SettingsGroup, SettingsRow } from "./SettingsList";

/** What each of `BACKUP_KINDS` is called here, most asked after first. */
const NAMES: Record<string, string> = {
  workouts: "Workouts",
  runs: "Runs",
  crossTraining: "Cross-training",
  meals: "Meals",
  bodyweightLogs: "Weigh-ins",
  waterLog: "Days of water",
  dailyNutrition: "Days of food targets",
  savedRoutines: "Routines",
  customExercises: "Custom exercises",
  customIntervals: "Saved intervals",
  savedRoutes: "Routes",
  foodFavourites: "Saved foods",
  shoes: "Shoes",
  checkins: "Weekly check-ins",
};

/** What a backup holds, before any of it is put back. Only counts: no health
 *  figure, file name or agreement from the file is shown or believed. */
export default function BackupRestoreSheet({
  backup: { kinds, measurements },
  onClose,
  onRestore,
}: {
  backup: ParsedBackup;
  onClose: () => void;
  onRestore: (includeMeasurements: boolean) => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const held = new Map(
    kinds.map(({ kind, records }) => [kind.collection, records.size])
  );
  const rows = [
    ...Object.entries(NAMES).map(
      ([collection, name]) => [name, held.get(collection) ?? 0] as const
    ),
    ["Days of measurements", measurements.length] as const,
  ].filter(([, count]) => count > 0);
  const onlyMeasurements = rows.length === 1 && measurements.length > 0;

  return (
    <BottomSheet
      open
      title="Restore backup"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <div className="min-h-0 space-y-4 overflow-y-auto px-[16px] pb-6">
        <SettingsGroup title="In this backup">
          {rows.map(([name, count]) => (
            <SettingsRow
              key={name}
              label={name}
              value={count.toLocaleString()}
            />
          ))}
        </SettingsGroup>
        <p className="text-sm text-muted-foreground">
          We’ll only add what isn’t in your account already.
        </p>
        {measurements.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">
              Tape measurements are private to your account. You can delete them
              in Progress. Stay online to restore them.
            </p>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                className="size-5 shrink-0"
                checked={agreed}
                onChange={(event) => setAgreed(event.target.checked)}
              />
              I agree to save these measurements.
            </label>
          </div>
        )}
        <Button
          fullWidth
          variant="neutral"
          disabled={onlyMeasurements && !agreed}
          onClick={() => onRestore(agreed)}
        >
          Restore
        </Button>
      </div>
    </BottomSheet>
  );
}
