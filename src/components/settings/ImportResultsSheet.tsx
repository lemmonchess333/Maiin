import { Link } from "react-router-dom";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonClasses";
import SectionHeading from "@/components/ui/SectionHeading";
import { cn } from "@/lib/utils";
import { localDateString } from "@/lib/dateHelpers";

export interface ImportResults {
  imported: number;
  /** The oldest run that went in, "YYYY-MM-DD": where the list opens from. */
  from?: string;
  skipped: { name: string; reason: string }[];
}

/** What came of importing several run files at once: how many went in, and
 *  each one left out by its name with its own reason. */
export default function ImportResultsSheet({
  results,
  onClose,
  onChooseOthers,
}: {
  results: ImportResults | null;
  onClose: () => void;
  onChooseOthers: () => void;
}) {
  const imported = results?.imported ?? 0;
  const skipped = results?.skipped ?? [];
  const total = imported + skipped.length;
  return (
    <BottomSheet
      open={results !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Run files"
    >
      <div className="space-y-5 overflow-y-auto px-4 pt-4 pb-4">
        <div>
          <p className="text-display font-extrabold font-figure text-foreground">
            {imported}
            <span className="font-sans text-h3 font-semibold text-muted-foreground">
              {" "}
              of {total} imported
            </span>
          </p>
          {/* A block a file while they can be counted, one bar after that. */}
          <div aria-hidden="true" className="mt-3 flex h-3 gap-1">
            {total <= 20 ? (
              Array.from({ length: total }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    "flex-1 rounded-[3px]",
                    i < imported ? "bg-running" : "bg-foreground/15"
                  )}
                />
              ))
            ) : (
              <>
                <span
                  className="rounded-[3px] bg-running"
                  style={{ flexGrow: imported }}
                />
                <span
                  className="rounded-[3px] bg-foreground/15"
                  style={{ flexGrow: skipped.length }}
                />
              </>
            )}
          </div>
        </div>

        <section className="space-y-2">
          <SectionHeading size="compact">
            {skipped.length === 1
              ? "1 file left out"
              : `${skipped.length} files left out`}
          </SectionHeading>
          <ul className="rounded-2xl bg-card surface-flat">
            {skipped.map((file, i) => (
              <li
                key={`${file.name}-${i}`}
                className="row-divider [--row-start:16px] px-4 py-3"
              >
                <span className="block text-base font-medium text-foreground [overflow-wrap:anywhere]">
                  {file.name}
                </span>
                <span className="block text-sm text-muted-foreground">
                  {file.reason}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-3">
          {imported > 0 && (
            <Link
              to={`/history/sessions?sport=runs&from=${results?.from ?? localDateString()}&to=${localDateString()}`}
              onClick={onClose}
              className={buttonClasses({
                variant: "neutral",
                size: "lg",
                fullWidth: true,
              })}
            >
              See your runs
            </Link>
          )}
          <Button
            variant={imported > 0 ? "secondary" : "neutral"}
            size="lg"
            fullWidth
            onClick={onChooseOthers}
          >
            Choose other files
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
