import { useCallback, useRef, useState } from "react";
import { logger } from "@/lib/logger";
import {
  isReminderLocallyOff,
  OFF_KEPT_HERE,
  setReminderLocallyOff,
} from "@/lib/localReminderChoice";

/**
 * The Off of a reminder the phone schedules while push does not carry it
 * (the streak's and the review's). It takes effect here at once and is held
 * on this phone until the account has it: a save that failed, or a phone
 * that was offline, used to leave the account's old yes to schedule the
 * reminder again. Once the account has it, the account's word is the only
 * one, so turning it on from another phone turns it on here too.
 */
export function useReminderOff(uid: string | null, kind: "streak" | "review") {
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const held = !!uid && (answers[uid] ?? isReminderLocallyOff(uid, kind));
  // An answer given while an earlier one is still being saved replaces it.
  const turn = useRef(0);

  const release = useCallback(
    (forUid: string) => {
      setReminderLocallyOff(forUid, kind, false);
      setAnswers((current) => ({ ...current, [forUid]: false }));
    },
    [kind]
  );

  /** Save the switch with `write`. Off is held here first, unless push
   *  carries the reminder: this phone cannot stop what the server sends. */
  const save = useCallback(
    async (
      enabled: boolean,
      write: () => Promise<void>,
      pushOwns: boolean | null
    ): Promise<void> => {
      if (!uid) return;
      const mine = ++turn.current;
      const kept =
        !enabled && pushOwns !== true && setReminderLocallyOff(uid, kind, true);
      if (kept) setAnswers((current) => ({ ...current, [uid]: true }));
      try {
        await write();
      } catch (err) {
        if (mine !== turn.current) return;
        if (kept) throw new Error(OFF_KEPT_HERE, { cause: err });
        throw err;
      }
      if (mine === turn.current) release(uid);
    },
    [uid, kind, release]
  );

  /** The account has been read. An Off held here that it does not have is
   *  sent again; one it has is let go of. */
  const settle = useCallback(
    (forUid: string, accountIsOff: boolean, write: () => Promise<void>) => {
      if (!isReminderLocallyOff(forUid, kind)) return;
      if (accountIsOff) return release(forUid);
      const mine = turn.current;
      write().then(
        () => {
          if (mine === turn.current) release(forUid);
        },
        (err) => logger.warn(`[${kind} reminder] Off not sent again`, err)
      );
    },
    [kind, release]
  );

  return { held, save, settle };
}
