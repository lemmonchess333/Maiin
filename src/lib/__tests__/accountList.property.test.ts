// @vitest-environment jsdom
/**
 * Two phones, one account, and a list each kept on its own before the
 * account had one. Whatever they add and delete, on or off the network, and
 * wherever a copy-up is cut short, both end with the same list: everything
 * either had, once, and nothing that was deleted.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";

const signedIn = vi.hoisted(() => ({
  currentUser: { uid: "u1" } as { uid: string } | null,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: signedIn }));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { forgetAccountLists } from "@/lib/accountList";
import { customExerciseList, type CustomExercise } from "@/lib/customExercises";
import {
  allPaths,
  deferWrites,
  failNextFirestore,
  flushSnapshots,
  pendingWrites,
  readDoc,
  rejectWrite,
  releaseWrite,
  resetFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";
import { propertyOptions } from "@/test/property";

const FOLDER = "users/u1/customExercises";
const PHONE_KEY = "u1:tropos.lifting.customExercises";
const list = customExerciseList;

const exercise = (n: number, name = `Lift ${n}`): CustomExercise => ({
  id: `custom-${n}`,
  name,
  category: "Legs",
  muscleGroup: "Quadriceps & Glutes",
  equipment: "Machine",
  caloriesPerMinute: 6.5,
  custom: true,
  createdAtMs: 1_000 + n,
});

type Step =
  | { do: "add" | "remove" | "edit"; phone: 0 | 1; pick: number }
  | { do: "online" | "offline" | "restart"; phone: 0 | 1 }
  | { do: "copyUp"; phone: 0 | 1; stopAt: number | null };

interface Phone {
  storage: Record<string, string>;
  online: boolean;
  /** What it has shown, and what was deleted on it. */
  seen: Set<string>;
  deletedHere: Set<string>;
}

/** The two phones, one in hand at a time: web storage, what is in memory and
 *  the SDK's queue are each its own, and the server is the one fake. */
async function twoPhones(kept: number[][]) {
  resetFirestore();
  localStorage.clear();
  deferWrites();
  const phones = kept.map((ns): Phone => ({
    storage: { [PHONE_KEY]: JSON.stringify(ns.map((n) => exercise(n))) },
    online: false,
    seen: new Set(ns.map((n) => `custom-${n}`)),
    deletedHere: new Set(),
  }));
  /** Writes the SDK holds until there is a connection, oldest first. */
  const queue: { phone: Phone; path: string; isMark: boolean }[] = [];
  const had = new Set(kept.flat().map((n) => `custom-${n}`));
  const deleted = new Set<string>();
  let inHand: Phone | null = null;
  let close = () => {};
  let added = 100;

  const forget = () => {
    close();
    signedIn.currentUser = null;
    forgetAccountLists();
    signedIn.currentUser = { uid: "u1" };
  };
  const open = async (phone: Phone) => {
    setSnapshotMetadata(FOLDER, { fromCache: !phone.online });
    close = list.subscribe("u1", () => {});
    await flushSnapshots();
  };
  const take = async (phone: Phone) => {
    if (inHand === phone) return;
    if (inHand) {
      forget();
      inHand.storage = { ...localStorage };
    }
    localStorage.clear();
    for (const [key, value] of Object.entries(phone.storage))
      localStorage.setItem(key, value);
    inHand = phone;
    await open(phone);
  };
  /** The server takes the phone's writes in order, by firestore.rules: an
   *  ordinary write over a deleted item's mark is refused. */
  const send = async (phone: Phone) => {
    for (;;) {
      const at = queue.findIndex((write) => write.phone === phone);
      if (at === -1) break;
      const [{ path, isMark }] = queue.splice(at, 1);
      if (!isMark && readDoc(path)?.deletedAt) {
        rejectWrite(at, "permission-denied");
      } else {
        releaseWrite(at);
      }
    }
    await flushSnapshots();
  };
  const tapped = async (phone: Phone, isMark: boolean) => {
    queue.push({ phone, path: pendingWrites().at(-1)!, isMark });
    if (phone.online) await send(phone);
  };
  const connect = async (phone: Phone, online: boolean) => {
    phone.online = online;
    if (online) await send(phone);
    setSnapshotMetadata(FOLDER, { fromCache: !online });
    await flushSnapshots();
  };

  const step = async (now: Step) => {
    const phone = phones[now.phone];
    await take(phone);
    const shown = list.read("u1");
    switch (now.do) {
      case "add": {
        added += 1;
        had.add(`custom-${added}`);
        list.put("u1", exercise(added));
        return tapped(phone, false);
      }
      case "edit": {
        if (shown.length === 0) return;
        const item = shown[now.pick % shown.length];
        list.put("u1", { ...item, name: `${item.name} again` });
        return tapped(phone, false);
      }
      case "remove": {
        if (shown.length === 0) return;
        const { id } = shown[now.pick % shown.length];
        deleted.add(id);
        phone.deletedHere.add(id);
        list.remove("u1", id);
        return tapped(phone, true);
      }
      case "restart":
        forget();
        return open(phone);
      case "copyUp": {
        if (!phone.online) return;
        const waiting = JSON.parse(localStorage.getItem(PHONE_KEY) ?? "[]") as {
          id: string;
        }[];
        // Cut off by the network at one of them, or run to the end.
        if (now.stopAt !== null && now.stopAt < waiting.length)
          failNextFirestore("getDoc", {
            path: `${FOLDER}/${waiting[now.stopAt].id}`,
            code: "unavailable",
          });
        await list.copyUp("u1");
        return flushSnapshots();
      }
      default:
        return connect(phone, now.do === "online");
    }
  };

  /** What the phone in hand shows: never less than it has shown, but for
   *  what somebody deleted, and never what was deleted on it. */
  const expectKept = () => {
    const { seen, deletedHere } = inHand!;
    const shown = new Set(list.read("u1").map((ex) => ex.id));
    expect(
      [...seen].filter((id) => !deleted.has(id) && !shown.has(id))
    ).toEqual([]);
    expect([...deletedHere].filter((id) => shown.has(id))).toEqual([]);
    for (const id of shown) seen.add(id);
  };

  /** Both phones opened, online, with time to finish. */
  const settle = async (order: (0 | 1)[]) => {
    for (const phone of [...order, ...order]) {
      await step({ do: "online", phone });
      await step({ do: "copyUp", phone, stopAt: null });
    }
    const shown: CustomExercise[][] = [];
    for (const phone of [0, 1] as const) {
      await step({ do: "restart", phone });
      shown[phone] = list.read("u1");
    }
    forget();
    const account = allPaths()
      .filter((path) => !readDoc(path)!.deletedAt)
      .map((path) => path.slice(FOLDER.length + 1));
    return { shown, account, had, deleted };
  };
  return { step, settle, expectKept };
}

