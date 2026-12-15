/**
 * Weather pre-run tips: the current weather for the run setup strip, a
 * 10-minute cache, and activity-aware tips.
 *
 * The phone does not call a weather service. It sends its position,
 * rounded to two decimal places (about a kilometre), to Tropos's
 * getCurrentWeather callable (functions/currentWeather.js), which asks MET
 * Norway. MET sees neither the phone's address nor a precise place. Until
 * 2026-10 this called Open-Meteo's free API directly with full-precision
 * coordinates: that API is for non-commercial use only, and its licence
 * needed a credit the app never showed.
 *
 * The answer carries the next twelve hours' air temperature and dew point
 * as well (Run26 (5)), which name today's coolest hour on a hot day
 * (heatAdjustment.ts). They are optional here: a server that hasn't
 * deployed them sends none, and nothing then names an hour.
 *
 * MET's data is CC BY 4.0, so wherever weather shows, WEATHER_CREDIT goes
 * with it. The weather codes are WMO's, which the server maps MET's
 * symbols onto (weatherSymbols.cross.test.ts holds the two together); the
 * description is MET's own wording.
 */
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "./firebaseFunctions";
import type { LocationWatch } from "./locationTypes";
import { nativeLocationSource } from "./nativeLocationSource";
import { isNativePlatform } from "./platform";

/** One forecast hour ahead (Run26 (5), today's coolest hour). */
export interface WeatherHour {
  /** When the hour starts, ms since the epoch. */
  at: number;
  /** Air temperature, °C. */
  temperature: number;
  /** Dew point, °C. */
  dewPoint: number;
}

export interface WeatherData {
  temperature: number;
  feelsLike: number;
  humidity: number;
  /** km/h, which the tips below are written in. */
  windSpeed: number;
  weatherCode: number;
  description: string;
  /** The next hours, in time order (Run26 (5)). Absent where the server
   *  sent none: a callable deployed before them answers without, and the
   *  coolest hour then simply isn't named. */
  hours?: WeatherHour[];
}

/** The most hours kept from an answer: the server sends twelve, and a
 *  day has no more than 24 to look through. */
const MAX_HOURS = 24;

/** The answer's hours, where it sent any: each hour with a start time and
 *  finite figures, in time order, at most 24. An hour that isn't one is
 *  dropped, never guessed at; anything but a list gives none. */
function asWeatherHours(value: unknown): WeatherHour[] | null {
  if (!Array.isArray(value)) return null;
  const hours: WeatherHour[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const at = typeof e.time === "string" ? Date.parse(e.time) : NaN;
    if (!Number.isFinite(at)) continue;
    const { temperature, dewPoint } = e;
    if (typeof temperature !== "number" || !Number.isFinite(temperature))
      continue;
    if (typeof dewPoint !== "number" || !Number.isFinite(dewPoint)) continue;
    hours.push({ at, temperature, dewPoint });
  }
  return hours.sort((a, b) => a.at - b.at).slice(0, MAX_HOURS);
}

/** The credit MET Norway's licence asks for, shown wherever weather is. */
export const WEATHER_CREDIT = "Weather data from MET Norway";

// 10-minute module-level cache
let cachedWeather: { data: WeatherData; timestamp: number } | null = null;
const CACHE_TTL = 10 * 60 * 1000;
/* The read under way, shared: the run page, its setup and Home's day can
   each ask at once, and one lookup answers them all. */
let pendingWeather: Promise<WeatherData | null> | null = null;

/** Two decimal places, about 1.1 km: all a forecast needs, and all the app
 *  hands on. The server rounds again, for a client that does not. */
export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The server's answer, if it has the shape the strip draws, as a copy
 *  holding only those fields and, where it sent them, the next hours. */
export function asWeatherData(value: unknown): WeatherData | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const numbers = [
    "temperature",
    "feelsLike",
    "humidity",
    "windSpeed",
    "weatherCode",
  ] as const;
  for (const key of numbers) {
    if (typeof v[key] !== "number" || !Number.isFinite(v[key])) return null;
  }
  if (typeof v.description !== "string" || !v.description) return null;
  const hours = asWeatherHours(v.hours);
  return {
    temperature: v.temperature as number,
    feelsLike: v.feelsLike as number,
    humidity: v.humidity as number,
    windSpeed: v.windSpeed as number,
    weatherCode: v.weatherCode as number,
    description: v.description,
    ...(hours ? { hours } : {}),
  };
}

export async function getCurrentWeather(): Promise<WeatherData | null> {
  // Return cache if fresh
  if (cachedWeather && Date.now() - cachedWeather.timestamp < CACHE_TTL) {
    return cachedWeather.data;
  }
  if (!pendingWeather) {
    pendingWeather = readCurrentWeather().finally(() => {
      pendingWeather = null;
    });
  }
  return pendingWeather;
}

/** The oldest fix a forecast is read for, and how long to wait for one:
 *  the web's `maximumAge` and `timeout` below, and the app's alike. */
const MAX_FIX_AGE_MS = 5 * 60 * 1000;
const FIX_TIMEOUT_MS = 5000;

function isFreshFix(pos: GeolocationPosition): boolean {
  return Date.now() - pos.timestamp <= MAX_FIX_AGE_MS;
}

/** On the web: the position, only once location is already allowed. */
async function webPosition(): Promise<GeolocationPosition | null> {
  try {
    const perm = await navigator.permissions.query({ name: "geolocation" });
    if (perm.state !== "granted") return null;
  } catch {
    return null;
  }
  try {
    return await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        timeout: FIX_TIMEOUT_MS,
        maximumAge: MAX_FIX_AGE_MS,
      })
    );
  } catch {
    return null;
  }
}

