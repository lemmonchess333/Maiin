/**
 * AI reads a day, per plan: a meal photo, a nutrition label or a typed
 * meal sent to Gemini, all counted together. Fifteen on Pro (owner,
 * 24 December 2026); before, photos and typed meals had 15 each (Biz1),
 * and 100 each before that (F1b).
 *
 * Mirror of `functions/lib/aiScanQuota.js DAILY_LIMITS`, which is the copy
 * that allows or refuses a read. Both move together, pinned by
 * `aiScanQuota.parity.cross.test.ts` (drift fails CI). AI is Pro-only
 * (free 0: the App Store trial is the taste), and a limit of 0 is how the
 * Food page knows to show the Pro offer in the scanner's photo tabs.
 */
export const DAILY_AI_LIMITS = { free: 0, pro: 15 } as const;

/** The server's `reason` when a Pro account has used the day's reads
 *  (`aiScanQuota.js AI_LIMIT_REASON`). It tells that refusal from the short
 *  rate limit, which answers 429 as well and asks for a few minutes. */
export const AI_LIMIT_REASON = "ai-daily-limit";
