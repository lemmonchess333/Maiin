/**
 * What happened to each run file: a sheet over Account (owner, 26 December
 * 2026, DESIGN_DECISIONS §14ba). It opens as the import starts, every file
 * fills its own place as it is read, and what was left out opens under it
 * with the reason, in the app's own words. "8 of 10 files", not runs: a
 * bike ride that was turned away is not a run.
 *
 * Green went in. Amber was skipped, and is hatched as well as amber, so
 * the two are told apart without their colours. A run that was already in
 * the history is neither: nothing went wrong with it.
 */
import { Check, FileWarning } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import RollingNumber from "@/components/ui/RollingNumber";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { tallyRunFiles, type RunFileResult } from "@/lib/runFileImport";
import { cn } from "@/lib/utils";

/** Past this many a file's place is thinner than the gap beside it, so the
 *  bar is drawn in three lengths instead. */
const PLACES_MAX = 24;

const FILL = {
  added: "bg-success",
  have: "bg-muted-foreground",
  skipped: "hatch-waiting",
} as const;

const files = (n: number) => (n === 1 ? "1 file" : `${n} files`);

function Places({ results }: { results: readonly RunFileResult[] }) {
  if (results.length <= PLACES_MAX)
    return (
      <div aria-hidden="true" className="flex gap-1">
        {results.map(({ outcome }, i) => (
          <span
            key={i}
            className="h-[14px] flex-1 overflow-hidden rounded-sm bg-muted"
          >
            {outcome && (
              <span
                className={cn("place-in block size-full", FILL[outcome.state])}
              />
            )}
          </span>
        ))}
      </div>
    );
  const count = (state: keyof typeof FILL) =>
    results.filter((r) => r.outcome?.state === state).length;
  return (
    <div
      aria-hidden="true"
      className="flex h-[14px] overflow-hidden rounded-sm bg-muted"
    >
      {(["added", "have", "skipped"] as const).map((state) => (
        <span
          key={state}
          className={FILL[state]}
          style={{ width: `${(count(state) / results.length) * 100}%` }}
        />
      ))}
    </div>
  );
}

function resultLine({
  importing,
  read,
  total,
  added,
  allHad,
}: {
  importing: boolean;
  read: number;
  total: number;
  added: number;
  allHad: boolean;
}): string {
  if (importing) return `Reading file ${Math.min(read + 1, total)} of ${total}`;
  if (added === 1) return "It’s in your history now.";
  if (added > 1) return "They’re in your history now.";
  return allHad ? "They were in your history already." : "Nothing was added.";
}

export default function RunImportSheet({
  open,
  results,
  importing,
  onClose,
  onSeeRuns,
  onChooseFiles,
  onTryAgain,
}: {
  open: boolean;
  results: readonly RunFileResult[];
  importing: boolean;
  onClose: () => void;
  onSeeRuns: () => void;
  onChooseFiles: () => void;
  onTryAgain: () => void;
}) {
  const { total, read, added, left, again } = tallyRunFiles(results);
  const line = resultLine({
    importing,
    read,
    total,
    added,
    allHad: left.length > 0 && left.every((l) => l.outcome.state === "have"),
  });
  const seeRuns = (
    <Button
      size="lg"
      variant={again > 0 ? "secondary" : "primary"}
      onClick={onSeeRuns}
    >
      See your runs
    </Button>
  );
  const choose = (
    <Button
      size="lg"
      variant={added > 0 || again > 0 ? "secondary" : "primary"}
      onClick={onChooseFiles}
    >
      {left.length > 0 ? "Choose other files" : "Import more"}
    </Button>
  );
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Import results"
    >
      <div className="min-h-0 overflow-y-auto px-[16px] pb-6">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-figure text-display font-extrabold leading-none tabular-nums">
            <RollingNumber value={added} />
          </span>
          <span className="text-h3 font-semibold text-muted-foreground">
            of {files(total)} imported
          </span>
        </p>
        <div className="mt-4">
          <Places results={results} />
        </div>
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {line}
        </p>
        <Collapse open={!importing && left.length > 0} className="pt-5">
          <SettingsGroup title={`${files(left.length)} skipped`}>
            {left.map(({ file, outcome }, i) => (
              <SettingsRow
                key={i}
                icon={outcome.state === "have" ? Check : FileWarning}
                tone={outcome.state === "have" ? "plain" : "waiting"}
                label={
                  <span className="hyphens-none [overflow-wrap:anywhere]">
                    {file.name}
                  </span>
                }
                description={outcome.why}
              />
            ))}
          </SettingsGroup>
        </Collapse>
        <Collapse open={!importing} className="pt-5">
          <div className="flex flex-col gap-2">
            {again > 0 ? (
              <>
                <Button size="lg" onClick={onTryAgain}>
                  Try {files(again)} again
                </Button>
                {added > 0 ? seeRuns : choose}
              </>
            ) : added > 0 ? (
              <>
                {seeRuns}
                {choose}
              </>
            ) : (
              <>
                {choose}
                <Button size="lg" variant="secondary" onClick={onClose}>
                  Done
                </Button>
              </>
            )}
          </div>
        </Collapse>
      </div>
    </BottomSheet>
  );
}
