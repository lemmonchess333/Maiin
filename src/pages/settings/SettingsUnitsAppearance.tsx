/** SettingsUnitsAppearance — Units & appearance nested page (Set1.2). */
import { useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  applyTheme,
  themeOf,
  type ThemePreference,
} from "@/lib/themePreference";
import SettingsSection from "@/components/settings/SettingsSection";
import UnitsAppearanceSection from "@/components/settings/UnitsAppearanceSection";

export default function SettingsUnitsAppearance() {
  const { profile, updateProfile } = useAuth();
  /* The pick on screen while it saves; the account's own answer otherwise.
     Null once it has settled either way. */
  const [picking, setPicking] = useState<ThemePreference | null>(null);
  const latestThemeRef = useRef(0);
  const savedTheme = themeOf(profile?.darkMode);
  /* What a refused pick goes back to: the last one that did save, which a
     quick second tap would otherwise read from an older render. */
  const lastSavedRef = useRef<ThemePreference | null>(null);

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
      await updateProfile({ preferredWeightUnit: target }, { atOnce: true });
    } else if (key === "liftingWeightUnit") {
      /* Display, like its siblings: every load stays stored in kg. What
         changes besides is the kit the plan rounds to from here on. The
         plan's copy of the unit (`settings.loadUnit`) follows from
         useProgram, which writes it whenever it differs from this field,
         on Home, Train and the programme pages: before any session can
         start. Mounting the programme here for it cost the page 1.8 kB. */
      await updateProfile(
        { liftingWeightUnit: current === "lbs" ? "kg" : "lbs" },
        { atOnce: true }
      );
    } else if (key === "preferredHeightUnit") {
      await updateProfile(
        { preferredHeightUnit: current === "cm" ? "ft" : "cm" },
        { atOnce: true }
      );
    } else {
      /* Display-only, like its two siblings: every run stays stored in
         metres and seconds per kilometre, so this flips back and forth
         with no migration and no stored document rewritten. */
      await updateProfile(
        { preferredDistanceUnit: current === "km" ? "mi" : "km" },
        { atOnce: true }
      );
    }
  }

  async function selectTheme(next: ThemePreference): Promise<void> {
    const mine = ++latestThemeRef.current;
    const before = lastSavedRef.current ?? savedTheme;
    setPicking(next);
    applyTheme(next);
    /* Following the phone is the account holding no choice, so System takes
       the field off, and another phone of theirs follows its own setting. */
    const result =
      next === "system"
        ? await updateProfile({}, { remove: ["darkMode"] })
        : await updateProfile({ darkMode: next === "dark" });
    if (result.ok) lastSavedRef.current = next;
    if (latestThemeRef.current !== mine) return;
    if (!result.ok) applyTheme(lastSavedRef.current ?? before);
    setPicking(null);
  }

  // #984 "Hide the number" anti-anxiety mode. Saved through
  // updateProfile, as the theme is (no raw setDoc).
  async function toggleHideWeightNumber(): Promise<void> {
    await updateProfile(
      { hideWeightNumber: !profile?.hideWeightNumber },
      { atOnce: true }
    );
  }

  if (!profile) return <SettingsSection title="Units & appearance" />;

  return (
    <SettingsSection title="Units & appearance" section="units_appearance">
      <UnitsAppearanceSection
        inline
        profile={profile}
        toggleUnit={toggleUnit}
        theme={picking ?? savedTheme}
        selectTheme={selectTheme}
        toggleHideWeightNumber={toggleHideWeightNumber}
      />
    </SettingsSection>
  );
}
