/**
 * The region the phone is set to, for a default a person can change (their
 * distance unit in setup) or a figure read the local way (temperature).
 *
 * It is the one a locale tag names (`navigator.language`, then
 * `navigator.languages`), and only one it names outright. A bare "en" is
 * not read as the US, as `Intl.Locale.maximize()` would read it: iOS has
 * been seen to send "en" for a UK or Canadian phone.
 */

/** The US and its territories, whose phones name their own region. */
export const US_REGIONS: ReadonlySet<string> = new Set([
  "US",
  "PR",
  "GU",
  "VI",
  "AS",
  "MP",
]);

/** The region a locale tag names outright ("en-GB" → "GB", "en" → null),
 *  or null for a tag that can't be read. Underscores are read as hyphens
 *  ("en_GB"), which some platforms send. */
function regionOf(tag: string | null | undefined): string | null {
  if (!tag) return null;
  try {
    return (
      new Intl.Locale(tag.replace(/_/g, "-")).region?.toUpperCase() ?? null
    );
  } catch {
    return null;
  }
}

/** The region of a list of locale tags, most preferred first: the first tag
 *  that names one decides, and null when none does. */
export function regionForLocales(
  tags: ReadonlyArray<string | null | undefined>
): string | null {
  for (const tag of tags) {
    const region = regionOf(tag);
    if (region) return region;
  }
  return null;
}

/** This phone's region, or null when it names none. */
export function deviceRegion(): string | null {
  if (typeof navigator === "undefined") return null;
  return regionForLocales([navigator.language, ...(navigator.languages ?? [])]);
}
