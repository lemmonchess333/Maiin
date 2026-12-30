/**
 * A list a person adds to, kept in their account: the exercises they made,
 * their rides and swims, their interval workouts.
 *
 * The account is the truth. The phone keeps a copy in web storage because
 * some readers cannot wait for one (`getExerciseById` answers in the frame
 * that asks) and a cold start with no signal has nothing else to show. An
 * add, a change or a delete shows at once and goes to Firestore's own queue,
 * so one made offline is sent later. Only an answer the server has confirmed
 * replaces the copy: it already carries this phone's unsent writes, where one
 * from the cache may be days old, or empty.
 *
 * A deleted item leaves a mark, `{ deletedAt }` and nothing else, which the
 * rules let no ordinary write replace, so a phone that still held the item
 * cannot bring it back. A mark lacks the field a list is ordered by, so the
 * query leaves it out.
 *
 * Until 30 December 2026 these lists lived on the phone alone. `copyUp`
 * moves what a phone still holds, once; `phoneListsCopyUp.ts` runs it and
 * says when it can go. Everything here named `owed` goes with it.
 */
import { useCallback, useSyncExternalStore } from "react";
import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type CollectionReference,
  type DocumentData,
  type Query,
} from "firebase/firestore";
import { isAccount } from "@/lib/accountCall";
import { db } from "@/lib/firebase";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { readJson, readString, remove, writeJson } from "@/lib/localStore";
import { logger } from "@/lib/logger";
import { refusedForGood } from "@/lib/offlineQueue";
import { settleWrite } from "@/lib/settleWrite";
import {
  keepStream,
  lingerStream,
  registerSharedStreamReset,
} from "@/lib/sharedStreamRegistry";
import { toast } from "@/lib/toast";

interface ListSpec<T extends { id: string }> {
  /** The folder under `users/{uid}`. */
  name: string;
  folder: (uid: string) => CollectionReference;
  /** What the screens read of it, ordered by a field every live item has. */
  newest: (folder: CollectionReference) => Query;
  /** The most items `newest` asks for, when it has a limit. */
  most?: number;
  /** An item from its document, or null when it cannot be shown. */
  parse: (id: string, data: DocumentData) => T | null;
  /** The document of an item. The rules hold it to the same shape. */
  fields: (item: T) => DocumentData;
  newestFirst: (a: T, b: T) => number;
  /** Where a phone kept the list before it was the account's. */
  phoneKey: string;
}

interface Held<T> {
  /** The account's list, with this phone's later taps in it. */
  copy: T[];
  /** Items no answer has carried yet: still to be copied up, or copied up a
   *  moment ago. */
  owed: T[];
  /** The two together, the account's version of an item first. */
  shown: T[];
  readers: Set<() => void>;
  /** Readers the account's list is kept live for. */
  live: number;
  stop: (() => void) | null;
}

export interface AccountList<T extends { id: string }> {
  /** What the phone knows now, newest first: one array until it changes. */
  read: (uid: string) => T[];
  /** Calls `reader` on every change, and keeps the account's list live. */
  subscribe: (uid: string, reader: () => void) => () => void;
  /** Calls `reader` on every change, with no read of its own. */
  watch: (uid: string, reader: () => void) => () => void;
  /** Adds an item, or replaces the one with its id. False, and nothing
   *  written, when `uid` is not the account signed in. */
  put: (uid: string, item: T) => boolean;
  remove: (uid: string, id: string) => void;
  /** An item's document as the app would write it, or null when it is not
   *  one the list can hold: what a backup is checked with. */
  tidy: (id: string, data: DocumentData) => DocumentData | null;
  copyUp: (uid: string) => Promise<void>;
}

/** The ids the rules take (`isSafeDocId`). */
const ID = /^[A-Za-z0-9_-]{1,128}$/;

const forgetters = new Set<(whose: (uid: string) => boolean) => void>();

/** Lets go of what is held for every account but the one signed in. What
 *  they keep on the phone is under their own keys. */
