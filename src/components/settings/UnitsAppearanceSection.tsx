import { Palette, Ruler, EyeOff } from "lucide-react";
import {
  BodyWeightIcon,
  LiftIcon,
  RunIcon,
} from "@/components/icons/TroposIcons";
import AccordionSection from "@/components/AccordionSection";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toggle } from "@/components/ui/Toggle";
import HapticsGroup from "@/components/settings/HapticsGroup";
import {
  SettingsChoice,
  SettingsGroup,
  SettingsRow,
} from "@/components/settings/SettingsList";
import UnitsExample from "@/components/settings/UnitsExample";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import { haptic } from "@/lib/haptic";
import type { UserProfile } from "@/lib/auth";
import type { ThemePreference } from "@/lib/themePreference";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { resolveLiftUnit } from "@/lib/liftLoad";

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

/* Two-way switches show both options; body weight offers three and takes a
   slightly wider track so each touch target stays comfortable. */
const CONTROL = "w-[124px] shrink-0";
const WEIGHT_CONTROL = "w-[156px] shrink-0";

export default function UnitsAppearanceSection({
  profile,
  toggleUnit,
  theme,
  selectTheme,
  toggleHideWeightNumber,
  inline = false,
}: UnitsAppearanceSectionProps) {
  const liftUnit = resolveLiftUnit(profile.liftingWeightUnit);
  return (
    <AccordionSection
      inline={inline}
      icon={<Palette className="size-5 text-primary" />}
      title="Units & appearance"
      subtitle="Weight, distance, height, theme"
    >
      <div className="space-y-6">
        <UnitsExample
          distance={resolveDistanceUnit(profile.preferredDistanceUnit)}
          load={liftUnit}
        />
        <SettingsGroup
          title="Units"
          footer="Only how figures read. Your sessions stay the same, and spoken cues follow Distance & pace."
        >
          <SettingsRow
            icon={BodyWeightIcon}
            tone="body"
            label="Body weight"
            trailing={
              <SegmentedControl
                className={WEIGHT_CONTROL}
                size="sm"
                refinedPress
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
            tone="lifting"
            label="Lifting weight"
            trailing={
              <SegmentedControl
                className={CONTROL}
                size="sm"
                refinedPress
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
            tone="running"
            label="Distance & pace"
            trailing={
              <SegmentedControl
                className={CONTROL}
                size="sm"
                refinedPress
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
            trailing={
              <SegmentedControl
                className={CONTROL}
                size="sm"
                refinedPress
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

        <SettingsChoice title="Appearance">
          <SegmentedControl
            size="sm"
            refinedPress
            ariaLabel="Theme"
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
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
          <SettingsGroup>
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
        </SettingsChoice>
        <HapticsGroup />
      </div>
    </AccordionSection>
  );
}
