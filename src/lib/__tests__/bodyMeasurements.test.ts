import { beforeEach, describe, expect, it, vi } from "vitest";
import { HEALTH_DATA_CONSENT_VERSION } from "@/lib/healthConsent";
import {
  commitMeasurement,
  MeasurementConflict,
  parseTape,
  readMeasurements,
  tapeDelta,
  type TapeValues,
} from "@/lib/bodyMeasurements";

const store = vi.hoisted(() => ({
  uid: "self",
  data: new Map<string, Record<string, unknown>>(),
  ref: (...args: string[]) => args.join("/"),
  doc(path: string, data?: Record<string, unknown>) {
    return {
      id: path.split("/").at(-1),
      data: () => data,
      exists: () => !!data,
    };
  },
}));
vi.mock("@/lib/firebase", () => ({ auth: { currentUser: store }, db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, ...args: string[]) => store.ref(...args),
  doc: (_: unknown, ...args: string[]) => store.ref(...args),
  query: (path: string) => path,
  where: vi.fn(),
  getDocsFromServer: async (path: string) => ({
    docs: [...store.data.entries()]
      .filter(([id]) => id.startsWith(path + "/"))
      .map(([id, row]) => store.doc(id, row)),
  }),
  serverTimestamp: () => 123,
  runTransaction: (_: unknown, action: (tx: unknown) => unknown) =>
    action({
      get: async (path: string) => store.doc(path, store.data.get(path)),
      set: (path: string, data: Record<string, unknown>) =>
        store.data.set(path, data),
      delete: (path: string) => store.data.delete(path),
    }),
}));

const accepted = (cm: TapeValues) => ({ cm, agreed: true });
const account = "users/self";
const date = "2024-02-29";
const path = account + "/progressCheckins/tape-" + date;

describe("Private measurement check-ins", () => {
  beforeEach(() => {
    store.uid = "self";
    store.data.clear();
    store.data.set(account, {
      healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
    });
  });
  it("reads real readings only, preserving legacy photo check-ins", async () => {
    const photo = account + "/progressCheckins/legacy";
    store.data.set(photo, { photoIds: { front: "p01" } });
    const tape = await commitMeasurement(
      "self",
      date,
      null,
      accepted({
        Chest: 101.5,
        Waist: 85,
      })
    );
    store.data.set("users/other/progressCheckins/tape-" + date, {
      ...store.data.get(path),
    });
    expect(await readMeasurements("self")).toEqual([tape]);
    expect(store.data.get(path)).toMatchObject({
      measurementConsentVersion: 1,
      agreedAt: 123,
    });
    const edited = await commitMeasurement(
      "self",
      date,
      tape,
      accepted({ Waist: 84.5 })
    );
    expect(edited?.cm).toEqual({ Waist: 84.5 });
    await commitMeasurement("self", date, edited, null);
    expect(await readMeasurements("self")).toEqual([]);
    expect(store.data.get(photo)).toEqual({ photoIds: { front: "p01" } });
    expect(store.data.size).toBe(3);
  });
  it("requires a current health agreement and the original account", async () => {
    await expect(
      commitMeasurement("self", date, null, {
        cm: { Hips: 100 },
        agreed: false,
      })
    ).rejects.toThrow();
    expect(store.data.has(path)).toBe(false);
    store.uid = "other";
    await expect(
      commitMeasurement("self", date, null, accepted({ Hips: 100 }))
    ).rejects.toThrow();
    store.uid = "self";
    store.data.set(account, {});
    await expect(
      commitMeasurement("self", date, null, accepted({ Hips: 100 }))
    ).rejects.toThrow();
    expect(store.data.has(path)).toBe(false);
  });
  it("does not overwrite another edit or a legacy record", async () => {
    const first = await commitMeasurement(
      "self",
      date,
      null,
      accepted({ Hips: 100 })
    );
    await commitMeasurement("self", date, first, accepted({ Hips: 101 }));
    await expect(
      commitMeasurement("self", date, first, null)
    ).rejects.toBeInstanceOf(MeasurementConflict);
    await expect(
      commitMeasurement("self", date, null, accepted({ Hips: 103 }))
    ).rejects.toBeInstanceOf(MeasurementConflict);
    store.data.set(path, { photoIds: { front: "f" } });
    await expect(
      commitMeasurement("self", date, null, accepted({ Chest: 104 }))
    ).rejects.toBeInstanceOf(MeasurementConflict);
    expect(await readMeasurements("self")).toEqual([]);
  });
  it("rejects blank, invalid or future entries", async () => {
    for (const invalid of ["2023-02-29", "9999-12-31", "2025-01"]) {
      await expect(
        commitMeasurement("self", invalid, null, accepted({ Waist: 84 }))
      ).rejects.toThrow();
    }
    await expect(
      commitMeasurement("self", date, null, accepted({}))
    ).rejects.toThrow();
    await expect(
      commitMeasurement("self", date, null, accepted({ Chest: Infinity }))
    ).rejects.toThrow();
    expect(parseTape({ Chest: "", Waist: "", Hips: "" }, "cm")).toBeNull();
    expect(parseTape({ Chest: "0", Waist: "", Hips: "" }, "cm")).toBeNull();
  });
  it("accepts decimal commas and preserves untouched measurements when using inches", () => {
    expect(parseTape({ Chest: "101,5", Waist: "", Hips: "" }, "cm")).toEqual({
      Chest: 101.5,
    });
    const edited = parseTape({ Chest: "40", Waist: "33.5", Hips: "" }, "in", {
      Chest: 101.5,
    });
    expect(edited?.Chest).toBe(101.5);
    expect(edited?.Waist).toBeCloseTo(85.09);
    expect(tapeDelta(85, 84.5, "cm")).toBe("−0.5");
    expect(tapeDelta(85, 85, "in")).toBe("0");
    expect(tapeDelta(85, undefined, "in")).toBe("—");
  });
});
