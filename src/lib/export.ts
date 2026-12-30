import { readMeasurements } from "@/lib/bodyMeasurements";
import {
  collection,
  query,
  orderBy,
  getDocs,
  type DocumentData,
} from "firebase/firestore";
import {
  BACKUP_KINDS,
  BACKUP_VERSION,
  toBackupValue,
} from "@/lib/backupFormat";
import { accountDocs } from "@/lib/importExisting";
import { isActiveMealDoc } from "@/lib/mealTotals";
import { db } from "@/lib/firebase";
import { fetchSavedWorkouts } from "@/lib/savedWorkouts";
import { fetchSavedRuns } from "@/lib/savedRuns";
import { workoutCircuit } from "@/features/circuit/savedCircuit";

/** CSV quoting protects cell boundaries; an apostrophe also keeps untrusted
 * formula prefixes as text when the export is opened in a spreadsheet. */
function csvCell(value: unknown, alwaysQuote = false): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  let text = String(value ?? "");
  const formula =
    /^[\s\p{Cc}]*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/u.test(text);
  if (formula) text = "'" + text;
  return alwaysQuote || formula || /[",\r\n]/u.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text;
}

export async function exportWorkoutsCSV(uid: string): Promise<string> {
  // Every saved workout, including one finished on this phone and not yet
  // synced: it is the user's data from the moment they finished it.
  const workouts = await fetchSavedWorkouts(uid, { all: true });

  const rows = ["Date,Exercise,Set,Weight (kg),Reps,Type,RPE"];

  // Older workouts named an exercise `name` and a set's load `weight`.
  type ExportedExercise = {
    exerciseName?: string;
    name?: string;
    sets?: {
      weightKg?: number;
      weight?: number;
      reps?: number;
      type?: string;
      rpe?: number;
    }[];
  };
  for (const w of workouts) {
    // A circuit (Circ1) has no sets, and is one session: one row, its
    // name, the rounds done under Set and the session's seconds under
    // Reps, as a timed hold's seconds are.
    const circuit = workoutCircuit(w);
    if (circuit) {
      rows.push(
        [
          csvCell(w.date),
          csvCell(circuit.name, true),
          csvCell(circuit.roundsDone),
          csvCell(0),
          csvCell(circuit.activeSeconds),
          csvCell("circuit"),
          csvCell(""),
        ].join(",")
      );
      continue;
    }
    for (const ex of w.exercises as unknown as ExportedExercise[]) {
      if (!Array.isArray(ex.sets)) continue;
      ex.sets.forEach((set, i) => {
        const rpeCell =
          typeof set.rpe === "number" && Number.isFinite(set.rpe)
            ? set.rpe
            : "";
        rows.push(
          [
            csvCell(w.date),
            csvCell(ex.exerciseName || ex.name || "", true),
            csvCell(i + 1),
            csvCell(set.weightKg ?? set.weight ?? 0),
            csvCell(set.reps ?? 0),
            csvCell(set.type || "working"),
            csvCell(rpeCell),
          ].join(",")
        );
      });
    }
  }

  return rows.join("\n");
}

export async function exportRunsCSV(uid: string): Promise<string> {
  const runs = await fetchSavedRuns(uid, { all: true });
  const rows = [
    "Date,Type,Distance (km),Duration (s),Avg pace (s/km),Elevation gain (m),Calories,Place,Effort",
  ];

  for (const run of runs) {
    if (run.isInvalid && !run.savedAnyway) continue;
    const distanceKm = Math.round((run.distance / 1000) * 100) / 100;
    rows.push(
      [
        csvCell(run.day),
        csvCell(run.activityType || run.type || "run"),
        csvCell(distanceKm),
        csvCell(Math.round(run.duration)),
        csvCell(Math.round(run.avgPace)),
        csvCell(Math.round(run.elevationGain)),
        csvCell(Math.round(run.calories)),
        csvCell(run.place ?? ""),
        csvCell(run.relativeEffort ?? ""),
      ].join(",")
    );
  }

  return rows.join("\n");
}

export async function exportMealsCSV(uid: string): Promise<string> {
  const mealsRef = collection(db, "users", uid, "meals");
  const q = query(mealsRef, orderBy("createdAt", "desc"));
  const snap = await getDocs(q);

  const rows = ["Date,Meal,Calories,Protein (g),Carbs (g),Fat (g)"];

  snap.docs.forEach((docSnap) => {
    const m = docSnap.data();
    // Soft-deleted meals (Recently Deleted, kept 30 days) are not part of
    // the diary the totals, review and scoring show — the export must not
    // say otherwise.
    if (!isActiveMealDoc(m)) return;
    const date =
      m.date || (m.createdAt?.toDate?.()?.toISOString?.()?.split("T")[0] ?? "");
    rows.push(
      [
        csvCell(date),
        csvCell(m.foodName || m.name || "", true),
        csvCell(m.totalCalories ?? m.calories ?? 0),
        csvCell(m.totalProtein ?? m.protein ?? 0),
        csvCell(m.totalCarbs ?? m.carbs ?? 0),
        csvCell(m.totalFat ?? m.fat ?? 0),
      ].join(",")
    );
  });

  return rows.join("\n");
}

export async function exportBodyweightCSV(uid: string): Promise<string> {
  const logsRef = collection(db, "users", uid, "bodyweightLogs");
  const q = query(logsRef, orderBy("date", "desc"));
  const snap = await getDocs(q);

  const rows = ["Date,Weight (kg)"];
  snap.docs.forEach((docSnap) => {
    const d = docSnap.data();
    rows.push([csvCell(d.date), csvCell(d.weight)].join(","));
  });

  return rows.join("\n");
}

/**
 * The Tropos backup: every record of `BACKUP_KINDS`, whole, with the id it
 * is saved under, for `importBackupJson` to put back. Read from the server,
 * so it is all of them or nothing, never the ones this phone happens to
 * hold. Tape measurements are in it only when the person asks for them,
 * and as days and figures alone: the agreement to keep them is given again
 * by whoever restores the file.
 */
export async function exportBackupJson(
  uid: string,
  { includeMeasurements = false }: { includeMeasurements?: boolean } = {}
): Promise<string> {
  const measurements = includeMeasurements
    ? (await readMeasurements(uid)).map(({ date, cm }) => ({ date, cm }))
    : undefined;
  const kinds = await Promise.all(
    BACKUP_KINDS.map(async (kind) => {
      const docs = await accountDocs(uid, kind.collection);
      const records = [...docs].flatMap(([id, data]) => {
        if (kind.removed?.(data)) return [];
        const packed = kind.pack?.(data, uid) ?? data;
        const kept = Object.entries(packed).filter(
          ([field]) => field !== "id" && !kind.drops?.includes(field)
        );
        return [
          { id, ...(toBackupValue(Object.fromEntries(kept)) as DocumentData) },
        ];
      });
      return [kind.collection, records] as const;
    })
  );
  return JSON.stringify({
    schemaVersion: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    ...Object.fromEntries(kinds),
    ...(measurements && { measurements }),
  });
}

/**
 * An export as a CSV file, for shareFile to hand over: the share sheet on
 * the iPhone (Save to Files, Mail…), a download on the web. This was a
 * blob `<a download>` everywhere, which WKWebView drops without a word,
 * so on iPhone nothing was saved while the app said "exported".
 */
export function csvFile(content: string, filename: string): File {
  return new File([content], filename, { type: "text/csv" });
}

/** The backup as a JSON file, for shareFile to hand over. */
export function jsonFile(content: string, filename: string): File {
  return new File([content], filename, { type: "application/json" });
}
