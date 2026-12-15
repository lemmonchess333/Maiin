import { createContext, createElement, use, type ReactNode } from "react";
import { useProfileSelector } from "@/lib/auth";
import { resolveDistanceUnit, type DistanceUnit } from "@/lib/distanceUnits";

/**
 * The signed-in user's distance unit, on its own context (mirroring
 * `LiftUnitContext`). Defaults to `"km"` outside the provider so isolated
 * renders and tests get the metric default without subscribing to the full
 * `AuthContext` on every unrelated `updateProfile()` write.
 */
export const DistanceUnitContext = createContext<DistanceUnit>("km");

/** Mounted once at the authenticated root (`App.tsx`), subscribed only to
 *  `preferredDistanceUnit` via `useProfileSelector`. */
export function DistanceUnitProvider({ children }: { children: ReactNode }) {
  const unit = useProfileSelector((profile) =>
    resolveDistanceUnit(profile?.preferredDistanceUnit)
  );
  return createElement(DistanceUnitContext, { value: unit }, children);
}

/**
 * The unit this user reads distances and paces in.
 *
 * One place resolves the preference, so a surface can't accidentally read
 * the raw field and mis-handle the absent case — every unrecognised or
 * missing value is metric, which is the app's default and what every
 * existing user has.
 *
 * Read at the DISPLAY edge only. Storage stays metric everywhere (metres,
 * seconds per kilometre); this never reaches a write path.
 */
export function useDistanceUnit(): DistanceUnit {
  return use(DistanceUnitContext);
}
