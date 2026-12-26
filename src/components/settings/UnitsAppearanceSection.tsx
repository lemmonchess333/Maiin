import type { ReactNode } from "react";
import { Palette, Ruler, EyeOff } from "lucide-react";
import {
  BodyWeightIcon,
  LiftIcon,
  RunIcon,
  ThemeIcon,
} from "@/components/icons/TroposIcons";
import AccordionSection from "@/components/AccordionSection";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toggle } from "@/components/ui/Toggle";
import HapticsGroup from "@/components/settings/HapticsGroup";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import { haptic } from "@/lib/haptic";
import { keepTogether } from "@/utils/formatters";
import type { UserProfile } from "@/lib/auth";
import type { ThemePreference } from "@/lib/themePreference";
import { resolveLiftUnit } from "@/lib/liftLoad";
import { useWorkouts } from "@/hooks/useWorkouts";
import { useSavedRuns } from "@/hooks/useSavedRuns";
import { formatBodyWeight } from "@/lib/weightUnits";
import { formatHeight } from "@/lib/bodyMetrics";
import { formatKitLoad } from "@/features/program/loadSteps";
import { distanceLabel, paceLabel } from "@/lib/runLabels";

interface UnitsAppearanceSectionProps {
  profile: UserProfile;
  toggleUnit: (
    key:
      | "preferredWeightUnit"
      | "liftingWeightUnit"
      | "preferredHeightUnit"
      | "preferredDistanceUnit",
    current: string,
    next?: string
  ) => void;
  theme: ThemePreference;
  selectTheme: (next: ThemePreference) => void;
  toggleHideWeightNumber: () => void;
  inline?: boolean;
}

/* Two-way switches show both options; body weight and theme offer three
   options and take a slightly wider track so each touch target stays
   comfortable. */
const CONTROL = "w-[124px] shrink-0";
const WEIGHT_CONTROL = "w-[156px] shrink-0";
const THEME_CONTROL = "w-[196px] shrink-0";

/* One of the person's own figures, in the unit picked beside it: what the
   switch changes is the line under its name. */
function Example({ children }: { children: ReactNode }) {
  return (
    <span className="text-sm font-medium text-foreground">{children}</span>
  );
}

