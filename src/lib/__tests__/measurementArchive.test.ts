// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountChangedError } from "@/lib/accountCall";
import { HEALTH_DATA_CONSENT_VERSION } from "@/lib/healthConsent";
import { commitMeasurement, readMeasurements } from "@/lib/bodyMeasurements";
import { exportAllDataJSON } from "@/lib/export";
import {
  importFullBackupJson,
  parseFullBackupJson,
} from "@/lib/jsonArchiveImport";
import {
  readDoc,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";

const session = vi.hoisted(() => ({ uid: "self" }));
vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: session },
  db: {},
}));
vi.mock("firebase/firestore");

const account = "users/self";
const date = "2024-02-29";
const cm = { Chest: 98, Waist: 31.7 * 2.54, Hips: 101 };
const path = account + "/progressCheckins/tape-" + date;
const includeMeasurements = true;
const archive = JSON.stringify({
  schemaVersion: 1,
  measurements: [{ date, cm }],
});

describe("Private measurement backup", () => {
  beforeEach(() => {
    resetFirestore();
    seedFirestore({
      [account]: {
        healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
      },
    });
  });

  it("round-trips exact measurements only by request, with fresh consent and revision", async () => {
    const saved = await commitMeasurement("self", date, null, {
      cm,
      agreed: true,
    });
    seedFirestore({
      [account + "/progressCheckins/photo"]: { photoIds: { front: "private" } },
    });
    expect(JSON.parse(await exportAllDataJSON("self"))).not.toHaveProperty(
      "measurements"
    );
    const json = await exportAllDataJSON("self", { includeMeasurements });
    expect(JSON.parse(json).measurements).toEqual([{ date, cm }]);
    await commitMeasurement("self", date, saved, null);
    expect((await importFullBackupJson("self", json)).totalItems).toBe(0);
    expect(await readMeasurements("self")).toEqual([]);
    const summary = await importFullBackupJson("self", json, {
      includeMeasurements,
    });
    expect(summary.totalItems).toBe(1);
    expect(await readMeasurements("self")).toEqual([
      { date, cm, revision: expect.any(String) },
    ]);
    expect(readDoc(path)?.revision).not.toBe(saved?.revision);
    expect(readDoc(path)?.agreedAt).toBeDefined();
  });

  it("protects an existing day including edits since the backup was taken", async () => {
    await commitMeasurement("self", date, null, {
      cm: { Waist: 87 },
      agreed: true,
    });
    const original = readDoc(path);
    const result = await importFullBackupJson("self", archive, {
      includeMeasurements,
    });
    expect(result).toMatchObject({ totalItems: 0, existingMeasurements: 1 });
    expect(readDoc(path)).toEqual(original);
  });

  it("requires current health consent even if the file says it was granted", async () => {
    seedFirestore({ [account]: {} });
    await expect(
      importFullBackupJson("self", archive, { includeMeasurements })
    ).rejects.toMatchObject({ code: "MEASUREMENTS_FAILED" });
    expect(readDoc(path)).toBeUndefined();
  });

  it("stops when another account signs in, before anything else is written", async () => {
    session.uid = "other";
    await expect(
      importFullBackupJson("self", archive, { includeMeasurements })
    ).rejects.toBeInstanceOf(AccountChangedError);
    session.uid = "self";
    expect(readDoc(path)).toBeUndefined();
  });

  it("filters future dates, malformed check-ins, unknown fields and repeated days", () => {
    const preview = parseFullBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        measurements: [
          { date: "2024-02-30", cm },
          { date: "2024-03-01", cm },
          { date, cm: { Chest: 501 } },
          { date, cm: { Waist: "80" } },
          { date, cm: { Hips: 0 } },
          { date, cm: { Hips: 100 } },
          { date, cm: { ...cm, Unknown: 60 }, agreed: true },
        ],
      }),
      { todayKey: date }
    );
    expect(preview.measurements).toEqual([{ date, cm }]);
    expect(preview.skippedMeasurements).toBe(6);
    expect(preview.totalItems).toBe(1);
  });
});
