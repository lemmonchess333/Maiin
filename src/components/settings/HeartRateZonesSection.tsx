import { useState } from "react";
import SectionHeading from "@/components/ui/SectionHeading";
import { Button } from "@/components/ui/Button";
import Collapse from "@/components/ui/Collapse";
import { haptic } from "@/lib/haptic";
import { useHeartRate } from "@/hooks/useHeartRate";
import { easyHeartRateRange, ZONE_NAMES } from "@/lib/hrZones";
import type { UserProfile } from "@/lib/auth";

/**
 * Heart-rate zones — Settings preview + max-HR capture.
 *
 * The web-visible half of the HR groundwork (live streaming is native/HealthKit
 * and lands later — see heartRateSource.ts + docs/heart-rate-healthkit.md).
 * Here the user can review their five zones and override the age-estimated max
 * with a measured one (`profile.maxHeartRate`). Writes through the guarded
 * `updateProfile` chain (allow-list + profileSanitizer fixed alongside).
 *
 * `null`/absent maxHeartRate → fall back to the Tanaka age estimate; with no
 * age either (no year of birth, and no age from before one was asked), we
 * prompt for it rather than render bogus bands.
 *
 * The section says where the zones come from. Live heart rate is the
 * sensor's section above it (`HeartRateSensorSection`) and the Watch's in
 * Apple Health, each of which says what it streams and where.
 */
export default function HeartRateZonesSection({
  updateProfile,
}: {
  updateProfile: (
    patch: Partial<UserProfile>,
    opts?: { throwOnError?: boolean; allowProtected?: boolean }
  ) => Promise<unknown>;
}) {
  const { maxHr, maxHrSource, zones } = useHeartRate();

  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSave(next: number | null) {
    setError(null);
    setSaving(true);
    try {
      await updateProfile({ maxHeartRate: next }, { throwOnError: true });
      haptic("success");
      setEditing(false);
      setValue("");
    } catch {
      setError("Couldn’t save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit() {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 100 || n > 240) {
      setError("Enter a max heart rate between 100 and 240 bpm.");
      return;
    }
    void handleSave(Math.round(n));
  }

  return (
    <div className="space-y-3">
      <SectionHeading size="compact">Heart-rate zones</SectionHeading>

      <div className="rounded-xl bg-card border border-border/40 p-3 space-y-3 surface-flat dark:border-transparent">
        {maxHr > 0 ? (
          <>
            {/* The button drops under the words, at the right, once they
                would be narrower than 8em (larger text on the phone). */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-[min(100%,8em)] flex-1">
                <p className="text-sm font-semibold text-foreground">
                  Max heart rate{" "}
                  <span className="font-mono tabular-nums">{maxHr}</span> bpm
                </p>
                <p className="text-xs text-muted-foreground">
                  {maxHrSource === "measured"
                    ? "Your measured max"
                    : "An estimate from your age. The ranges on your runs use it. With a measured max, a run can also tell you when an easy run is too hard."}
                </p>
              </div>
              <Button
                variant="secondary"
                className="ml-auto"
                onClick={() => {
                  haptic("light");
                  setEditing((v) => !v);
                  setError(null);
                  setValue(maxHrSource === "measured" ? String(maxHr) : "");
                }}
              >
                {editing
                  ? "Cancel"
                  : maxHrSource === "measured"
                    ? "Edit"
                    : "Set"}
              </Button>
            </div>

            {/* Zone bands preview. The range drops under the zone's name,
                at the right, when the two no longer fit on one line (double
                text on a 320px phone), rather than stacking "93–", "112"
                and "bpm" a piece a line. */}
            <div className="space-y-2">
              {zones.map((z) => (
                <div
                  key={z.zone}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-lg bg-muted/50 px-3 py-1.5"
                >
                  <span className="text-xs font-semibold text-foreground">
                    Z{z.zone} · {ZONE_NAMES[z.zone]}
                  </span>
                  <span className="ml-auto whitespace-nowrap text-xs font-mono tabular-nums text-muted-foreground">
                    {z.minBpm}–{z.maxBpm} bpm
                  </span>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Easy runs reach into Zone 3:{" "}
              <span className="whitespace-nowrap font-mono tabular-nums">
                {easyHeartRateRange(maxHr)}
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              Some medicines, such as beta blockers, lower your heart rate. Go
              by how the run feels, and ask your doctor or pharmacist.
            </p>
          </>
        ) : (
          <div>
            <p className="text-sm font-semibold text-foreground">
              Add your year of birth to see zones
            </p>
            <p className="text-xs text-muted-foreground">
              Add it in Profile, or enter your max heart rate directly below.
            </p>
            {!editing && (
              <Button
                variant="sport"
                className="mt-2"
                onClick={() => {
                  haptic("light");
                  setEditing(true);
                }}
              >
                Set max HR
              </Button>
            )}
          </div>
        )}

        <Collapse open={editing} className="space-y-2 pt-1">
          <label htmlFor="max-hr" className="text-xs text-muted-foreground">
            Max heart rate (bpm)
          </label>
          <input
            id="max-hr"
            type="text"
            inputMode="numeric"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "max-hr-error" : undefined}
            /* The estimate the header shows, never a number of its own:
               a fixed "188" here sat under "Max heart rate 207 bpm"
               (owner's recording, 23 November 2026). */
            placeholder={maxHrSource === "estimate" ? String(maxHr) : undefined}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="ds-input text-sm font-mono tabular-nums"
          />
          {error && (
            <p
              id="max-hr-error"
              role="alert"
              className="text-xs text-destructive-strong"
            >
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              variant="sport"
              fullWidth
              loading={saving}
              onClick={handleSubmit}
            >
              Save max HR
            </Button>
            {maxHrSource === "measured" && (
              <Button
                variant="ghost"
                loading={saving}
                onClick={() => void handleSave(null)}
              >
                Use estimate
              </Button>
            )}
          </div>
        </Collapse>
      </div>
    </div>
  );
}
