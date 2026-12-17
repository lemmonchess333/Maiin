import { useRef, useState } from "react";
import { Toggle } from "@/components/ui/Toggle";
import Select from "@/components/ui/Select";
import { haptic } from "@/lib/haptic";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";

/**
 * The rest timer, on Lift plan: whether it starts by itself after a set,
 * and how long it runs.
 *
 * Both were two of the three controls on Settings → Workouts, a page of
 * its own with nothing else on it (the third, voice cues for runs, is on
 * Run plan). Trim1 call 7 (the owner, 11 November 2026: "streamline all")
 * put each beside the plan it belongs to. They save as they are switched,
 * as the two engine toggles above them do.
 */
export default function RestTimerPrefs({
  profile,
  updateProfile,
}: {
  profile: UserProfile;
  updateProfile: (data: Partial<UserProfile>) => Promise<UpdateProfileResult>;
}) {
  const [autoRestTimer, setAutoRestTimer] = useState(
    profile.autoRestTimer ?? true
  );
  // 0, or no answer yet: the plan suggests each lift's rest (`restTime.ts`).
  const [defaultRestSeconds, setDefaultRestSeconds] = useState(
    profile.defaultRestSeconds ?? 0
  );
  const latestAutoRef = useRef(0);
  const latestSecondsRef = useRef(0);

  return (
    <SettingsGroup title="Rest timer" footer="These save as you switch them.">
      <SettingsRow
        label="Auto-start rest timer"
        description="Timer starts after completing a set"
        trailing={
          <Toggle
            checked={autoRestTimer}
            label="Toggle auto-start rest timer"
            onChange={async () => {
              haptic("light");
              const mine = ++latestAutoRef.current;
              const prev = autoRestTimer;
              const next = !autoRestTimer;
              setAutoRestTimer(next);
              trackSettingsEvent("settings_toggle_changed", {
                toggle: "auto_rest_timer",
                value: next,
              });
              const result = await updateProfile({ autoRestTimer: next });
              if (!result.ok && latestAutoRef.current === mine) {
                setAutoRestTimer(prev);
              }
            }}
          />
        }
      />
      <SettingsRow
        label={<label htmlFor="rest-between-sets">Rest between sets</label>}
        trailing={
          <Select
            id="rest-between-sets"
            value={defaultRestSeconds}
            onChange={async (e) => {
              haptic("light");
              const mine = ++latestSecondsRef.current;
              const prev = defaultRestSeconds;
              const val = Number(e.target.value);
              setDefaultRestSeconds(val);
              const result = await updateProfile({ defaultRestSeconds: val });
              if (!result.ok && latestSecondsRef.current === mine) {
                setDefaultRestSeconds(prev);
              }
            }}
            className="w-auto min-w-0 max-w-full"
          >
            <option value={0}>Plan’s suggestion</option>
            <option value={60}>1:00</option>
            <option value={90}>1:30</option>
            <option value={120}>2:00</option>
            <option value={150}>2:30</option>
            <option value={180}>3:00</option>
            <option value={240}>4:00</option>
            <option value={300}>5:00</option>
          </Select>
        }
      />
    </SettingsGroup>
  );
}
