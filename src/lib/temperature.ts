/**
 * Temperatures as the reader reads them (Run26 (5)). The weather arrives
 * in °C (weather.ts) and is shown in °F only where the device's region
 * reads temperatures in °F (the US, Liberia, Myanmar, the Bahamas, Belize,
 * the Cayman Islands, Palau, Micronesia and the Marshall Islands, and since
 * Run27 (4) the US territories: Puerto Rico, Guam, the US Virgin Islands,
 * American Samoa and the Northern Mariana Islands), and in °C everywhere
 * else. The distance setting plays no part: many runners in the UK read
 * miles and think in °C.
 *
 * With no region named (`deviceRegion.ts`), °C, as the setup strip has
 * always shown.
 *
 * Display only, like distanceUnits.ts: nothing here is stored.
 */
import { MINUS_SIGN } from "@/utils/formatters";
import { US_REGIONS, deviceRegion, regionForLocales } from "@/lib/deviceRegion";

export type TemperatureUnit = "C" | "F";

/** The regions that read temperatures in °F, as ISO 3166 codes. */
const FAHRENHEIT_REGIONS: ReadonlySet<string> = new Set([
  // Run27 (4): with the US territories.
  ...US_REGIONS,
  "LR",
  "MM",
  "BS",
  "BZ",
  "KY",
  "PW",
  "FM",
  "MH",
]);

const unitForRegion = (region: string | null): TemperatureUnit =>
  region !== null && FAHRENHEIT_REGIONS.has(region) ? "F" : "C";

/** The temperature unit for a list of locale tags, most preferred first:
 *  the first tag that names a region decides, and °C when none does. */
export function temperatureUnitForLocales(
  tags: ReadonlyArray<string | null | undefined>
): TemperatureUnit {
  return unitForRegion(regionForLocales(tags));
}

/** The temperature unit for this device's region. */
export function deviceTemperatureUnit(): TemperatureUnit {
  return unitForRegion(deviceRegion());
}

/** A temperature in °C as the reader reads it, to the whole degree and
 *  spaced as the app's other units are: "14 °C", "57 °F", "−3 °C" (the
 *  true minus). */
export function temperatureLabel(
  celsius: number,
  unit: TemperatureUnit
): string {
  const degrees = Math.round(unit === "F" ? celsius * 1.8 + 32 : celsius);
  const figure = degrees < 0 ? `${MINUS_SIGN}${-degrees}` : `${degrees}`;
  return `${figure} °${unit}`;
}
