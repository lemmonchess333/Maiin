import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountChangedError } from "@/lib/accountCall";
import { HEALTH_DATA_CONSENT_VERSION } from "@/lib/healthConsent";
import {
  commitMeasurement,
  MeasurementConflict,
  parseTape,
  readMeasurements,
  tapeDelta,
  type TapeValues,
} from "@/lib/bodyMeasurements";

import {
  allPaths,
  readDoc,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";

const store = vi.hoisted(() => ({ uid: "self" }));
vi.mock("@/lib/firebase", () => ({ auth: { currentUser: store }, db: {} }));
vi.mock("firebase/firestore");

const accepted = (cm: TapeValues) => ({ cm, agreed: true });
const account = "users/self";
const date = "2024-02-29";
const path = account + "/progressCheckins/tape-" + date;

describe("Private measurement check-ins", () => {
  beforeEach(() => {
    store.uid = "self";
    resetFirestore();
    seedFirestore({
      [account]: {
        healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
      },
    });
  });
  it("reads real readings only, preserving legacy photo check-ins", async () => {
    const photo = account + "/progressCheckins/legacy";
    seedFirestore({ [photo]: { photoIds: { front: "p01" } } });
    const tape = await commitMeasurement(
      "self",
      date,
      null,
      accepted({
        Chest: 101.5,
        Waist: 85,
      })
    );
    seedFirestore({
      ["users/other/progressCheckins/tape-" + date]: { ...readDoc(path) },
    });
    expect(await readMeasurements("self")).toEqual([tape]);
    expect(readDoc(path)).toMatchObject({
      measurementConsentVersion: 1,
      agreedAt: expect.anything(),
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
    expect(readDoc(photo)).toEqual({ photoIds: { front: "p01" } });
    expect(allPaths()).toHaveLength(3);
  });
  it("requires a current health agreement and the original account", async () => {
    await expect(
      commitMeasurement("self", date, null, {
        cm: { Hips: 100 },
        agreed: false,
      })
    ).rejects.toThrow();
    expect(readDoc(path)).toBeUndefined();
    store.uid = "other";
    await expect(
      commitMeasurement("self", date, null, accepted({ Hips: 100 }))
    ).rejects.toThrow();
    store.uid = "self";
    seedFirestore({ [account]: {} });
    await expect(
      commitMeasurement("self", date, null, accepted({ Hips: 100 }))
    ).rejects.toThrow();
    expect(readDoc(path)).toBeUndefined();
  });
  it("answers only the account that asked, once another has signed in", async () => {
    // Signed in as someone else while the save was on its way.
    const saving = commitMeasurement(
      "self",
      date,
      null,
      accepted({ Hips: 100 })
    );
    queueMicrotask(() => {
      store.uid = "other";
    });
    await expect(saving).rejects.toBeInstanceOf(AccountChangedError);
    expect(
      readDoc("users/other/progressCheckins/tape-" + date)
    ).toBeUndefined();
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
    seedFirestore({ [path]: { photoIds: { front: "f" } } });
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
