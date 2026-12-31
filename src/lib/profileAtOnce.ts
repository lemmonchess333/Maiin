/**
 * Settings that change where they are tapped, before the save answers
 * (`updateProfile`'s `atOnce`). Waiting for the server first left a switch
 * still for as long as the signal took, and a second tap sent the same value
 * again.
 *
 * Taps can overlap, so this keeps, per field, the newest tap and the last
 * value known to be saved. Only the newest tap's failure puts a field back,
 * and to that value rather than to what an older tap showed: on, off, both
 * refused, ends where the account is.
 */
import type { UserProfile } from "@/lib/auth";

type Fields = Partial<UserProfile>;

interface Field {
  newest: number;
  waiting: number;
  saved: unknown;
}

export function createShownAtOnce() {
  let account: string | null = null;
  let taps = 0;
  const fields = new Map<string, Field>();

  return {
    show(uid: string, profile: Fields | null, data: Fields) {
      if (account !== uid) {
        account = uid;
        fields.clear();
      }
      const tap = ++taps;
      const keys = Object.keys(data) as (keyof UserProfile)[];
      for (const key of keys) {
        const held = fields.get(key);
        if (held && held.waiting > 0) {
          held.newest = tap;
          held.waiting += 1;
        } else {
          fields.set(key, { newest: tap, waiting: 1, saved: profile?.[key] });
        }
      }
      const answered = (
        each: (key: keyof UserProfile, field: Field) => void
      ) => {
        if (account !== uid) return;
        for (const key of keys) {
          const field = fields.get(key);
          if (!field) continue;
          field.waiting -= 1;
          each(key, field);
        }
      };
      return {
        saved(): void {
          answered((key, field) => {
            field.saved = data[key];
          });
        },
        /** The fields to put back, as they were last saved. */
        failed(): Fields {
          const back: Record<string, unknown> = {};
          answered((key, field) => {
            if (field.newest === tap) back[key] = field.saved;
          });
          return back as Fields;
        },
      };
    },
  };
}
