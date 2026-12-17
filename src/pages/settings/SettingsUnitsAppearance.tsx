/** SettingsUnitsAppearance — Units & appearance nested page (Set1.2). */
import { useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  readThemePreference,
  systemPrefersDark,
  type ThemePreference,
} from "@/lib/themePreference";
import { writeString } from "@/lib/localStore";
import SettingsSection from "@/components/settings/SettingsSection";
import UnitsAppearanceSection from "@/components/settings/UnitsAppearanceSection";

export default function SettingsUnitsAppearance() {
  const { profile, updateProfile } = useAuth();
  const [themeMode, setThemeMode] = useState<ThemePreference>(() =>
    readThemePreference(profile?.darkMode ?? true)
  );
  const latestThemeRef = useRef(0);

  async function toggleUnit(
    key:
      | "preferredWeightUnit"
      | "liftingWeightUnit"
      | "preferredHeightUnit"
      | "preferredDistanceUnit",
    current: string,
    next?: string
  ): Promise<void> {
    if (key === "preferredWeightUnit") {
      const target =
        next === "kg" || next === "lbs" || next === "st"
          ? next
          : current === "kg"
            ? "lbs"
            : "kg";
      await updateProfile({
        preferredWeightUnit: target,
      });
    } else if (key === "liftingWeightUnit") {
      /* Display, like its siblings: every load stays stored in kg. What
         changes besides is the kit the plan rounds to from here on. The
         plan's copy of the unit (`settings.loadUnit`) follows from
         useProgram, which writes it whenever it differs from this field,
         on Home, Train and the programme pages: before any session can
         start. Mounting the programme here for it cost the page 1.8 kB. */
      await updateProfile({
        liftingWeightUnit: current === "lbs" ? "kg" : "lbs",
      });
    } else if (key === "preferredHeightUnit") {
      await updateProfile({
        preferredHeightUnit: current === "cm" ? "ft" : "cm",
      });
    } else {
      /* Display-only, like its two siblings: every run stays stored in
         metres and seconds per kilometre, so this flips back and forth
         with no migration and no stored document rewritten. */
      await updateProfile({
        preferredDistanceUnit: current === "km" ? "mi" : "km",
      });
    }
  }

  async function selectTheme(next: ThemePreference): Promise<void> {
    const mine = ++latestThemeRef.current;
    const prevMode = themeMode;
    const prevDark = !!profile?.darkMode;
    const nextDark = next === "system" ? systemPrefersDark() : next === "dark";
    setThemeMode(next);
    document.documentElement.classList.toggle("dark", nextDark);
    writeString(
      "tropos-dark-mode",
      next === "system" ? "system" : String(nextDark)
    );
    const result = await updateProfile({ darkMode: nextDark });
    if (!result.ok && latestThemeRef.current === mine) {
      const rollbackDark =
        prevMode === "system" ? systemPrefersDark() : prevDark;
      setThemeMode(prevMode);
      document.documentElement.classList.toggle("dark", rollbackDark);
      writeString(
        "tropos-dark-mode",
        prevMode === "system" ? "system" : String(prevDark)
      );
    }
  }

  async function toggleDark(): Promise<void> {
    await selectTheme(profile?.darkMode ? "light" : "dark");
  }

  // #984 "Hide the number" anti-anxiety mode. Mirrors toggleDark's
  // profile-update path (no raw setDoc).
  async function toggleHideWeightNumber(): Promise<void> {
    await updateProfile({ hideWeightNumber: !profile?.hideWeightNumber });
  }

  if (!profile) return <SettingsSection title="Units & appearance" />;

  return (
    <SettingsSection
      title="Units & appearance"
      subtitle="Weight, distance, height, theme"
      section="units_appearance"
    >
      <UnitsAppearanceSection
        inline
        profile={profile}
        toggleUnit={toggleUnit}
        toggleDark={toggleDark}
        themeMode={themeMode}
        selectTheme={selectTheme}
        toggleHideWeightNumber={toggleHideWeightNumber}
      />
    </SettingsSection>
  );
}
