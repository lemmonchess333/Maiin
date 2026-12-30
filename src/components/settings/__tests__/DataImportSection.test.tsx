import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";

const mocks = vi.hoisted(() => ({
  importRunFile: vi.fn(),
  importWorkoutsCsv: vi.fn(),
  importBodyweightCsv: vi.fn(),
  importNutritionCsv: vi.fn(),
  restoreBackup: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

vi.mock("@/lib/gpxImport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/gpxImport")>();
  return {
    ...actual,
    importRunFile: (...args: unknown[]) => mocks.importRunFile(...args),
  };
});

vi.mock("@/lib/workoutCsvImport", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/workoutCsvImport")>();
  return {
    ...actual,
    importWorkoutsCsv: (...args: unknown[]) => mocks.importWorkoutsCsv(...args),
  };
});

vi.mock("@/lib/bodyweightCsvImport", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/bodyweightCsvImport")>();
  return {
    ...actual,
    importBodyweightCsv: (...args: unknown[]) =>
      mocks.importBodyweightCsv(...args),
  };
});

vi.mock("@/lib/nutritionCsvImport", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/nutritionCsvImport")>();
  return {
    ...actual,
    importNutritionCsv: (...args: unknown[]) =>
      mocks.importNutritionCsv(...args),
  };
});

vi.mock("@/lib/jsonArchiveImport", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/jsonArchiveImport")>();
  return {
    ...actual,
    restoreBackup: (...args: unknown[]) => mocks.restoreBackup(...args),
  };
});

