import {
  BodyWeightIcon,
  FoodIcon,
  LiftIcon,
  RunIcon,
} from "@/components/icons/TroposIcons";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileJson } from "lucide-react";
import type { User } from "firebase/auth";
import { ChoiceSheet } from "@/components/ui/ChoiceSheet";
import BackupRestoreSheet from "./BackupRestoreSheet";
import RunImportSheet from "./RunImportSheet";
import { SettingsGroup, SettingsRow } from "./SettingsList";
import { AccountChangedError } from "@/lib/accountCall";
import { parseLocalDate } from "@/lib/dateHelpers";
import { haptic } from "@/lib/haptic";
import {
  importedRunsPath,
  importOneRunFile,
  MAX_RUN_FILE_BYTES,
  tallyRunFiles,
  type RunFileResult,
} from "@/lib/runFileImport";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import type { BulkImportProgress } from "@/lib/bulkImportWrite";
import {
  ImportError,
  importMessage,
  MEALS,
  restoreMessage,
  UnclearDateOrderError,
  WEIGH_INS,
  WORKOUTS,
  type DateOrder,
} from "@/lib/importResult";
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { ParsedBackup } from "@/lib/jsonArchiveImport";
import type { BodyWeightUnit } from "@/lib/weightUnits";
import { formatDayMonthYearLong } from "@/utils/formatters";

const MAX_CSV_BYTES = 10 * 1024 * 1024;
const MAX_WEIGHT_CSV_BYTES = 5 * 1024 * 1024;
const MAX_NUTRITION_CSV_BYTES = 10 * 1024 * 1024;
/** As `MAX_BACKUP_BYTES`, which loads with the restore. */
const MAX_ARCHIVE_JSON_BYTES = 150 * 1024 * 1024;

/** A file whose dates could be read either way, waiting for the answer. */
interface DateQuestion {
  written: string;
  readings: Record<DateOrder, string>;
  answer: (order: DateOrder) => void;
}

interface ImportToast {
  title: string;
  description?: string;
}

/** One kind of file: how it is read, and the words around it. */
interface FileImport {
  verb: "Importing" | "Checking";
  maxBytes: number;
  tooLarge: string;
  failed: string;
  setStatus: (status: string | null) => void;
  /** Reads the file's text into the account, and answers with the toast to
   *  end on, or with none where there is a question to put first. */
  add: (
    uid: string,
    text: string,
    options: {
      dateOrder?: DateOrder;
      onProgress: (progress: BulkImportProgress) => void;
    }
  ) => Promise<ImportToast | null>;
}

interface DataImportSectionProps {
  user: User | null;
  distanceUnit?: DistanceUnit;
  liftWeightUnit?: "kg" | "lbs";
  bodyWeightUnit?: BodyWeightUnit;
  weightKg?: number;
  maxHeartRate?: number | null;
  age?: number;
}

