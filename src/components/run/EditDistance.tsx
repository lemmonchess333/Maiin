import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { awaitsDecimals } from "@/lib/decimalText";
import { distanceIn, type DistanceUnit } from "@/lib/distanceUnits";
import { manualDistanceMetres } from "@/lib/manualDistanceDraft";

/**
 * Correct a manually-entered distance.
 *
 * Shared by the invalid-run review and the normal summary. Both need it:
 * InvalidRunReview renders only for sub-threshold and too-fast runs, so on
 * its own it leaves a treadmill run typed as 5 km when it was 6 with no
 * correction path — the number is wrong but not wrong ENOUGH to trip a
 * threshold, and the summary otherwise offers nothing but Save.
 *
 * One copy, and one reading of what is typed (`manualDistanceMetres`, as
 * TreadmillMode's box), so the 0.05-100 km bound and the decimal comma
 * cannot drift between the surfaces.
 */
export default function EditDistance({
  distanceKm,
  onCommit,
  unit,
}: {
  distanceKm: number;
  onCommit: (meters: number) => void;
  unit: DistanceUnit;
}) {
  const [editing, setEditing] = useState(false);
  // Pre-filled with the current distance so the user adjusts rather than
  // re-enters.
  const [editValue, setEditValue] = useState<string>(() =>
    distanceIn(distanceKm * 1000, unit).toFixed(2)
  );
  const editMeters = manualDistanceMetres(editValue, unit);
  // Round input bounds inward to the hundredth so every offered value is valid.
  const minimum = Math.ceil(distanceIn(50, unit) * 100) / 100;
  const maximum = Math.floor(distanceIn(100000, unit) * 100) / 100;

  if (!editing) {
    return (
      <Button
        variant="secondary"
        fullWidth
        onClick={() => {
          setEditValue(distanceIn(distanceKm * 1000, unit).toFixed(2));
          setEditing(true);
        }}
      >
        Edit distance
      </Button>
    );
  }
  return (
    <div className="p-3 rounded-xl border border-border bg-muted/40 space-y-2">
      <label htmlFor="edit-distance" className="text-xs text-muted-foreground">
        Distance ({unit})
      </label>
      <input
        id="edit-distance"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={editValue}
        onChange={(e) => setEditValue(e.target.value)}
        className="ds-input text-sm text-center font-mono tabular-nums"
      />
      {editMeters === null &&
        editValue !== "" &&
        !awaitsDecimals(editValue) && (
          <p className="text-xs text-running-strong" role="alert">
            Distance must be between {minimum} {unit} and {maximum} {unit}.
          </p>
        )}
      <div className="flex gap-2">
        <Button
          variant="secondary"
          onClick={() => setEditing(false)}
          className="flex-1"
        >
          Cancel
        </Button>
        <Button
          variant="sport"
          onClick={() => {
            if (editMeters === null) return;
            onCommit(editMeters);
            setEditing(false);
          }}
          disabled={editMeters === null}
          className="flex-1"
        >
          Update
        </Button>
      </div>
    </div>
  );
}
