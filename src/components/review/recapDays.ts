import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import type { TrainingRecap } from "@/lib/trainingRecap";
import { formatDayMonthLong } from "@/utils/formatters";

/** Monday first, as every week in the app. */
export function dayOfWeekLetters(): string[] {
  return ["M", "T", "W", "T", "F", "S", "S"];
}

/** A month's cells, Monday first: null before the 1st, then each day. */
export function monthCells(
  start: string
): ({ key: string; day: number } | null)[] {
  const first = parseLocalDate(start);
  const lead = (first.getDay() + 6) % 7;
  const length = new Date(
    first.getFullYear(),
    first.getMonth() + 1,
    0
  ).getDate();
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length }, (_, i) => ({
      key: localDateString(
        new Date(first.getFullYear(), first.getMonth(), i + 1)
      ),
      day: i + 1,
    })),
  ];
}

/** "Trained on 3 days: 2 December, 4 December and 9 December". */
export function trainedWords(days: TrainingRecap["days"]): string {
  const keys = Object.keys(days).sort();
  if (keys.length === 0) return "No sessions on any day";
  const said = keys.map((key) => {
    const { lift, run } = days[key];
    const what = lift && run ? "lift and run" : lift ? "lift" : "run";
    return `${formatDayMonthLong(parseLocalDate(key))}, ${what}`;
  });
  return `Trained on ${keys.length} ${keys.length === 1 ? "day" : "days"}: ${said.join("; ")}`;
}
