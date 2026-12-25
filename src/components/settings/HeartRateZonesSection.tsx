import { useState } from "react";
import {
  SettingsGroup,
  SettingsItem,
  SettingsRow,
} from "@/components/settings/SettingsList";
import { Button } from "@/components/ui/Button";
import Collapse from "@/components/ui/Collapse";
import { haptic } from "@/lib/haptic";
import { useHeartRate } from "@/hooks/useHeartRate";
import { easyHeartRateRange, ZONE_NAMES, type ZoneNumber } from "@/lib/hrZones";
import { THEME } from "@/lib/theme";
import type { UserProfile } from "@/lib/auth";

/** The run screen's zone colours (`RunBottomSheet`), so a zone met here is
 *  the one its dot names mid-run. Teal and green follow the theme; the run
 *  screen, always dark, has its own. */
const ZONE_SHADE: Record<ZoneNumber, string> = {
  1: "hsl(var(--teal))",
  2: "hsl(var(--success))",
  3: THEME.amberLight,
  4: THEME.hrZoneHard,
  5: THEME.hrZoneMax,
};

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

  /* Under the row it edits, in both states. */
  const form = (
    <li>
      <Collapse open={editing}>
        <div className="space-y-2 px-[16px] pt-3 pb-4">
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
            className="ds-input"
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
        </div>
      </Collapse>
    </li>
  );

  return (
    <SettingsGroup
      title="Heart-rate zones"
      footer={
        maxHr > 0
          ? "Some medicines, such as beta blockers, lower your heart rate. Go by how the run feels, and ask your doctor or pharmacist."
          : undefined
      }
    >
      {maxHr > 0 ? (
        <>
          <SettingsRow
            label="Max heart rate"
            description={
              maxHrSource === "measured"
                ? "Your measured max"
                : "An estimate from your age"
            }
            trailing={
              <span className="flex flex-wrap items-center justify-end gap-3">
                <span className="text-base text-muted-foreground">
                  <span>{maxHr}</span> bpm
                </span>
                <Button
                  variant="secondary"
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
              </span>
            }
          />
          {form}
          <SettingsItem className="space-y-3">
            {/* The width of the card: beside the figure and its button this
                ran to five short lines. */}
            {maxHrSource !== "measured" && (
              <p className="text-xs text-muted-foreground">
                The ranges on your runs use it. With a measured max, a run can
                also tell you when an easy run is too hard.
              </p>
            )}
            {/* One bar, each zone as long as its range, warmer as it gets
                  harder: five grey boxes of small print said the same five
                  ranges and drew none of them. The rows under it say it in
                  words. */}
            <div
              aria-hidden="true"
              data-zone-bar=""
              className="flex h-3 gap-[2px] overflow-hidden rounded-full"
            >
              {zones.map((z) => (
                <span
                  key={z.zone}
                  style={{
                    flexGrow: z.maxBpm - z.minBpm,
                    background: ZONE_SHADE[z.zone],
                  }}
                />
              ))}
            </div>
            <ul className="space-y-2">
              {zones.map((z, i) => (
                /* The range drops under the zone's name, at the right, when
                   the two no longer fit on one line (double text on a 320px
                   phone), rather than stacking "93–", "112" and "bpm". */
                <li
                  key={z.zone}
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm"
                >
                  <span
                    aria-hidden="true"
                    className="size-[10px] shrink-0 rounded-full"
                    style={{ background: ZONE_SHADE[z.zone] }}
                  />
                  <span className="text-foreground">
                    Zone {z.zone}, {ZONE_NAMES[z.zone].toLowerCase()}
                  </span>
                  <span className="ml-auto whitespace-nowrap font-figure tabular-nums text-muted-foreground">
                    {/* A beat belongs to one zone: the next one starts at
                        its floor, so this one stops a beat short of it. */}
                    {z.minBpm}–{i < zones.length - 1 ? z.maxBpm - 1 : z.maxBpm}{" "}
                    <span className="font-sans">bpm</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Easy runs reach into Zone 3:{" "}
              <span className="whitespace-nowrap font-mono">
                {easyHeartRateRange(maxHr)}
              </span>
            </p>
          </SettingsItem>
        </>
      ) : (
        <>
          <SettingsRow
            divider={false}
            label="Add your year of birth to see zones"
            description="Add it in Profile, or enter your max heart rate directly below."
          >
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
          </SettingsRow>
          {form}
        </>
      )}
    </SettingsGroup>
  );
}
