import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { DayKey } from "@/website/data/types";

/** Monday first, as the app's week is. */
export const DAYS: readonly DayKey[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

export const DAY_NAMES: Readonly<Record<DayKey, string>> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

export const dayAfter = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));

export const dayKeyOf = (date: string): DayKey =>
  DAYS[(parseLocalDate(date).getDay() + 6) % 7];
