import { formatDayMonthYear } from "@/utils/formatters";

/** Format an ISO timestamp as an en-GB engraved date line, or null when missing/invalid. */
export function formatEarnedDate(
  iso: string | null | undefined
): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return `Earned ${formatDayMonthYear(new Date(parsed))}`;
}
