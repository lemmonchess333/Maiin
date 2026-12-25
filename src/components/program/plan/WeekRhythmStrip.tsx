import { Check } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { THEME } from "@/lib/theme";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import type { WeekRhythmModel } from "@/lib/hybridTrainingPath";

interface WeekRhythmStripProps {
  model: WeekRhythmModel;
  focusedDateKey: string | null;
  onSelectDay: (dateKey: string) => void;
  /** True while saved session evidence is still arriving; holds the exact
   *  7-column geometry with quiet neutral dots so nothing shifts on load. */
  held?: boolean;
}

/**
 * 7-day Mon–Sun Hybrid Choreography Strip sitting above the connected week
 * path on `/program/plan`. Shows stacked lifting (purple) and running (coral)
 * load capsules per day, completion checks, Today's anchor frame, and a calm
 * 1-line hybrid spacing insight.
 *
 * All seven days show at any width: they share the row, as Train's week
 * does (`UnifiedTrainWeekStrip`). It scrolled sideways under 332 px, which
 * cut Saturday in half and hid Sunday on a 320 px phone with nothing to say
 * it was there. A column too narrow for "Wed" at the reader's text size
 * says "W"; the button's name keeps the day whole.
 */
export default function WeekRhythmStrip({
  model,
  focusedDateKey,
  onSelectDay,
  held = false,
}: WeekRhythmStripProps) {
  if (model.days.length === 0) return null;

  const insight = held ? null : model.spacingInsight;
  const insightDotStyle =
    insight?.tone === "hybrid"
      ? {
          backgroundImage: `conic-gradient(${THEME.lifting} 0deg 180deg, ${THEME.running} 180deg 360deg)`,
        }
      : undefined;

  return (
    <Card
      size="compact"
      tone="flat"
      className="space-y-3"
      data-testid="week-rhythm-strip"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-muted-foreground">
        <span className="font-semibold text-foreground">
          This week’s rhythm
        </span>
        <span>Tap any day</span>
      </div>

      {/* Out to the card's edge on a narrow phone: 39 px a day at 320. */}
      <div className="-mx-[12px] px-[4px] min-[360px]:mx-0 min-[360px]:px-0">
        <div
          role="group"
          aria-label="This week’s rhythm"
          className="grid grid-cols-7 gap-[2px] min-[360px]:gap-[4px]"
        >
          {model.days.map((day) => {
            const isFocused = focusedDateKey === day.dateKey;
            const liftPx =
              !held && day.hasLift
                ? Math.max(7, Math.round(day.liftRatio * 30))
                : 0;
            const runPx =
              !held && day.hasRun
                ? Math.max(7, Math.round(day.runRatio * 30))
                : 0;
            const summaryParts: string[] = [];
            if (!held && !day.beforeStart) {
              if (day.hasLift)
                summaryParts.push(day.liftDone ? "lift done" : "lift");
              if (day.hasRun)
                summaryParts.push(day.runDone ? "run done" : "run");
              if (day.isRest) summaryParts.push("rest day");
            }

            return (
              <Button
                key={day.dateKey}
                type="button"
                variant="ghost"
                aria-pressed={isFocused}
                aria-label={[
                  `${day.shortLabel} ${day.dayNumber}`,
                  day.isToday ? "Today" : null,
                  summaryParts.length > 0 ? summaryParts.join(", ") : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
                onClick={() => {
                  haptic("select");
                  onSelectDay(day.dateKey);
                }}
                className={cn(
                  "@container h-auto min-h-[72px] min-w-0 flex-col items-center justify-between gap-[4px] rounded-xl border px-0 py-[8px] font-normal",
                  day.isToday
                    ? "border-foreground bg-muted/60"
                    : isFocused
                      ? "border-foreground/50 bg-muted/50"
                      : "border-border/60 bg-transparent hover:bg-muted/40"
                )}
              >
                <span
                  className={cn(
                    "text-micro font-semibold leading-none",
                    day.isToday || isFocused
                      ? "text-foreground"
                      : "text-muted-foreground"
                  )}
                >
                  <span className="@max-[2.2em]:hidden">{day.shortLabel}</span>
                  <span className="hidden @max-[2.2em]:inline">
                    {day.shortLabel.charAt(0)}
                  </span>
                </span>

                <span
                  aria-hidden="true"
                  className="flex h-9 w-full flex-col items-center justify-end gap-0.5 px-[6px]"
                >
                  {held || day.isRest || day.beforeStart ? (
                    <span className="mb-2 size-1.5 rounded-full bg-muted-foreground/35" />
                  ) : (
                    <>
                      {runPx > 0 && (
                        <span
                          data-rhythm-sport="run"
                          className={cn(
                            "w-full rounded-[3px] border-[1.5px] border-running",
                            day.runDone ? "bg-running" : "bg-transparent"
                          )}
                          style={{ height: runPx }}
                        />
                      )}
                      {liftPx > 0 && (
                        <span
                          data-rhythm-sport="lift"
                          className={cn(
                            "w-full rounded-[3px] border-[1.5px] border-lifting",
                            day.liftDone ? "bg-lifting" : "bg-transparent"
                          )}
                          style={{ height: liftPx }}
                        />
                      )}
                    </>
                  )}
                </span>

                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-3.5 items-center justify-center text-micro font-mono tabular-nums leading-none",
                    !held && day.allDone
                      ? "text-foreground"
                      : day.isToday
                        ? "font-bold text-foreground"
                        : "text-muted-foreground"
                  )}
                >
                  {!held && day.allDone ? (
                    <Check className="size-3 stroke-[2.75]" />
                  ) : (
                    day.dayNumber
                  )}
                </span>
              </Button>
            );
          })}
        </div>
      </div>

      {insight && (
        <div
          data-testid="week-spacing-insight"
          className={cn(
            "flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-snug",
            insight.tone === "warn"
              ? "border-warning/30 bg-warning-bg text-foreground"
              : "border-border/50 bg-muted/50 text-muted-foreground"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "mt-1 size-2 shrink-0 rounded-full",
              insight.tone === "warn" && "bg-warning",
              insight.tone === "lift" && "bg-lifting",
              insight.tone === "run" && "bg-running"
            )}
            style={insightDotStyle}
          />
          <span>{insight.text}</span>
        </div>
      )}
    </Card>
  );
}