vi.mock("@/lib/toast", () => ({
  toast: {
    success: (...args: unknown[]) => mocks.toastSuccess(...args),
    error: (...args: unknown[]) => mocks.toastError(...args),
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

import { GpxImportError } from "@/lib/gpxImport";
import { WorkoutCsvImportError } from "@/lib/workoutCsvImport";
import { BodyweightCsvImportError } from "@/lib/bodyweightCsvImport";
import { NutritionCsvImportError } from "@/lib/nutritionCsvImport";
import {
  JsonArchiveImportError,
  type ParsedBackup,
} from "@/lib/jsonArchiveImport";
import { AccountChangedError } from "@/lib/accountCall";
import { BACKUP_VERSION, MAX_BACKUP_BYTES } from "@/lib/backupFormat";
import { UnclearDateOrderError } from "@/lib/importResult";
import { ImportConnectionError } from "@/lib/importExisting";
import DataImportSection from "../DataImportSection";

const USER = { uid: "u-1" } as User;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DataImportSection", () => {
  it("renders GPX/TCX run, lifting CSV, weight CSV, nutrition CSV, and backup JSON import actions", () => {
    render(<DataImportSection user={USER} />);
    expect(screen.getByRole("button", { name: /^Runs/ })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Workouts/ })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Weight/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Food/ })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Tropos backup/ })
    ).toBeInTheDocument();
  });

  it("imports a selected GPX or TCX file and reports the distance in the user’s unit", async () => {
    mocks.importRunFile.mockResolvedValue({
      runId: "tcx-12345678",
      name: "Morning 5K",
      distance: 5020,
      duration: 1500,
      date: "2026-10-12",
      hasHeartRate: true,
    });

    const { container } = render(
      <DataImportSection
        user={USER}
        distanceUnit="km"
        weightKg={72}
        maxHeartRate={190}
        age={30}
      />
    );
    const input = container.querySelector(
      'input[data-import-kind="gpx"]'
    ) as HTMLInputElement;
    expect(input.accept).toContain(".tcx");
    const file = new File(
      ["<TrainingCenterDatabase></TrainingCenterDatabase>"],
      "run.tcx",
      {
        type: "application/vnd.garmin.tcx+xml",
      }
    );
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.importRunFile).toHaveBeenCalledWith(
        "u-1",
        "<TrainingCenterDatabase></TrainingCenterDatabase>",
        {
          weightKg: 72,
          maxHr: 190,
          age: 30,
        }
      )
    );
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Imported 5.02 km run")
    );
  });

  it("surfaces GpxImportError messages directly to the user", async () => {
    mocks.importRunFile.mockRejectedValue(
      new GpxImportError(
        "GPX_INVALID_XML",
        "This file isn’t a valid GPX or TCX run."
      )
    );

    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="gpx"]'
    ) as HTMLInputElement;
    const file = new File(["not gpx"], "bad.tcx", { type: "text/plain" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "This file isn’t a valid GPX or TCX run."
      )
    );
  });

  it("rejects oversized GPX/TCX files before reading them", async () => {
    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="gpx"]'
    ) as HTMLInputElement;
    const bigFile = new File(["x"], "huge.tcx", {
      type: "application/xml",
    });
    Object.defineProperty(bigFile, "size", { value: 20 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [bigFile] } });

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "This file is too large to import."
      )
    );
    expect(mocks.importRunFile).not.toHaveBeenCalled();
  });

  it("imports multiple selected GPX/TCX files in one batch", async () => {
    mocks.importRunFile.mockResolvedValue({
      runId: "gpx-1",
      name: "Run",
      distance: 5000,
      duration: 1500,
      date: "2026-10-12",
      hasHeartRate: false,
    });

    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="gpx"]'
    ) as HTMLInputElement;
    expect(input.multiple).toBe(true);

    const files = [
      new File(["<gpx>1</gpx>"], "a.gpx", { type: "application/gpx+xml" }),
      new File(["<gpx>2</gpx>"], "b.tcx", { type: "application/xml" }),
      new File(["<gpx>3</gpx>"], "c.gpx", { type: "application/gpx+xml" }),
    ];
    fireEvent.change(input, { target: { files } });

    await waitFor(() => expect(mocks.importRunFile).toHaveBeenCalledTimes(3));
    expect(await screen.findByText("of 3 files imported")).toBeInTheDocument();
    expect(
      await screen.findByText("They’re in your history now.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/skipped/)).toBeNull();
    expect(
      await screen.findByRole("button", { name: "Import more" })
    ).toBeInTheDocument();
    // The sheet says it, so no toast says it again.
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("names each file that was left out, and why", async () => {
    mocks.importRunFile
      .mockResolvedValueOnce({
        runId: "gpx-1",
        name: "Run 1",
        distance: 5000,
        duration: 1500,
        date: "2026-10-12",
        hasHeartRate: false,
      })
      .mockRejectedValueOnce(
        new GpxImportError(
          "GPX_NOT_A_RUN",
          "This file is a bike ride. Only runs can be imported."
        )
      )
      .mockResolvedValueOnce({
        runId: "gpx-2",
        name: "Run 2",
        distance: 8000,
        duration: 2400,
        date: "2026-10-13",
        hasHeartRate: false,
      });

    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="gpx"]'
    ) as HTMLInputElement;
    const huge = new File(["x"], "huge.gpx", { type: "application/gpx+xml" });
    Object.defineProperty(huge, "size", { value: 20 * 1024 * 1024 });

    fireEvent.change(input, {
      target: {
        files: [
          new File(["<gpx>1</gpx>"], "ok1.gpx", {
            type: "application/gpx+xml",
          }),
          new File(["bad"], "bad.gpx", { type: "application/gpx+xml" }),
          huge,
          new File(["<gpx>2</gpx>"], "ok2.tcx", { type: "application/xml" }),
        ],
      },
    });

    await waitFor(() => expect(mocks.importRunFile).toHaveBeenCalledTimes(3));
    expect(await screen.findByText("2 files skipped")).toBeInTheDocument();
    expect(screen.getByText("bad.gpx")).toBeInTheDocument();
    expect(
      screen.getByText("This file is a bike ride. Only runs can be imported.")
    ).toBeInTheDocument();
    expect(screen.getByText("huge.gpx")).toBeInTheDocument();
    expect(
      screen.getByText("This file is too large to import.")
    ).toBeInTheDocument();
    // A bike ride is still a bike ride the second time.
    expect(screen.queryByRole("button", { name: /again/ })).toBeNull();

    // The history opens on the days the runs were run, not on the last 30.
    fireEvent.click(
      await screen.findByRole("button", { name: "See your runs" })
    );
    expect(mocks.navigate).toHaveBeenCalledWith(
      "/history/sessions?from=2026-10-12&to=2026-10-13&sport=runs"
    );
  });

  it("tries again only the files whose reason can pass", async () => {
    const run = (date: string) => ({
      runId: date,
      name: "Run",
      distance: 5000,
      duration: 1500,
      date,
      hasHeartRate: false,
    });
    mocks.importRunFile
      .mockResolvedValueOnce(run("2026-10-12"))
      .mockRejectedValueOnce(
        new GpxImportError("GPX_PRIVACY_ZONES_UNAVAILABLE", "x")
      )
      .mockRejectedValueOnce(
        new GpxImportError(
          "GPX_ALREADY_SAVED",
          "This run is already in your history."
        )
      )
      .mockResolvedValueOnce(run("2026-10-14"));
    const { container } = render(<DataImportSection user={USER} />);
    fireEvent.change(
      container.querySelector('input[data-import-kind="gpx"]')!,
      {
        target: {
          files: ["one", "two", "three"].map(
            (name) => new File([name], `${name}.gpx`)
          ),
        },
      }
    );
    expect(await screen.findByText("2 files skipped")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Couldn’t check your privacy zones. Check your connection."
      )
    ).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: "Try 1 file again" })
    );
    expect(await screen.findByText("1 file skipped")).toBeInTheDocument();
    expect(mocks.importRunFile).toHaveBeenCalledTimes(4);
    expect(mocks.importRunFile.mock.calls[3][1]).toBe("two");
    // The run that was there already is not a failure, and is not retried.
    expect(
      screen.getByText("This run is already in your history.")
    ).toBeInTheDocument();
  });

  it("says how it went in a toast when the sheet was put away first", async () => {
    let finish = (_: unknown) => {};
    mocks.importRunFile
      .mockRejectedValueOnce(
        new GpxImportError("GPX_NO_TIMESTAMPS", "No timestamps.")
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
    const { container } = render(<DataImportSection user={USER} />);
    fireEvent.change(
      container.querySelector('input[data-import-kind="gpx"]')!,
      {
        target: {
          files: [new File(["a"], "a.gpx"), new File(["b"], "b.gpx")],
        },
      }
    );
    await waitFor(() => expect(mocks.importRunFile).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Close sheet" }));
    finish({ date: "2026-10-12" });
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "Imported 1 run (1 skipped)",
        { action: expect.objectContaining({ label: "Details" }) }
      )
    );
  });

  it("says nothing was added when every file was turned away", async () => {
    mocks.importRunFile.mockRejectedValue(
      new GpxImportError("GPX_INVALID_XML", "Invalid GPX")
    );

    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="gpx"]'
    ) as HTMLInputElement;

    fireEvent.change(input, {
      target: {
        files: [
          new File(["bad1"], "bad1.gpx", { type: "application/gpx+xml" }),
          new File(["bad2"], "bad2.tcx", { type: "application/xml" }),
        ],
      },
    });

    expect(await screen.findByText("Nothing was added.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "See your runs" })).toBeNull();
    expect(
      await screen.findByRole("button", { name: "Choose other files" })
    ).toBeInTheDocument();
  });

  it("imports a selected lifting CSV file and reports workout count", async () => {
    mocks.importWorkoutsCsv.mockResolvedValue({
      source: "hevy",
      importedCount: 3,
      newCount: 3,
      alreadyHere: 0,
      totalSets: 42,
      earliestDate: "2026-10-01",
      latestDate: "2026-10-12",
    });

    const { container } = render(
      <DataImportSection user={USER} liftWeightUnit="lbs" weightKg={80} />
    );
    const input = container.querySelector(
      'input[data-import-kind="workout-csv"]'
    ) as HTMLInputElement;
    const file = new File(["Date,Exercise\n"], "hevy.csv", {
      type: "text/csv",
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.importWorkoutsCsv).toHaveBeenCalledWith(
        "u-1",
        "Date,Exercise\n",
        expect.objectContaining({
          weightKg: 80,
          defaultWeightUnit: "lbs",
          onProgress: expect.any(Function),
        })
      )
    );
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Imported 3 workouts")
    );
  });

  it("surfaces WorkoutCsvImportError messages directly to the user", async () => {
    mocks.importWorkoutsCsv.mockRejectedValue(
      new WorkoutCsvImportError(
        "CSV_UNRECOGNIZED_FORMAT",
        "Couldn’t recognise this CSV format. Export workouts from Hevy, Strong or Tropos and try again."
      )
    );

    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="workout-csv"]'
    ) as HTMLInputElement;
    const file = new File(["foo,bar"], "bad.csv", { type: "text/csv" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Couldn’t recognise this CSV format. Export workouts from Hevy, Strong or Tropos and try again.",
        { duration: 10_000 }
      )
    );
  });

  it("imports a selected weight CSV file and reports weigh-in count", async () => {
    mocks.importBodyweightCsv.mockResolvedValue({
      importedCount: 14,
      newCount: 14,
      alreadyHere: 0,
      earliestDate: "2026-10-01",
      latestDate: "2026-10-14",
    });

    const { container } = render(
      <DataImportSection user={USER} bodyWeightUnit="lbs" />
    );
    const input = container.querySelector(
      'input[data-import-kind="weight-csv"]'
    ) as HTMLInputElement;
    const file = new File(["Date,Weight\n"], "weights.csv", {
      type: "text/csv",
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.importBodyweightCsv).toHaveBeenCalledWith(
        "u-1",
        "Date,Weight\n",
        expect.objectContaining({
          defaultWeightUnit: "lbs",
          onProgress: expect.any(Function),
        })
      )
    );
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Imported 14 weigh-ins")
    );
  });

  it("surfaces BodyweightCsvImportError messages directly to the user", async () => {
    mocks.importBodyweightCsv.mockRejectedValue(
      new BodyweightCsvImportError(
        "CSV_NO_ENTRIES",
        "No valid weigh-ins were found in this CSV file."
      )
    );

    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="weight-csv"]'
    ) as HTMLInputElement;
    const file = new File(["Date,Weight\n"], "empty.csv", { type: "text/csv" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "No valid weigh-ins were found in this CSV file.",
        { duration: 10_000 }
      )
    );
  });

  function pickBackup(body: object) {
    const { container } = render(<DataImportSection user={USER} />);
    const file = new File(
      [JSON.stringify({ schemaVersion: BACKUP_VERSION, ...body })],
      "backup.json",
      { type: "application/json" }
    );
    fireEvent.change(
      container.querySelector('input[data-import-kind="archive-json"]')!,
      { target: { files: [file] } }
    );
  }
  const waterLog = [
    { id: "2024-02-01", ml: 2100 },
    { id: "2024-02-02", ml: 1900 },
  ];
  const measurements = [{ date: "2024-02-01", cm: { Waist: 88.5 } }];
  const restoreButton = () => screen.findByRole("button", { name: "Restore" });

  it("shows what a backup holds, and restores it only once told to", async () => {
    mocks.restoreBackup.mockResolvedValue({
      restored: 26,
      alreadyHere: 140,
      unread: 0,
    });
    pickBackup({ waterLog });

    const button = await restoreButton();
    expect(screen.getByText("Days of water")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(mocks.restoreBackup).not.toHaveBeenCalled();
    fireEvent.click(button);

    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "Restored 26 records from your backup",
        { description: "140 were already here.", duration: 10_000 }
      )
    );
    const [uid, backup, options] = mocks.restoreBackup.mock.calls[0];
    expect(uid).toBe("u-1");
    expect(
      (backup as ParsedBackup).kinds.find(
        ({ kind }) => kind.collection === "waterLog"
      )?.records.size
    ).toBe(2);
    expect(options).toMatchObject({ includeMeasurements: false });
  });

  it("leaves tape measurements out unless the person agrees, and never shows one", async () => {
    mocks.restoreBackup.mockResolvedValue({
      restored: 2,
      alreadyHere: 0,
      unread: 0,
      notAgreed: 1,
    });
    pickBackup({ waterLog, measurements, includeMeasurements: true });
    const button = await restoreButton();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.queryByText(/88\.5/)).not.toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "Restored 2 records from your backup",
        {
          description: "Your tape measurements were left out.",
          duration: 10_000,
        }
      )
    );
    expect(mocks.restoreBackup.mock.calls[0][2]).toMatchObject({
      includeMeasurements: false,
    });
  });

  it("waits for the agreement when measurements are all a backup holds", async () => {
    mocks.restoreBackup.mockResolvedValue({
      restored: 1,
      alreadyHere: 0,
      unread: 0,
    });
    pickBackup({ measurements });
    expect(await restoreButton()).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(await restoreButton());
    await waitFor(() => expect(mocks.restoreBackup).toHaveBeenCalledOnce());
    expect(mocks.restoreBackup.mock.calls[0][2]).toMatchObject({
      includeMeasurements: true,
    });
  });

  it("says nothing when another account signed in during the restore", async () => {
    mocks.restoreBackup.mockRejectedValue(new AccountChangedError());
    pickBackup({ waterLog });
    fireEvent.click(await restoreButton());
    await waitFor(() => expect(mocks.restoreBackup).toHaveBeenCalled());
    // The row has its own words back once the restore has settled.
    expect(
      await screen.findByText(/JSON exported from Tropos/)
    ).toBeInTheDocument();
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("says why a restore stopped", async () => {
    mocks.restoreBackup.mockRejectedValue(
      new JsonArchiveImportError("MEASUREMENTS_FAILED", "Couldn’t finish.")
    );
    pickBackup({ waterLog });
    fireEvent.click(await restoreButton());
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Couldn’t finish.", {
        duration: 10_000,
      })
    );
  });

  it("says why a file is not a backup", async () => {
    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="archive-json"]'
    ) as HTMLInputElement;
    const file = new File(["{bad"], "bad.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "This file isn’t a valid JSON backup.",
        { duration: 10_000 }
      )
    );
    expect(mocks.restoreBackup).not.toHaveBeenCalled();
  });

  it("imports a selected nutrition CSV file and reports meal count", async () => {
    mocks.importNutritionCsv.mockResolvedValue({
      importedCount: 8,
      newCount: 8,
      alreadyHere: 0,
      earliestDate: "2026-10-18",
      latestDate: "2026-10-21",
    });

    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="nutrition-csv"]'
    ) as HTMLInputElement;
    const file = new File(["Date,Meal,Calories\n"], "meals.csv", {
      type: "text/csv",
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.importNutritionCsv).toHaveBeenCalledWith(
        "u-1",
        "Date,Meal,Calories\n",
        expect.objectContaining({
          onProgress: expect.any(Function),
        })
      )
    );
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Imported 8 meals")
    );
  });

  it("surfaces NutritionCsvImportError messages directly to the user", async () => {
    mocks.importNutritionCsv.mockRejectedValue(
      new NutritionCsvImportError(
        "CSV_NO_ENTRIES",
        "No valid meal entries were found in this CSV."
      )
    );

    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="nutrition-csv"]'
    ) as HTMLInputElement;
    const file = new File(["Date,Meal,Calories\n"], "empty.csv", {
      type: "text/csv",
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "No valid meal entries were found in this CSV.",
        { duration: 10_000 }
      )
    );
  });

  /** Picks a file for one of the hidden inputs. */
  const pick = (container: HTMLElement, kind: string, name: string) =>
    fireEvent.change(
      container.querySelector(`input[data-import-kind="${kind}"]`)!,
      { target: { files: [new File(["Date,Weight\n"], name)] } }
    );

  it("says when a file held more than it took, and keeps that up long enough to read", async () => {
    mocks.importWorkoutsCsv.mockResolvedValue({
      importedCount: 500,
      newCount: 740,
      alreadyHere: 12,
    });
    const { container } = render(<DataImportSection user={USER} />);
    pick(container, "workout-csv", "hevy.csv");
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        "Imported the latest 500 of 740 workouts",
        {
          description:
            "Import the file again for the rest. 12 were already here.",
          duration: 10_000,
        }
      )
    );
  });

  it.each([
    ["weight-csv", mocks.importBodyweightCsv, "Imported 1 weigh-in"],
    ["nutrition-csv", mocks.importNutritionCsv, "Imported 1 meal"],
  ])(
    "asks which day a date is when the %s file and the phone can’t say, and imports with the answer",
    async (kind, importer, done) => {
      importer
        .mockRejectedValueOnce(
          new UnclearDateOrderError("03/04/2026", {
            dmy: "2026-04-03",
            mdy: "2026-03-04",
          })
        )
        .mockResolvedValueOnce({
          importedCount: 1,
          newCount: 1,
          alreadyHere: 0,
        });
      const { container } = render(<DataImportSection user={USER} />);
      pick(container, kind, "file.csv");

      const sheet = await screen.findByRole("dialog");
      expect(sheet).toHaveTextContent("The file has the date 03/04/2026.");
      expect(mocks.toastError).not.toHaveBeenCalled();
      expect(importer).toHaveBeenCalledOnce();
      expect(
        screen.getByRole("button", { name: "3 April 2026" })
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "4 March 2026" }));

      await waitFor(() =>
        expect(importer).toHaveBeenLastCalledWith(
          "u-1",
          "Date,Weight\n",
          expect.objectContaining({ dateOrder: "mdy" })
        )
      );
      await waitFor(() =>
        expect(mocks.toastSuccess).toHaveBeenCalledWith(done)
      );
    }
  );

  it("imports nothing when that question is closed", async () => {
    mocks.importBodyweightCsv.mockRejectedValueOnce(
      new UnclearDateOrderError("03/04/2026", {
        dmy: "2026-04-03",
        mdy: "2026-03-04",
      })
    );
    const { container } = render(<DataImportSection user={USER} />);
    pick(container, "weight-csv", "file.csv");
    const sheet = await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(sheet).toHaveAttribute("data-state", "closed"));
    // It still says what it asked while it slides away.
    expect(sheet).toHaveTextContent("3 April 2026");
    expect(mocks.importBodyweightCsv).toHaveBeenCalledOnce();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("says to check the connection when it could not see what is here", async () => {
    mocks.importNutritionCsv.mockRejectedValue(
      new ImportConnectionError("Check your connection and try again.")
    );
    const { container } = render(<DataImportSection user={USER} />);
    pick(container, "nutrition-csv", "meals.csv");
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Check your connection and try again.",
        { duration: 10_000 }
      )
    );
  });

  it("turns a backup away at the size the restore does, before reading it", async () => {
    const { container } = render(<DataImportSection user={USER} />);
    const input = container.querySelector(
      'input[data-import-kind="archive-json"]'
    )!;
    const file = (size: number) => {
      const big = new File(["{}"], "backup.json");
      Object.defineProperty(big, "size", { value: size });
      return big;
    };
    fireEvent.change(input, {
      target: { files: [file(MAX_BACKUP_BYTES + 1)] },
    });
    expect(mocks.toastError).toHaveBeenCalledWith(
      "This backup file is too large to import."
    );
    // At the size itself it is read, and found to hold nothing.
    fireEvent.change(input, { target: { files: [file(MAX_BACKUP_BYTES)] } });
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenLastCalledWith(
        "This file isn’t a Tropos backup.",
        { duration: 10_000 }
      )
    );
  });
});
