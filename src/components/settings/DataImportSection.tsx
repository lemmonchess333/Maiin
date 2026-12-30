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
import type { ParsedJsonArchive } from "@/lib/jsonArchiveImport";
import BackupRestoreSheet from "./BackupRestoreSheet";
import RunImportSheet from "./RunImportSheet";
import { SettingsGroup, SettingsRow } from "./SettingsList";
import { AccountChangedError } from "@/lib/accountCall";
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
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { BodyWeightUnit } from "@/lib/weightUnits";

const MAX_CSV_BYTES = 10 * 1024 * 1024;
const MAX_WEIGHT_CSV_BYTES = 5 * 1024 * 1024;
const MAX_NUTRITION_CSV_BYTES = 10 * 1024 * 1024;
const MAX_ARCHIVE_JSON_BYTES = 25 * 1024 * 1024;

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
  const [preview, setPreview] = useState<{
    uid: string;
    archive: ParsedJsonArchive;
  } | null>(null);
  const [archiveStatus, setArchiveStatus] = useState<string | null>(null);
  /** Each run file of the last import and what came of it. */
  const [runResults, setRunResults] = useState<RunFileResult[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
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

  const handleCsvChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !user) return;

    if (file.size > MAX_CSV_BYTES) {
      toast.error("This file is too large to import.");
      return;
    }

    setCsvStatus("Importing…");
    try {
      const csvText = await file.text();
      const { WorkoutCsvImportError, importWorkoutsCsv } =
        await import("@/lib/workoutCsvImport");
      try {
        const result = await importWorkoutsCsv(user.uid, csvText, {
          weightKg,
          defaultWeightUnit: liftWeightUnit,
          onProgress: ({ written, total }) =>
            setCsvStatus(formatProgress("Importing", written, total)),
        });
        const unit = result.importedCount === 1 ? "workout" : "workouts";
        toast.success(`Imported ${result.importedCount} ${unit}`);
      } catch (err) {
        if (err instanceof WorkoutCsvImportError) {
          toast.error(err.message);
        } else {
          toast.error("Couldn’t import this CSV file. Try again.");
          logger.error(err);
        }
      }
    } catch (err) {
      toast.error("Couldn’t read this file. Try again.");
      logger.error(err);
    } finally {
      setCsvStatus(null);
    }
  };

  const handleWeightCsvChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !user) return;

    if (file.size > MAX_WEIGHT_CSV_BYTES) {
      toast.error("This file is too large to import.");
      return;
    }

    setWeightStatus("Importing…");
    try {
      const csvText = await file.text();
      const { BodyweightCsvImportError, importBodyweightCsv } =
        await import("@/lib/bodyweightCsvImport");
      try {
        const result = await importBodyweightCsv(user.uid, csvText, {
          defaultWeightUnit: bodyWeightUnit,
          onProgress: ({ written, total }) =>
            setWeightStatus(formatProgress("Importing", written, total)),
        });
        const unit = result.importedCount === 1 ? "weigh-in" : "weigh-ins";
        toast.success(`Imported ${result.importedCount} ${unit}`);
      } catch (err) {
        if (err instanceof BodyweightCsvImportError) {
          toast.error(err.message);
        } else {
          toast.error("Couldn’t import this CSV file. Try again.");
          logger.error(err);
        }
      }
    } catch (err) {
      toast.error("Couldn’t read this file. Try again.");
      logger.error(err);
    } finally {
      setWeightStatus(null);
    }
  };

  const handleNutritionCsvChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !user) return;

    if (file.size > MAX_NUTRITION_CSV_BYTES) {
      toast.error("This file is too large to import.");
      return;
    }

    setNutritionStatus("Importing…");
    try {
      const csvText = await file.text();
      const { NutritionCsvImportError, importNutritionCsv } =
        await import("@/lib/nutritionCsvImport");
      try {
        const result = await importNutritionCsv(user.uid, csvText, {
          onProgress: ({ written, total }) =>
            setNutritionStatus(formatProgress("Importing", written, total)),
        });
        const unit = result.importedCount === 1 ? "meal" : "meals";
        toast.success(`Imported ${result.importedCount} ${unit}`);
      } catch (err) {
        if (err instanceof NutritionCsvImportError) {
          toast.error(err.message);
        } else {
          toast.error("Couldn’t import this CSV file. Try again.");
          logger.error(err);
        }
      }
    } catch (err) {
      toast.error("Couldn’t read this file. Try again.");
      logger.error(err);
    } finally {
      setNutritionStatus(null);
    }
  };

  const handleArchiveJsonChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !user) return;

    if (file.size > MAX_ARCHIVE_JSON_BYTES) {
      toast.error("This backup file is too large to import.");
      return;
    }

    setArchiveStatus("Checking backup…");
    try {
      const jsonText = await file.text();
      const { JsonArchiveImportError, parseFullBackupJson } =
        await import("@/lib/jsonArchiveImport");
      try {
        const archive = parseFullBackupJson(jsonText, { weightKg });
        setPreview({ uid: user.uid, archive });
      } catch (err) {
        if (err instanceof JsonArchiveImportError) toast.error(err.message);
        else throw err;
      }
    } catch (err) {
      toast.error("Couldn’t read this file. Try again.");
      logger.error(err);
    } finally {
      setArchiveStatus(null);
    }
  };

  const restoreBackup = async (includeMeasurements: boolean) => {
    if (!preview || preview.uid !== user?.uid || archiveStatus) return;
    setPreview(null);
    setArchiveStatus("Restoring…");
    try {
      const { JsonArchiveImportError, restoreParsedBackup } =
        await import("@/lib/jsonArchiveImport");
      try {
        const { totalItems, existingMeasurements } = await restoreParsedBackup(
          preview.uid,
          preview.archive,
          {
            includeMeasurements,
            onProgress: ({ written, total }) =>
              setArchiveStatus(formatProgress("Restoring", written, total)),
          }
        );
        if (!totalItems) {
          toast.success("These measurements are already in your account.");
          return;
        }
        const unit = totalItems === 1 ? "record" : "records";
        const kept = existingMeasurements
          ? ". Kept your existing measurements."
          : "";
        toast.success(`Restored ${totalItems} ${unit} from backup${kept}`);
      } catch (err) {
        if (err instanceof JsonArchiveImportError) toast.error(err.message);
        else throw err;
      }
    } catch (err) {
      // The next account did not ask for this restore.
      if (err instanceof AccountChangedError) return;
      logger.error(err);
      toast.error("Couldn’t finish restoring this backup. Try again.");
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
          onChange={handleCsvChange}
        />
        <input
          ref={weightInputRef}
          type="file"
          data-import-kind="weight-csv"
          accept=".csv,text/csv,text/plain"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={handleWeightCsvChange}
        />
        <input
          ref={nutritionInputRef}
          type="file"
          data-import-kind="nutrition-csv"
          accept=".csv,text/csv,text/plain"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={handleNutritionCsvChange}
        />
        <input
          ref={archiveInputRef}
          type="file"
          data-import-kind="archive-json"
          accept=".json,application/json"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={handleArchiveJsonChange}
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
            archiveStatus ?? "Review a JSON backup before restoring it"
          }
          chevron={false}
          disabled={archiveStatus !== null || !user}
          onClick={() => archiveInputRef.current?.click()}
        />
      </SettingsGroup>
      {preview && preview.uid === user?.uid && (
        <BackupRestoreSheet
          archive={preview.archive}
          onClose={() => setPreview(null)}
          onRestore={restoreBackup}
        />
      )}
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
