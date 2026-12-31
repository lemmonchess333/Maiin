import {
  collection,
  doc,
  getDocsFromServer,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { assertAccount } from "@/lib/accountCall";
import { decimalPoint } from "@/lib/decimalText";
import { db } from "@/lib/firebase";
import { hasCurrentHealthConsent } from "@/lib/healthConsent";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";

export const sites = ["Chest", "Waist", "Hips"] as const;
export type Site = (typeof sites)[number];
export type TapeUnit = "cm" | "in";
export type TapeValues = Partial<Record<Site, number>>;
export type Measurement = { date: string; cm: TapeValues; revision: string };

// These are optional, private check-ins. The existing owner rules and account
// deletion sweep apply. Neither photo slots nor weigh-ins are written here.
const kind = "tape-v1";
const measurementConsentVersion = 1;
const key = (date: string) => `tape-${date}`;

/** A real day, written as one. */
export function isTapeDay(date: unknown): date is string {
  return (
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    localDateString(parseLocalDate(date)) === date
  );
}

const factor = (unit: TapeUnit) => (unit === "in" ? 2.54 : 1);
const valid = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 500;

export function tapeText(cm: number | undefined, unit: TapeUnit) {
  return cm === undefined
    ? ""
    : String(Math.round((cm / factor(unit)) * 10) / 10);
}

export function tapeDelta(
  before: number | undefined,
  after: number | undefined,
  unit: TapeUnit
) {
  if (before === undefined || after === undefined) return "—";
  const diff = Math.round(((after - before) / factor(unit)) * 10);
  return diff === 0 ? "0" : (diff > 0 ? "+" : "−") + Math.abs(diff) / 10;
}

export function parseTape(
  fields: Record<Site, string>,
  unit: TapeUnit,
  previous?: TapeValues
): TapeValues | null {
  const cm: TapeValues = {};
  for (const site of sites) {
    const field = decimalPoint(fields[site]);
    if (!field) continue;
    if (!/^\d{1,3}(\.\d)?$/.test(field)) return null;
    // Editing the waist in inches must not round someone’s recorded chest.
    const prev = previous?.[site];
    const n =
      prev !== undefined && field === tapeText(prev, unit)
        ? prev
        : Number(field) * factor(unit);
    if (!valid(n)) return null;
    cm[site] = n;
  }
  return Object.keys(cm).length > 0 ? cm : null;
}

// The archive uses the same units and bounds as an on-device entry. Never
// round-trip the revision, consent or anything else from a check-in document.
export function readTapeValues(cm: unknown): TapeValues | null {
  if (!cm || typeof cm !== "object" || Array.isArray(cm)) return null;
  const values: TapeValues = {};
  for (const site of sites) {
    if (!Object.hasOwn(cm, site)) continue;
    const n: unknown = (cm as Record<string, unknown>)[site];
    if (!valid(n)) return null;
    values[site] = n;
  }
  return Object.keys(values).length ? values : null;
}

function read(id: string, data: Record<string, unknown>): Measurement | null {
  const { date, revision, cm } = data;
  if (
    data.kind !== kind ||
    data.measurementConsentVersion !== measurementConsentVersion ||
    !isTapeDay(date) ||
    id !== key(date) ||
    typeof revision !== "string" ||
    !revision
  )
    return null;
  const values = readTapeValues(cm);
  return values ? { date, cm: values, revision } : null;
}

export async function readMeasurements(uid: string): Promise<Measurement[]> {
  const snap = await getDocsFromServer(
    query(
      collection(db, "users", uid, "progressCheckins"),
      where("kind", "==", kind)
    )
  );
  return snap.docs
    .flatMap((d) => read(d.id, d.data()) ?? [])
    .sort((a, b) => b.date.localeCompare(a.date));
}

export class MeasurementConflict extends Error {}

export async function commitMeasurement(
  uid: string,
  date: string,
  before: Measurement | null,
  change: { cm: TapeValues; agreed: boolean } | null
): Promise<Measurement | null> {
  if (
    !isTapeDay(date) ||
    (before && date !== before.date) ||
    (!before && date > localDateString())
  )
    throw new Error("Check the date.");
  if (change && !change.agreed)
    throw new Error("Review the measurement agreement.");
  const next =
    change &&
    read(key(date), {
      kind,
      date,
      cm: change.cm,
      revision: crypto.randomUUID(),
      measurementConsentVersion,
    });
  if ((change && !next) || (!before && !next))
    throw new Error("Check the measurements.");
  const ref = doc(db, "users", uid, "progressCheckins", key(date));
  const saved = await runTransaction(db, async (tx) => {
    assertAccount(uid);
    const row = await tx.get(ref);
    const current = row.exists() ? read(row.id, row.data()) : null;
    // Never replace a legacy document, or a more recent edit from another phone.
    if ((row.exists() && !current) || current?.revision !== before?.revision)
      throw new MeasurementConflict();
    if (next) {
      const account = await tx.get(doc(db, "users", uid));
      if (!hasCurrentHealthConsent(account.data()?.healthDataConsent))
        throw new Error("Review your agreement.");
      tx.set(ref, {
        kind,
        ...next,
        measurementConsentVersion,
        agreedAt: serverTimestamp(),
      });
    } else {
      tx.delete(ref);
    }
    return next;
  });
  // Saved or not, the answer belongs to the account that asked.
  assertAccount(uid, true);
  return saved;
}