/**
 * In the app: the position from the native location source, which never
 * asks for permission. The web's check can't be used there: WKWebView's
 * `navigator.permissions.query` reads "prompt" for location whatever the
 * person chose (WebKit asks a private delegate method Capacitor doesn't
 * implement), and before iOS 16 there is no `navigator.permissions` at
 * all, so no iPhone run ever had weather, or a hot day.
 *
 * The one-shot fix may be CoreLocation's last-known one (`stale: true`),
 * hours old and in another city. As the web's `maximumAge` does, one older
 * than five minutes is not used: a fresh one is waited for, from a watch
 * that never asks either, for what is left of the five seconds. While
 * location is undecided nothing comes and the wait runs out; once it is
 * refused the source says so. Either way there is no weather, quietly.
 */
function nativePosition(): Promise<GeolocationPosition | null> {
  const deadline = Date.now() + FIX_TIMEOUT_MS;
  return new Promise((resolve) => {
    nativeLocationSource.getCurrent(
      { timeout: FIX_TIMEOUT_MS },
      (pos) =>
        resolve(
          isFreshFix(pos) ? pos : freshNativePosition(deadline - Date.now())
        ),
      () => resolve(null)
    );
  });
}

/** The first fresh fix within `waitMs`, or null. */
function freshNativePosition(
  waitMs: number
): Promise<GeolocationPosition | null> {
  if (waitMs <= 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    let watch: LocationWatch | null = null;
    const finish = (pos: GeolocationPosition | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      watch?.clear();
      resolve(pos);
    };
    const timer = setTimeout(() => finish(null), waitMs);
    watch = nativeLocationSource.watch(
      {},
      (pos) => {
        if (isFreshFix(pos)) finish(pos);
      },
      () => finish(null),
      "warm"
    );
    if (done) watch.clear();
  });
}

async function readCurrentWeather(): Promise<WeatherData | null> {
  const pos = await (isNativePlatform() ? nativePosition() : webPosition());
  if (!pos) return null;

  try {
    const lookup = httpsCallable<{ lat: number; lon: number }, unknown>(
      getFirebaseFunctions(),
      "getCurrentWeather"
    );
    const { data: answer } = await lookup({
      lat: roundCoord(pos.coords.latitude),
      lon: roundCoord(pos.coords.longitude),
    });
    const data = asWeatherData(answer);
    if (!data) return null;

    cachedWeather = { data, timestamp: Date.now() };
    return data;
  } catch {
    return null;
  }
}

export function getWeatherIcon(code: number): string {
  if (code === 0 || code === 1) return "sun";
  if (code === 2) return "cloud-sun";
  if (code === 3) return "cloud";
  if (code >= 45 && code <= 48) return "cloud-fog";
  if (code >= 51 && code <= 55) return "cloud-drizzle";
  if (code >= 61 && code <= 65) return "cloud-rain";
  if (code >= 71 && code <= 75) return "cloud-snow";
  if (code >= 80 && code <= 82) return "cloud-rain";
  if (code >= 95) return "cloud-lightning";
  return "cloud-sun";
}

/**
 * An ACTIONABLE line about today's conditions, or null when there is nothing
 * worth saying.
 *
 * There is deliberately no pleasant fallback ("27°C, clear sky — enjoy your
 * run"): the weather card directly above already shows those two facts, and
 * every branch here earns its line by telling you to do something
 * differently.
 *
 * Returning null rather than a pleasantry follows `heatLine`
 * (heatAdjustment.ts), which is quiet below hot for the same reason. On a hot
 * 27°C day the heat line is the only line with content, and the fallback was
 * crowding it.
 *
 * Heat is never a tip. On a hot day the heat line says to run by feel, and
 * below hot nothing speaks about heat (Pgm8 (E8)), so the "Hot & humid",
 * "Very hot" and "Warm" tips went: one heat line, not two. Every day the
 * first two fired on (30°C and over at 60% humidity and over) is hot by the
 * heat line's rule, and the "Warm" tip's days that are not (28°C and over,
 * dry) would have been a second rule about heat where the decided one is
 * quiet.
 */
export function getRunningTip(
  weather: WeatherData,
  activityType?: string
): string | null {
  const { temperature, humidity, windSpeed, weatherCode } = weather;

  // Rain
  if (weatherCode >= 61 && weatherCode <= 65) {
    return activityType === "intervals"
      ? "Wet track, so watch your footing on turns"
      : "Rainy. Wear a light shell, not cotton";
  }

  // Snow
  if (weatherCode >= 71 && weatherCode <= 75) {
    return "Snowy. Trail shoes and a shorter stride for grip";
  }

  // Thunderstorm
  if (weatherCode >= 95) {
    return "Consider postponing for the thunderstorm, or use a treadmill";
  }

  // Windy
  if (windSpeed >= 30) {
    return "Very windy. Start into the wind and finish with it behind you";
  }
  if (windSpeed >= 20) {
    return "Windy, so expect a slower pace for the same effort";
  }

  // Cold
  if (temperature <= 0) {
    return "Freezing. Layer up, wear gloves and warm up indoors";
  }
  if (temperature <= 5) {
    return "Cold. Warm up for longer and breathe through your nose";
  }

  // Perfect conditions
  if (
    temperature >= 10 &&
    temperature <= 18 &&
    humidity < 70 &&
    windSpeed < 15
  ) {
    return "Good conditions, with nothing to adjust";
  }

  return null;
}
