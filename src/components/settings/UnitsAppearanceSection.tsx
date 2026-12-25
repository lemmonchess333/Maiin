import { useState } from "react";
import { Play } from "lucide-react";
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
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import { haptic } from "@/lib/haptic";
import { useHapticsEnabled } from "@/lib/hapticsPreference";
import type { UserProfile } from "@/lib/auth";
import type { ThemePreference } from "@/lib/themePreference";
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

/* Two-way switches show both options; body weight and theme offer three
   options and take a slightly wider track so each touch target stays
   comfortable. */
const CONTROL = "w-[124px] shrink-0";
const WEIGHT_CONTROL = "w-[156px] shrink-0";
const THEME_CONTROL = "w-[196px] shrink-0";

export default function UnitsAppearanceSection({
  profile,
  toggleUnit,
  theme,
  selectTheme,
  toggleHideWeightNumber,
  inline = false,
}: UnitsAppearanceSectionProps) {
  const [haptics, setHaptics] = useHapticsEnabled();
  const liftUnit = resolveLiftUnit(profile.liftingWeightUnit);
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
            description="Weigh-ins and goal weight"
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
            description="Sets, targets, plates and bests"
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
            description="Runs, splits, elevation and spoken cues"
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
        <TouchPrototype on={haptics} setOn={setHaptics} />
      </div>
    </AccordionSection>
  );
}

/* PROTOTYPE: how much is felt, and what each one feels like. */
const FEELS = [
  {
    name: "select",
    label: "Option picked",
    words: "One tick",
    bars: [[5, 16]],
  },
  {
    name: "setLogged",
    label: "Set logged",
    words: "Two quick taps",
    bars: [
      [5, 28],
      [5, 14],
    ],
  },
  {
    name: "restOver",
    label: "Rest over",
    words: "Two firm pulses",
    bars: [
      [22, 18],
      [22, 18],
    ],
  },
  {
    name: "newBest",
    label: "New best",
    words: "Three taps and a fade",
    bars: [
      [5, 12],
      [5, 20],
      [5, 28],
      [30, 20],
    ],
  },
] as const;
function TouchPrototype({
  on,
  setOn,
}: {
  on: boolean;
  setOn: (v: boolean) => void;
}) {
  const [level, setLevel] = useState<"off" | "key" | "all">(on ? "all" : "off");
  return (
    <SettingsGroup title="Haptics">
      <div className="space-y-3 px-4 pb-1 pt-4">
        <SegmentedControl
          ariaLabel="Haptics"
          options={[
            { value: "off", label: "Off" },
            { value: "key", label: "Key moments" },
            { value: "all", label: "All" },
          ]}
          value={level}
          onChange={(v) => {
            setLevel(v);
            setOn(v !== "off");
          }}
        />
        <p className="text-sm text-muted-foreground">
          {level === "all"
            ? "Taps on buttons, sets, rests and rewards."
            : level === "key"
              ? "Only sets, rests, splits and new bests."
              : "Nothing is felt on this phone."}
        </p>
      </div>
      {FEELS.map((f) => (
        <div
          key={f.name}
          className="row-divider flex min-h-[60px] items-center gap-3 px-4 py-2 [--row-start:1rem]"
        >
          <div className="min-w-0 flex-1">
            <p className="text-base text-foreground">{f.label}</p>
            <p className="text-sm text-muted-foreground">{f.words}</p>
          </div>
          <span className="flex items-center gap-[4px]" aria-hidden="true">
            {f.bars.map(([w, h], i) => (
              <span
                key={i}
                className={
                  f.name === "newBest"
                    ? "rounded-[3px] bg-[#F5C451]"
                    : "rounded-[3px] bg-lifting"
                }
                style={{ width: w, height: h, opacity: i === 3 ? 0.4 : 1 }}
              />
            ))}
          </span>
          <button
            type="button"
            aria-label={`Feel ${f.label}`}
            onClick={() => haptic(f.name)}
            className="flex size-[40px] shrink-0 items-center justify-center rounded-full bg-[var(--quiet-fill)] text-foreground active:scale-95"
          >
            <Play className="size-[15px] fill-current" />
          </button>
        </div>
      ))}
    </SettingsGroup>
  );
}
