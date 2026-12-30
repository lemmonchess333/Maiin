import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import type { ParsedJsonArchive } from "@/lib/jsonArchiveImport";
import { SettingsGroup, SettingsRow } from "./SettingsList";

/** Only counts are shown. No health values, filenames or consent from a file. */
export default function BackupRestoreSheet({
  archive,
  onClose,
  onRestore,
}: {
  archive: ParsedJsonArchive;
  onClose: () => void;
  onRestore: (includeMeasurements: boolean) => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const { measurements, skippedMeasurements } = archive;
  const count = archive.totalItems - (agreed ? 0 : measurements.length);
  const rows = [
    ["Workouts", archive.workouts.length],
    ["Runs", archive.runs.length],
    ["Meals", archive.meals.length],
    ["Weigh-ins", archive.bodyweight.length],
    ["Tape check-ins", measurements.length],
  ] as const;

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
          {rows.map(([label, value]) =>
            value ? (
              <SettingsRow key={label} label={label} value={value} />
            ) : null
          )}
        </SettingsGroup>
        {skippedMeasurements > 0 && (
          <p className="text-sm text-muted-foreground">
            We skipped {skippedMeasurements} more tape{" "}
            {skippedMeasurements === 1 ? "check-in" : "check-ins"}. We can
            restore up to 2,000 valid days, once per day.
          </p>
        )}
        {measurements.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">
              Tape measurements are private to your account. We’ll only add
              missing days. You can delete them in Progress. Stay online to
              restore them.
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
          disabled={count === 0}
          onClick={() => onRestore(agreed)}
        >
          {count === 0
            ? "Restore measurements"
            : count === 1
              ? "Restore 1 record"
              : `Restore ${count} records`}
        </Button>
      </div>
    </BottomSheet>
  );
}
