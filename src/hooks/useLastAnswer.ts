import { useEffect, useMemo } from "react";
import { useUidForStorageKey } from "@/lib/auth";
import { readString, remove, scopedKey, writeString } from "@/lib/localStore";

/**
 * Whether something was true the last time this phone knew, for the account.
 *
 * A page that must count or read something before it can say whether a card
 * belongs on it draws without the card, and what is under it moves when the
 * answer comes. With last time's answer it opens as it will stay. The answer
 * is the one the page opened with: it doesn't change while the page is up,
 * unless the page asks again. It asks by changing `asked`: a page that counts
 * more than once (a pull to refresh) passes whether it has counted, and each
 * new count starts from what the one before it found.
 */
export function useLastAnswer(key: string, asked?: boolean): boolean {
  const stored = scopedKey(key, useUidForStorageKey());
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `asked` is when to read
  return useMemo(() => readString(stored) === "1", [stored, asked]);
}

/** Keeps what is known now for the next launch's `useLastAnswer`. Null while
 *  it is not known, which leaves the last answer as it was. */
export function useKeepAnswer(key: string, answer: boolean | null): void {
  const stored = scopedKey(key, useUidForStorageKey());
  useEffect(() => {
    if (answer) writeString(stored, "1");
    else if (answer === false) remove(stored);
  }, [answer, stored]);
}
