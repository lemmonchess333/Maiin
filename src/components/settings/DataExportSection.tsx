import { Fragment, useState } from "react";
import { Download, Ruler } from "lucide-react";
import { Toggle } from "@/components/ui/Toggle";
import { SettingsGroup, SettingsRow } from "./SettingsList";
import { toast } from "@/lib/toast";
import { shareFile } from "@/lib/shareFile";
import type { User } from "firebase/auth";
import { logger } from "@/lib/logger";
import { localDateString } from "@/lib/dateHelpers";
import {
  EMAIL_UPDATES_LIVE,
  emailConsentCsv,
  type EmailConsentRecord,
} from "@/lib/emailConsent";

interface DataExportSectionProps {
  user: User | null;
  /** The email consent record (App1 Q55), from the profile. */
  emailConsent?: EmailConsentRecord | null;
  /** Whether the emails are sent yet; tests set it. */
  emailsLive?: boolean;
}

const EXPORTS: readonly {
  label: string;
  key: "workouts" | "runs" | "meals" | "bodyweight" | "backup";
  name: string;
  description?: string;
}[] = [
  { label: "Export workouts", key: "workouts", name: "Workouts" },
  { label: "Export runs", key: "runs", name: "Runs" },
  { label: "Export meals", key: "meals", name: "Meals" },
  { label: "Export bodyweight", key: "bodyweight", name: "Bodyweight" },
  {
    label: "Export a Tropos backup",
    key: "backup",
    name: "Backup",
    // What `BACKUP_KINDS` holds, and what a person could take it to hold.
    description:
      "One file with your workouts, runs, cross-training, food, weight, water, routines, custom exercises, saved intervals, routes, shoes and weekly check-ins. Photos, goals, your plan and your posts aren’t in it",
  },
];

/**
 * Hand an export to the person and say how it went. On the iPhone that is
 * the share sheet (Save to Files, Mail…); on the web, the share sheet where
 * there is one, else a download. "Exported" is said only when the file was
 * shared or downloaded; a dismissed sheet says nothing.
 *
 * The export reads Firestore before it can share, and a share sheet opens
 * only close behind the tap that asked for it. When the read took that
 * time up ("blocked"), the file is ready and a Share button on the toast
 * is the fresh tap that opens the sheet.
 */
async function deliver(file: File, name: string): Promise<void> {
  const outcome = await shareFile(file);
  if (outcome === "shared" || outcome === "downloaded") {
    toast.success(`${name} exported`);
  } else if (outcome === "blocked") {
    toast(`${name} export ready`, {
      duration: 10_000,
      action: { label: "Share", onClick: () => void deliver(file, name) },
    });
  } else if (outcome === "failed") {
    toast.error("Couldn’t export your data. Try again.");
  }
}

export default function DataExportSection({
  user,
  emailConsent,
  emailsLive = EMAIL_UPDATES_LIVE,
}: DataExportSectionProps) {
  const [exporting, setExporting] = useState<string | null>(null);
  /** The account whose next backup takes the tape measurements with it. */
  const [includeFor, setIncludeFor] = useState<string | null>(null);
  const includeMeasurements = !!user && user.uid === includeFor;
  /* The email answers are part of the person's data (App1 Q55): when, how
     and to which words they said yes or no. Offered once the emails can be
     chosen, or whenever a record exists. Built from the profile already
     loaded, so it reads nothing. */
  const emailChoices = emailsLive || !!emailConsent;

  return (
    <SettingsGroup title="Export">
      {EXPORTS.map(({ label, key, name, description }) => (
        <Fragment key={key}>
          {key === "backup" && (
            <SettingsRow
              icon={Ruler}
              tone="body"
              label="Include tape measurements"
              description="In your next Tropos backup only. Anyone with the file can read them."
              trailing={
                <Toggle
                  label="Include tape measurements"
                  checked={includeMeasurements}
                  disabled={!user || exporting !== null}
                  onChange={() =>
                    setIncludeFor(
                      includeMeasurements ? null : (user?.uid ?? null)
                    )
                  }
                />
              }
            />
          )}
          <SettingsRow
            icon={Download}
            label={label}
            description={description}
            value={exporting === key ? "Exporting…" : undefined}
            chevron={false}
            disabled={exporting !== null}
            onClick={async () => {
              if (!user) return;
              if (key === "backup") setIncludeFor(null);
              setExporting(key);
              try {
                const exp = await import("@/lib/export");
                if (key === "backup") {
                  const json = await exp.exportBackupJson(user.uid, {
                    includeMeasurements,
                  });
                  await deliver(
                    exp.jsonFile(
                      json,
                      `tropos-backup-${localDateString()}.json`
                    ),
                    name
                  );
                } else {
                  let csv: string;
                  if (key === "workouts")
                    csv = await exp.exportWorkoutsCSV(user.uid);
                  else if (key === "runs")
                    csv = await exp.exportRunsCSV(user.uid);
                  else if (key === "meals")
                    csv = await exp.exportMealsCSV(user.uid);
                  else csv = await exp.exportBodyweightCSV(user.uid);
                  await deliver(
                    exp.csvFile(csv, `tropos-${key}-${localDateString()}.csv`),
                    name
                  );
                }
              } catch (err) {
                // A backup is read from the server, so it is never half of one.
                toast.error(
                  key === "backup"
                    ? "Couldn’t export your backup. Check your connection and try again."
                    : "Couldn’t export your data. Try again."
                );
                logger.error(err);
              }
              setExporting(null);
            }}
          />
        </Fragment>
      ))}
      {emailChoices && (
        <SettingsRow
          icon={Download}
          label="Export email choices"
          chevron={false}
          disabled={exporting !== null || !user}
          onClick={async () => {
            if (!user || exporting !== null) return;
            setExporting("email");
            try {
              const { csvFile } = await import("@/lib/export");
              await deliver(
                csvFile(
                  emailConsentCsv(emailConsent),
                  `tropos-email-choices-${localDateString()}.csv`
                ),
                "Email choices"
              );
            } catch (err) {
              toast.error("Couldn’t export your data. Try again.");
              logger.error(err);
            } finally {
              setExporting(null);
            }
          }}
        />
      )}
    </SettingsGroup>
  );
}