export default function DataImportSection({
  user,
  distanceUnit = "km",
  liftWeightUnit = "kg",
  bodyWeightUnit = "kg",
  weightKg,
  maxHeartRate,
  age,
}: DataImportSectionProps) {
  const [gpxStatus, setGpxStatus] = useState<string | null>(null);
  const [csvStatus, setCsvStatus] = useState<string | null>(null);
  const [weightStatus, setWeightStatus] = useState<string | null>(null);
  const [nutritionStatus, setNutritionStatus] = useState<string | null>(null);
  const [archiveStatus, setArchiveStatus] = useState<string | null>(null);
  /** The backup that was picked, waiting to be restored by its account. */
  const [preview, setPreview] = useState<{
    uid: string;
    backup: ParsedBackup;
  } | null>(null);
  /** Each run file of the last import and what came of it. */
  const [runResults, setRunResults] = useState<RunFileResult[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** Kept once it is answered, so the sheet still reads as it slides away. */
  const [dateQuestion, setDateQuestion] = useState<DateQuestion | null>(null);
  const [askingDate, setAskingDate] = useState(false);
  const sheetOpenRef = useRef(false);
  /** This page is on screen. */
  const hereRef = useRef(false);
  useEffect(() => {
    sheetOpenRef.current = sheetOpen;
  }, [sheetOpen]);
  useEffect(() => {
    hereRef.current = true;
    return () => {
      hereRef.current = false;
    };
  }, []);
  const navigate = useNavigate();
  const gpxInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const weightInputRef = useRef<HTMLInputElement>(null);
  const nutritionInputRef = useRef<HTMLInputElement>(null);
  const archiveInputRef = useRef<HTMLInputElement>(null);

  const formatProgress = (
    verb: string,
    written: number,
    total: number
  ): string => (total > 0 ? `${verb} ${written}/${total}…` : `${verb}…`);

  const handleGpxChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(event.target.files ?? []);
    // Reset so picking the same file(s) again still fires onChange.
    event.target.value = "";
    if (files.length === 0 || !user) return;

    if (files.length === 1) {
      const [file] = files;
      if (file.size > MAX_RUN_FILE_BYTES) {
        toast.error("This file is too large to import.");
        return;
      }

      setGpxStatus("Importing…");
      try {
        const xml = await file.text();
        const [{ GpxImportError, importRunFile }, { distanceLabel2 }] =
          await Promise.all([
            import("@/lib/gpxImport"),
            import("@/lib/runLabels"),
          ]);
        try {
          const result = await importRunFile(user.uid, xml, {
            weightKg,
            maxHr: maxHeartRate ?? undefined,
            age,
          });
          toast.success(
            `Imported ${distanceLabel2(result.distance, distanceUnit)} run`
          );
        } catch (err) {
          if (err instanceof GpxImportError) {
            toast.error(err.message);
          } else {
            toast.error("Couldn’t import this run file. Try again.");
            logger.error(err);
          }
        }
      } catch (err) {
        toast.error("Couldn’t read this file. Try again.");
        logger.error(err);
      } finally {
        setGpxStatus(null);
      }
      return;
    }

    setSheetOpen(true);
    await importRuns(files.map((file) => ({ file, outcome: null })));
  };

  /** Reads every file with no answer yet, one after another: all of them
   *  the first time, and the ones worth another go after that. */
  const importRuns = async (start: RunFileResult[]) => {
    if (!user) return;
    let results = start;
    setRunResults(results);
    setGpxStatus(formatProgress("Importing", 0, results.length));
    try {
      for (let i = 0; i < results.length; i += 1) {
        if (results[i].outcome) continue;
        setGpxStatus(formatProgress("Importing", i + 1, results.length));
        const outcome = await importOneRunFile(user.uid, results[i].file, {
          weightKg,
          maxHr: maxHeartRate ?? undefined,
          age,
        });
        results = results.map((result, at) =>
          at === i ? { ...result, outcome } : result
        );
        setRunResults(results);
      }
    } finally {
      setGpxStatus(null);
    }
    const { added, left } = tallyRunFiles(results);
    if (hereRef.current && sheetOpenRef.current) {
      haptic(added > 0 ? "success" : "warning");
      return;
    }
    /* The sheet was put away, or the page left, while the files were being
       read: say how it went, with the way back to which and why. */
    const action =
      hereRef.current && left.length > 0
        ? { label: "Details", onClick: () => setSheetOpen(true) }
        : undefined;
    if (added === 0)
      toast.error("Couldn’t import any of these run files.", { action });
    else
      toast.success(
        `Imported ${added} ${added === 1 ? "run" : "runs"}${left.length > 0 ? ` (${left.length} skipped)` : ""}`,
        { action }
      );
  };

  const sayDone = ({ title, description }: ImportToast) => {
    // More to read than "Imported 42 meals", so longer to read it in.
    if (description) toast.success(title, { description, duration: 10_000 });
    else toast.success(title);
  };

  const sayFailed = (kind: FileImport, err: unknown) => {
    // The next account did not ask for this one's file.
    if (err instanceof AccountChangedError) return;
    if (err instanceof ImportError) {
      // Says why, a sentence a reason, so it is up as long as a result.
      toast.error(err.message, { duration: 10_000 });
    } else {
      toast.error(kind.failed);
      logger.error(err);
    }
  };

  const readFile = async (
    file: File,
    kind: FileImport,
    dateOrder?: DateOrder
  ) => {
    if (!user) return;
    if (file.size > kind.maxBytes) {
      toast.error(kind.tooLarge);
      return;
    }

    kind.setStatus(`${kind.verb}…`);
    try {
      const text = await file.text();
      try {
        const done = await kind.add(user.uid, text, {
          ...(dateOrder ? { dateOrder } : {}),
          onProgress: ({ written, total }) =>
            kind.setStatus(formatProgress(kind.verb, written, total)),
        });
        if (done) sayDone(done);
      } catch (err) {
        if (err instanceof UnclearDateOrderError) {
          setDateQuestion({
            written: err.written,
            readings: err.readings,
            answer: (order) => void readFile(file, kind, order),
          });
          setAskingDate(true);
        } else sayFailed(kind, err);
      }
    } catch (err) {
      toast.error("Couldn’t read this file. Try again.");
      logger.error(err);
    } finally {
      kind.setStatus(null);
    }
  };

  const onPick =
    (kind: FileImport) => (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void readFile(file, kind);
    };

  const csv = {
    verb: "Importing",
    tooLarge: "This file is too large to import.",
    failed: "Couldn’t import this CSV file. Try again.",
  } as const;

  const workoutCsv: FileImport = {
    ...csv,
    maxBytes: MAX_CSV_BYTES,
    setStatus: setCsvStatus,
    add: async (uid, text, options) => {
      const { importWorkoutsCsv } = await import("@/lib/workoutCsvImport");
      return importMessage(
        WORKOUTS,
        await importWorkoutsCsv(uid, text, {
          ...options,
          weightKg,
          defaultWeightUnit: liftWeightUnit,
        })
      );
    },
  };

  const weightCsv: FileImport = {
    ...csv,
    maxBytes: MAX_WEIGHT_CSV_BYTES,
    setStatus: setWeightStatus,
    add: async (uid, text, options) => {
      const { importBodyweightCsv } = await import("@/lib/bodyweightCsvImport");
      return importMessage(
        WEIGH_INS,
        await importBodyweightCsv(uid, text, {
          ...options,
          defaultWeightUnit: bodyWeightUnit,
        })
      );
    },
  };

  const nutritionCsv: FileImport = {
    ...csv,
    maxBytes: MAX_NUTRITION_CSV_BYTES,
    setStatus: setNutritionStatus,
    add: async (uid, text, options) => {
      const { importNutritionCsv } = await import("@/lib/nutritionCsvImport");
      return importMessage(MEALS, await importNutritionCsv(uid, text, options));
    },
  };

  const backup: FileImport = {
    verb: "Checking",
    tooLarge: "This backup file is too large to import.",
    failed: "Couldn’t restore this backup file. Try again.",
    maxBytes: MAX_ARCHIVE_JSON_BYTES,
    setStatus: setArchiveStatus,
    add: async (uid, text) => {
      const { parseBackupJson } = await import("@/lib/jsonArchiveImport");
      setPreview({ uid, backup: parseBackupJson(text) });
      return null;
    },
  };

  const restore = async (includeMeasurements: boolean) => {
    if (!preview || preview.uid !== user?.uid) return;
    setPreview(null);
    setArchiveStatus("Restoring…");
    try {
      const { restoreBackup } = await import("@/lib/jsonArchiveImport");
      sayDone(
        restoreMessage(
          await restoreBackup(preview.uid, preview.backup, {
            includeMeasurements,
            onProgress: ({ written, total }) =>
              setArchiveStatus(formatProgress("Restoring", written, total)),
          })
        )
      );
    } catch (err) {
      sayFailed(backup, err);
    } finally {
      setArchiveStatus(null);
    }
  };

  return (
    <>
      <SettingsGroup title="Import">
        <input
          ref={gpxInputRef}
          type="file"
          multiple
          data-import-kind="gpx"
          accept=".gpx,.tcx,application/gpx+xml,application/vnd.garmin.tcx+xml,application/xml,text/xml"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={handleGpxChange}
        />
        <input
          ref={csvInputRef}
          type="file"
          data-import-kind="workout-csv"
          accept=".csv,text/csv,text/plain"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={onPick(workoutCsv)}
        />
        <input
          ref={weightInputRef}
          type="file"
          data-import-kind="weight-csv"
          accept=".csv,text/csv,text/plain"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={onPick(weightCsv)}
        />
        <input
          ref={nutritionInputRef}
          type="file"
          data-import-kind="nutrition-csv"
          accept=".csv,text/csv,text/plain"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={onPick(nutritionCsv)}
        />
        <input
          ref={archiveInputRef}
          type="file"
          data-import-kind="archive-json"
          accept=".json,application/json"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={onPick(backup)}
        />
        <SettingsRow
          icon={RunIcon}
          tone="running"
          label="Runs"
          description={
            gpxStatus ??
            "GPX or TCX files from Strava, Garmin, Coros or other apps"
          }
          chevron={false}
          disabled={gpxStatus !== null || !user}
          onClick={() => gpxInputRef.current?.click()}
        />
        <SettingsRow
          icon={LiftIcon}
          tone="lifting"
          label="Workouts"
          description={csvStatus ?? "CSV from Hevy, Strong or Tropos"}
          chevron={false}
          disabled={csvStatus !== null || !user}
          onClick={() => csvInputRef.current?.click()}
        />
        <SettingsRow
          icon={BodyWeightIcon}
          tone="body"
          label="Weight"
          description={
            weightStatus ?? "CSV from Happy Scale, Withings, Renpho or Tropos"
          }
          chevron={false}
          disabled={weightStatus !== null || !user}
          onClick={() => weightInputRef.current?.click()}
        />
        <SettingsRow
          icon={FoodIcon}
          tone="nutrition"
          label="Food"
          description={
            nutritionStatus ??
            "CSV from MyFitnessPal, Cronometer, Lose It! or Tropos"
          }
          chevron={false}
          disabled={nutritionStatus !== null || !user}
          onClick={() => nutritionInputRef.current?.click()}
        />
        <SettingsRow
          icon={FileJson}
          label="Tropos backup"
          description={
            archiveStatus ??
            "JSON exported from Tropos. Adds only what isn’t here already"
          }
          chevron={false}
          disabled={archiveStatus !== null || !user}
          onClick={() => archiveInputRef.current?.click()}
        />
      </SettingsGroup>
      {preview && preview.uid === user?.uid && (
        <BackupRestoreSheet
          backup={preview.backup}
          onClose={() => setPreview(null)}
          onRestore={(includeMeasurements) => void restore(includeMeasurements)}
        />
      )}
      <ChoiceSheet
        open={askingDate}
        onClose={() => setAskingDate(false)}
        title="Which day is this?"
        description={
          dateQuestion
            ? `The file has the date ${dateQuestion.written}. Pick what it means and the rest are read the same way.`
            : undefined
        }
        choices={(["dmy", "mdy"] as const).map((order) => ({
          id: order,
          label: dateQuestion
            ? formatDayMonthYearLong(
                parseLocalDate(dateQuestion.readings[order])
              )
            : "",
          variant: "secondary" as const,
          onSelect: async () => dateQuestion?.answer(order),
        }))}
        logTag="importDates"
      />
      <RunImportSheet
        open={sheetOpen}
        results={runResults}
        importing={gpxStatus !== null}
        onClose={() => setSheetOpen(false)}
        onSeeRuns={() => {
          setSheetOpen(false);
          const path = importedRunsPath(runResults);
          if (path) navigate(path);
        }}
        onChooseFiles={() => {
          setSheetOpen(false);
          gpxInputRef.current?.click();
        }}
        onTryAgain={() =>
          void importRuns(
            runResults.map((result) =>
              result.outcome?.state === "skipped" && result.outcome.again
                ? { ...result, outcome: null }
                : result
            )
          )
        }
      />
    </>
  );
}
