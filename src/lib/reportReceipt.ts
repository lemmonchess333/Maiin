/**
 * A report that went through, for the confirmation that follows it.
 *
 * It stands outside the page it was sent from. The report's own hide or
 * block takes the post off the screen within a moment, and with it the
 * dialog the post drew, so a confirmation kept there would go unread. App
 * draws this one over whatever page is open (ReportReceivedDialog). A
 * report made in a comment sheet is answered in the sheet instead
 * (ReportForm), which stays.
 */
import { useSyncExternalStore } from "react";
import type { ReportCategory, ReportTargetType } from "@/lib/socialApi";

export interface ReportReceipt {
  targetType: ReportTargetType;
  category: ReportCategory;
  subReason: string | null;
  /** What was done beside it: "User blocked · hidden from your feed." */
  alsoDone: string | null;
}

/** The receipt, and the account that sent it: nobody else is shown it. */
type Sent = { uid: string; receipt: ReportReceipt };

let sent: Sent | null = null;
const listeners = new Set<() => void>();

function set(next: Sent | null) {
  sent = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function showReportReceipt(uid: string, receipt: ReportReceipt): void {
  set({ uid, receipt });
}

export function closeReportReceipt(): void {
  set(null);
}

export function useReportReceipt(uid: string | null): ReportReceipt | null {
  const now = useSyncExternalStore(subscribe, () => sent);
  return now && now.uid === uid ? now.receipt : null;
}