export function forgetAccountLists(): void {
  for (const forget of forgetters) forget((uid) => !isAccount(uid));
}
registerSharedStreamReset(() => {
  for (const forget of forgetters) forget(() => true);
});

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export function accountList<T extends { id: string }>(
  spec: ListSpec<T>
): AccountList<T> {
  const lists = new Map<string, Held<T>>();
  const copyKey = (uid: string) => `${uid}:tropos.list.${spec.name}`;
  const owedKey = (uid: string) => `${uid}:${spec.phoneKey}`;
  const parse = (id: unknown, data: DocumentData): T | null =>
    typeof id === "string" && ID.test(id) ? spec.parse(id, data) : null;

  const itemsIn = (entries: unknown): T[] => {
    if (!Array.isArray(entries)) return [];
    return entries.flatMap((entry: unknown) => {
      if (!entry || typeof entry !== "object") return [];
      const { id, ...data } = entry as DocumentData;
      return parse(id, data) ?? [];
    });
  };
  const storedOwed = (uid: string) => itemsIn(readJson(owedKey(uid), null));
  const toStore = (items: T[]) =>
    items.map((item) => ({ id: item.id, ...spec.fields(item) }));

  /** Newest first and each id once, the first of two kept. */
  const arrange = (items: T[]): T[] => {
    const byId = new Map<string, T>();
    for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
    return [...byId.values()].sort(spec.newestFirst).slice(0, spec.most);
  };

  const held = (uid: string): Held<T> => {
    let list = lists.get(uid);
    if (!list) {
      const copy = arrange(itemsIn(readJson(copyKey(uid), null)));
      const owed = storedOwed(uid);
      const shown = arrange([...copy, ...owed]);
      list = { copy, owed, shown, readers: new Set(), live: 0, stop: null };
      lists.set(uid, list);
    }
    return list;
  };

  const change = (uid: string, copy: T[], owed: T[]) => {
    const list = held(uid);
    const next = arrange(copy);
    if (!same(next, list.copy)) writeJson(copyKey(uid), toStore(next));
    list.copy = next;
    list.owed = owed;
    const shown = arrange([...next, ...owed]);
    if (same(shown, list.shown)) return;
    list.shown = shown;
    for (const reader of [...list.readers]) reader();
  };

  const open = (uid: string, list: Held<T>) => {
    if (list.stop) return;
    list.stop = onSnapshot(
      spec.newest(spec.folder(uid)),
      // The answer that only confirms what the cache held changes nothing
      // but the metadata.
      { includeMetadataChanges: true },
      (answer) => {
        if (answer.metadata.fromCache) return;
        const carried = new Set(answer.docs.map((saved) => saved.id));
        change(
          uid,
          answer.docs.flatMap((saved) => parse(saved.id, saved.data()) ?? []),
          list.owed.filter((item) => !carried.has(item.id))
        );
      },
      (err) => {
        // The phone's copy stays, and the next reader to join asks again.
        logger.warn(`[accountList] ${spec.name} read failed`, err);
        list.stop = null;
      }
    );
  };

  const close = (list: Held<T>) => {
    list.stop?.();
    list.stop = null;
  };

  /** Nothing waits on the write: the list has shown it already. The SDK
   *  takes a refused one back, and its next answer puts the list right. */
  const send = (uid: string, write: Promise<void>) => {
    const refused = (err: unknown) => {
      logger.warn(`[accountList] ${spec.name} write refused`, err);
      if (isAccount(uid)) toast.error("Couldn’t save. Try again.");
    };
    settleWrite(write, {
      label: `accountList.${spec.name}`,
      onLateFailure: refused,
    }).catch(refused);
  };

  /** The phone's old list without this item, and gone with its last one. */
  const dropOwed = (uid: string, id: string) => {
    if (readString(owedKey(uid)) === null) return;
    const left = storedOwed(uid).filter((item) => item.id !== id);
    if (left.length > 0) writeJson(owedKey(uid), toStore(left));
    else remove(owedKey(uid));
  };

  const watch = (uid: string, reader: () => void) => {
    const { readers } = held(uid);
    readers.add(reader);
    return () => {
      readers.delete(reader);
    };
  };

  /** The list with one item changed or taken out, by a tap on this phone. */
  const tap = (uid: string, id: string, item?: T) => {
    const list = held(uid);
    const others = (items: T[]) => items.filter((other) => other.id !== id);
    change(
      uid,
      item ? [item, ...others(list.copy)] : others(list.copy),
      others(list.owed)
    );
    dropOwed(uid, id);
  };

  forgetters.add((whose) => {
    for (const [uid, list] of lists) {
      if (!whose(uid)) continue;
      close(list);
      lists.delete(uid);
    }
  });

  return {
    read: (uid) => held(uid).shown,
    watch,

    subscribe: (uid, reader) => {
      const list = held(uid);
      const unwatch = watch(uid, reader);
      list.live += 1;
      keepStream(list);
      open(uid, list);
      return () => {
        unwatch();
        list.live -= 1;
        if (list.live === 0 && list.stop)
          lingerStream(list, uid, () => close(list));
      };
    },

    put: (uid, item) => {
      if (!isAccount(uid)) return false;
      tap(uid, item.id, item);
      send(
        uid,
        setDocGuarded(doc(spec.folder(uid), item.id), spec.fields(item))
      );
      return true;
    },

    remove: (uid, id) => {
      if (!isAccount(uid)) return;
      tap(uid, id);
      send(
        uid,
        setDocGuarded(doc(spec.folder(uid), id), {
          deletedAt: serverTimestamp(),
        })
      );
    },

    tidy: (id, data) => {
      const item = parse(id, data);
      return item && spec.fields(item);
    },

    copyUp: async (uid) => {
      for (const item of storedOwed(uid)) {
        if (!isAccount(uid)) return;
        const ref = doc(spec.folder(uid), item.id);
        let saved: DocumentData | undefined;
        try {
          saved = await runTransaction(db, async (tx) => {
            const there = (await tx.get(ref)).data();
            if (!there) tx.set(ref, spec.fields(item));
            return there;
          });
        } catch (err) {
          // No connection, or the account has changed: the rest waits.
          if (!refusedForGood(err) || !isAccount(uid)) return;
          logger.warn(`[accountList] ${spec.name} copy-up refused`, err);
          continue;
        }
        const list = held(uid);
        // Unless a tap or an answer has dealt with it in the meantime.
        if (list.owed.some((other) => other.id === item.id)) {
          const kept = saved ? parse(item.id, saved) : item;
          const others = list.owed.filter((other) => other.id !== item.id);
          change(
            uid,
            kept ? [kept, ...list.copy] : list.copy,
            kept ? [kept, ...others] : others
          );
        }
        dropOwed(uid, item.id);
      }
    },
  };
}

const NOTHING: never[] = [];

/** The list for a screen, kept live while it is up. No account, no list. */
export function useAccountList<T extends { id: string }>(
  list: AccountList<T>,
  uid: string | null | undefined,
  read: (uid: string) => T[] = list.read
): T[] {
  const subscribe = useCallback(
    (reader: () => void) =>
      uid ? list.subscribe(uid, reader) : () => undefined,
    [list, uid]
  );
  const snapshot = useCallback(() => (uid ? read(uid) : NOTHING), [read, uid]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
