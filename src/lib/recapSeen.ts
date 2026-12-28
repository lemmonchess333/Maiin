import { readString, scopedKey, writeString } from "@/lib/localStore";

/** Which month and year recaps this phone has opened, so their row on Home
 *  goes once looked at. On the phone alone: a row for a week is not worth
 *  a write to the account. */
const key = (uid: string, period: string) =>
  scopedKey(`tropos.recap.seen.${period}`, uid);

export function recapSeen(uid: string, period: string): boolean {
  return readString(key(uid, period)) !== null;
}

export function rememberRecapSeen(uid: string, period: string): void {
  writeString(key(uid, period), "1");
}