const phone = fc.constantFrom<0 | 1>(0, 1);
const pick = fc.nat({ max: 9 });
const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    do: fc.constantFrom("add" as const, "remove" as const, "edit" as const),
    phone,
    pick,
  }),
  fc.record({
    do: fc.constantFrom(
      "online" as const,
      "offline" as const,
      "restart" as const
    ),
    phone,
  }),
  fc.record({
    do: fc.constant("copyUp" as const),
    phone,
    stopAt: fc.option(fc.nat({ max: 3 })),
  })
);
/** What each phone had: its own, and some on both, as after one phone was
 *  set up from the other's backup. */
const kept = fc.uniqueArray(fc.integer({ min: 1, max: 6 }), { maxLength: 4 });

const check = <T>(property: fc.IAsyncProperty<T>) =>
  fc.assert(property, propertyOptions());

beforeEach(() => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterAll(() => {
  resetFirestore();
});

describe("two phones' lists in one account", () => {
  it("keep everything once, and nothing that was deleted", async () => {
    await check(
      fc.asyncProperty(
        fc.tuple(kept, kept),
        fc.array(step, { maxLength: 14 }),
        async (lists, steps) => {
          const phones = await twoPhones(lists);
          for (const now of steps) {
            await phones.step(now);
            phones.expectKept();
          }
          const { shown, account, had, deleted } = await phones.settle([0, 1]);
          const left = [...had].filter((id) => !deleted.has(id)).sort();
          expect(account.sort()).toEqual(left);
          expect(shown[0].map((ex) => ex.id).sort()).toEqual(left);
          expect(shown[1]).toEqual(shown[0]);
        }
      )
    );
  }, 60_000);

  it("come to the same whichever phone opens the app first", async () => {
    await check(
      fc.asyncProperty(fc.tuple(kept, kept), async (lists) => {
        const first = await (await twoPhones(lists)).settle([0, 1]);
        const second = await (await twoPhones(lists)).settle([1, 0]);
        expect(second.shown).toEqual(first.shown);
        expect(second.account).toEqual(first.account);
        expect(first.account).toHaveLength(new Set(lists.flat()).size);
      })
    );
  }, 60_000);
});