export default function UnitsAppearanceSection({
  profile,
  toggleUnit,
  theme,
  selectTheme,
  toggleHideWeightNumber,
  inline = false,
}: UnitsAppearanceSectionProps) {
  const liftUnit = resolveLiftUnit(profile.liftingWeightUnit);
  const { workouts } = useWorkouts();
  const { runs } = useSavedRuns({ latest: 1 });
  const distanceUnit = profile.preferredDistanceUnit;
  /* The heaviest working set of the last workout, and the last run. Before
     there is either, a 60 kg bar and an easy 5 km. */
  const lift = workouts[0]?.exercises
    ?.flatMap((entry) =>
      (entry.sets ?? [])
        .filter((set) => set.type !== "warmup" && set.weightKg > 0)
        .map((set) => ({
          name: entry.exerciseName,
          id: entry.exerciseId,
          kg: set.weightKg,
        }))
    )
    .reduce<{
      name: string;
      id: string | undefined;
      kg: number;
    } | null>((top, set) => (!top || set.kg > top.kg ? set : top), null);
  const run = runs[0];
  const metres = run?.distance || 5000;
  const pace = run?.duration ? run.duration / (metres / 1000) : 360;
  return (
    <AccordionSection
      inline={inline}
      icon={<Palette className="size-5 text-primary" />}
      title="Units & appearance"
      subtitle="Weight, distance, height, theme"
    >
      <div className="space-y-6">
        <SettingsGroup title="Units">
          <SettingsRow
            icon={BodyWeightIcon}
            label="Body weight"
            description={
              profile.hideWeightNumber ? (
                "Weigh-ins and goal weight"
              ) : (
                <Example>
                  {formatBodyWeight(
                    profile.weightKg,
                    profile.preferredWeightUnit
                  )}
                </Example>
              )
            }
            trailing={
              <SegmentedControl
                className={WEIGHT_CONTROL}
                ariaLabel="Body weight unit"
                options={[
                  { value: "kg", label: "kg" },
                  { value: "lbs", label: "lb" },
                  { value: "st", label: "st" },
                ]}
                value={profile.preferredWeightUnit}
                onChange={(next) => {
                  if (next === profile.preferredWeightUnit) return;
                  haptic("light");
                  trackSettingsEvent("settings_toggle_changed", {
                    toggle: "weight_unit",
                    value: next,
                  });
                  toggleUnit(
                    "preferredWeightUnit",
                    profile.preferredWeightUnit,
                    next
                  );
                }}
              />
            }
          />
          {/* Lift18: its own switch, not body weight's. Someone who weighs
              in in stone lifts in kg. Loads stay stored in kg; this is
              how they read, and the plates the plan rounds to. */}
          <SettingsRow
            icon={LiftIcon}
            label="Lifting loads"
            description={
              <Example>
                {lift
                  ? `${lift.name} ${keepTogether(formatKitLoad(lift.kg, liftUnit, lift.id))}`
                  : formatKitLoad(60, liftUnit, undefined)}
              </Example>
            }
            trailing={
              <SegmentedControl
                className={CONTROL}
                ariaLabel="Lifting load unit"
                options={[
                  { value: "kg", label: "kg" },
                  { value: "lbs", label: "lb" },
                ]}
                value={liftUnit}
                onChange={(next) => {
                  if (next === liftUnit) return;
                  haptic("light");
                  trackSettingsEvent("settings_toggle_changed", {
                    toggle: "lifting_unit",
                    value: next,
                  });
                  toggleUnit("liftingWeightUnit", liftUnit);
                }}
              />
            }
          />
          <SettingsRow
            icon={RunIcon}
            label="Distance & pace"
            description={
              <Example>
                {keepTogether(distanceLabel(metres, distanceUnit))} at{" "}
                {keepTogether(paceLabel(pace, distanceUnit))}
              </Example>
            }
            trailing={
              <SegmentedControl
                className={CONTROL}
                ariaLabel="Distance unit"
                options={[
                  { value: "km", label: "km" },
                  { value: "mi", label: "mi" },
                ]}
                value={profile.preferredDistanceUnit}
                onChange={(next) => {
                  if (next === profile.preferredDistanceUnit) return;
                  haptic("light");
                  trackSettingsEvent("settings_toggle_changed", {
                    toggle: "run_distance_unit",
                    value: next,
                  });
                  toggleUnit(
                    "preferredDistanceUnit",
                    profile.preferredDistanceUnit
                  );
                }}
              />
            }
          />
          <SettingsRow
            icon={Ruler}
            label="Height"
            description={
              <Example>
                {formatHeight(profile.heightCm, profile.preferredHeightUnit)}
              </Example>
            }
            trailing={
              <SegmentedControl
                className={CONTROL}
                ariaLabel="Height unit"
                options={[
                  { value: "cm", label: "cm" },
                  { value: "ft", label: "ft" },
                ]}
                value={profile.preferredHeightUnit}
                onChange={(next) => {
                  if (next === profile.preferredHeightUnit) return;
                  haptic("light");
                  trackSettingsEvent("settings_toggle_changed", {
                    toggle: "height_unit",
                    value: next,
                  });
                  toggleUnit(
                    "preferredHeightUnit",
                    profile.preferredHeightUnit
                  );
                }}
              />
            }
          />
        </SettingsGroup>

        <SettingsGroup title="Appearance">
          <SettingsRow
            icon={ThemeIcon}
            label="Theme"
            trailing={
              <SegmentedControl
                className={THEME_CONTROL}
                ariaLabel="Theme"
                options={[
                  { value: "dark", label: "Dark" },
                  { value: "light", label: "Light" },
                  { value: "system", label: "System" },
                ]}
                value={theme}
                onChange={(next) => {
                  if (next === theme) return;
                  haptic("light");
                  trackSettingsEvent("settings_toggle_changed", {
                    toggle: "theme",
                    value: next,
                  });
                  selectTheme(next);
                }}
              />
            }
          />
          {/* #984 "Hide the number" anti-anxiety mode. Hides the raw
              body-weight figure app-wide (home tile + Progress trend
              chart) and shows direction/trend + goal progress instead.
              OFF by default. */}
          <SettingsRow
            icon={EyeOff}
            label="Hide weight number"
            description="Show your trend, not the figure"
            trailing={
              <Toggle
                label="Hide weight number"
                checked={!!profile.hideWeightNumber}
                onChange={() => {
                  haptic("light");
                  trackSettingsEvent("settings_toggle_changed", {
                    toggle: "hide_weight_number",
                    value: profile.hideWeightNumber ? "off" : "on",
                  });
                  toggleHideWeightNumber();
                }}
              />
            }
          />
        </SettingsGroup>
        <HapticsGroup />
      </div>
    </AccordionSection>
  );
}
