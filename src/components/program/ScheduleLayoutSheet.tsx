/**
 * Your week: what each day of the usual week is (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bg). Seven tall days, a selector for the chosen one
 * and the week in three numbers. Opened from "Usual weekly layout" in Your
 * plan, "Weekly layout" in the lift plan's settings, and the weekly
 * review's reset (`guided`).
 *
 * One button, which says what it does: Done with nothing changed, Save
 * changes, or Review changes when the lift plan is built again or the week
 * is changed from the reset. The review is a second step of the same
 * sheet, and the one place a rebuild is confirmed.
 *
 * Hydration: the body mounts when the sheet opens and unmounts when it
 * closes, so the hook's `useState` initialisers read the profile afresh
 * each time. Keep the two layers, `ScheduleLayoutSheet` (null when closed)
 * and `ScheduleLayoutSheetBody` (where the hook lives): merged, the sheet
 * would open on the last draft.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { cardClasses } from "@/components/ui/cardClasses";
import { Collapse } from "@/components/ui/Collapse";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import FollowHeight from "@/components/ui/FollowHeight";
import RollingNumber from "@/components/ui/RollingNumber";
import SegmentedControl from "@/components/ui/SegmentedControl";
import WeekDays from "@/components/program/WeekDays";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { inWords } from "@/lib/inWords";
import {
  DAY_NAMES,
  SCHEDULE_TYPE_LABEL,
  getWeeklyRunTarget,
  type DayType,
  type ScheduleDay,
} from "@/lib/scheduleUtils";
import { previewWeekLayout } from "@/lib/weekReset";
import { weekPosition } from "@/lib/dateHelpers";
import { useProgrammeScheduleEditor } from "@/features/program/useProgrammeScheduleEditor";
import { chooseSplit, splitLabel } from "@/features/program/programEngine";
import { buildsNoPullDay } from "@/features/program/programLabels";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import { runModeWithPlan } from "@/features/program/programMaintenance";

interface RefreshRunScheduleOverrides {
  weekSchedule?: ScheduleDay[];
  weeklyRunDaysTarget?: number;
}

export interface ScheduleLayoutSheetProps {
  open: boolean;
  onClose: () => void;
  /** Review before saving when entered from the Weekly Review reset. */
  guided?: boolean;
  onSaved?: () => void;
  profile: UserProfile | null;
  /** The programme: a plan with no race date (Run24 (3)) is refreshed with
   *  the layout, as a race plan is. */
  programState?: ProgramState | null;
  updateProfile: (
    data: Partial<UserProfile>,
    opts?: { allowProtected?: boolean }
  ) => Promise<UpdateProfileResult>;
  refreshRunSchedule: (
    overrides?: RefreshRunScheduleOverrides
  ) => Promise<void>;
  regenerateProgram: (
    goalOverride?: string,
    weeklyTargetOverride?: number,
    overrides?: { weekSchedule?: ScheduleDay[]; weeklyRunDaysTarget?: number }
  ) => Promise<void>;
}

function layoutSourceKey(profile: UserProfile | null): string {
  return JSON.stringify({
    uid: profile?.uid ?? null,
    weekSchedule: profile?.weekSchedule ?? null,
    weeklyWorkoutsTarget: profile?.weeklyWorkoutsTarget ?? null,
    weeklyRunTarget: getWeeklyRunTarget(profile),
    runMode: profile?.runMode ?? null,
  });
}

export default function ScheduleLayoutSheet(props: ScheduleLayoutSheetProps) {
  // Mount-when-open contract: when `open` is false we return null,
  // so the body component and its `useProgrammeScheduleEditor` hook
  // never mount. Each subsequent open is a fresh mount → fresh
  // `useState` reads from `profile`. Do NOT lift the hook to this
  // component, or hydration on re-open breaks.
  if (!props.open) return null;
  return <ScheduleLayoutSheetBody {...props} />;
}

/** The four things a day can be, in the order the selector has them. */
const KINDS: DayType[] = ["rest", "lift", "run", "both"];

const isLift = (d: ScheduleDay) => d.type === "lift" || d.type === "both";
const isRun = (d: ScheduleDay) => d.type === "run" || d.type === "both";
const isActive = (d: ScheduleDay) => d.type !== "rest";

/** A count at the start of a sentence: "Four". */
const Counted = (n: number) => {
  const word = inWords(n);
  return word[0].toUpperCase() + word.slice(1);
};

function ScheduleLayoutSheetBody({
  profile,
  programState = null,
  updateProfile,
  refreshRunSchedule,
  regenerateProgram,
  onClose,
  guided = false,
  onSaved,
}: ScheduleLayoutSheetProps) {
  const {
    schedule,
    hasUnsavedScheduleChanges,
    scheduleError,
    rebuildsLifts,
    handleDayChange,
    resetSchedule,
    handleApplyScheduleChanges,
    showRestructureModal,
    pendingLiftDays,
    saving,
    handleConfirmRestructure,
    cancelRestructure,
  } = useProgrammeScheduleEditor({
    profile,
    programState,
    updateProfile,
    refreshRunSchedule,
    regenerateProgram,
  });
  const [reviewing, setReviewing] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [sourceAtOpen] = useState(() => layoutSourceKey(profile));
  const [scheduleAtOpen] = useState(() => schedule.map((day) => ({ ...day })));
  /* The day being changed. It opens on today, the one a person has in mind. */
  const [chosen, setChosen] = useState(() => new Date().getDay());

  const preview = previewWeekLayout(scheduleAtOpen, schedule);
  const changed = preview
    ? preview.changes.length > 0
    : hasUnsavedScheduleChanges;
  const sourceChanged = guided && layoutSourceKey(profile) !== sourceAtOpen;
  /* A new number of lift days builds the lift plan again, and a week changed
     from the weekly review's reset is for every week after it: both are read
     over before they are saved. */
  const review = guided || rebuildsLifts;
  const onReview = reviewing || showRestructureModal;
  /* Each step opens at its own top, wherever the last one was left. */
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [onReview]);

  /* Monday first, as setup's week preview and Train's run week are. */
  const inOrder = (days: readonly ScheduleDay[]) =>
    days.slice().sort((a, b) => weekPosition(a.day) - weekPosition(b.day));
  const week = inOrder(schedule);
  const now = schedule.find((d) => d.day === chosen);
  const was = scheduleAtOpen.find((d) => d.day === chosen);

  const saved = () => {
    haptic("light");
    onSaved?.();
    onClose();
  };
  const save = async () => {
    if (!changed || sourceChanged) return;
    if (showRestructureModal) {
      if (await handleConfirmRestructure()) saved();
    } else if ((await handleApplyScheduleChanges()) === "saved") saved();
  };
  const openReview = () => {
    /* The hook asks before it builds the lifts again. This page is where it
       is answered, so the question and the summary are one. */
    if (rebuildsLifts) void handleApplyScheduleChanges();
    else setReviewing(true);
  };
  const back = () => {
    if (saving) return;
    cancelRestructure();
    setReviewing(false);
  };
  const requestClose = () => {
    if (saving) return;
    if (changed) setDiscard(true);
    else onClose();
  };

  const elsewhere = sourceChanged && !saving && (
    <Banner
      variant="warning"
      description="Your plan changed while this was open. Close it and try again."
    />
  );

  return (
    <BottomSheet
      open
      onBack={onReview ? back : undefined}
      backLabel="Back to your week"
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
      dismissible={!saving && !discard}
      title={onReview ? "Your new week" : "Your week"}
      description="Repeats every week"
      maxHeight="max-h-[92dvh]"
      actions={
        !onReview &&
        changed && (
          <Button
            variant="ghost"
            className="part-in min-h-[44px] px-[10px] text-base font-medium text-muted-foreground"
            onClick={() => {
              haptic("light");
              resetSchedule();
            }}
            disabled={saving}
          >
            Reset
          </Button>
        )
      }
    >
      <div
        ref={scroller}
        className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-[16px] pt-2"
      >
        {/* Room for the last card's edge and shadow over the buttons. */}
        <FollowHeight className="pb-[10px]">
          {onReview ? (
            <div key="review" className="part-in flex flex-col gap-3">
              {elsewhere}
              <WeekDays
                week={week}
                outlined={preview?.changes.map((c) => c.day)}
              />
              {preview ? (
                <Changes>
                  {preview.changes.map((c) => (
                    <Change
                      key={c.day}
                      name={DAY_NAMES[c.day]}
                      from={SCHEDULE_TYPE_LABEL[c.before]}
                      to={SCHEDULE_TYPE_LABEL[c.after]}
                    />
                  ))}
                  <CountChange
                    name="Lift days"
                    from={preview.before.lifts}
                    to={preview.after.lifts}
                  />
                  <CountChange
                    name="Run days"
                    from={preview.before.runs}
                    to={preview.after.runs}
                  />
                  {pendingLiftDays !== null && (
                    <PlanChange
                      from={
                        preview.before.lifts === 0
                          ? "None"
                          : splitLabel(programState?.splitType) ||
                            splitLabel(
                              chooseSplit(
                                preview.before.lifts,
                                buildsNoPullDay(profile?.equipment)
                              )
                            )
                      }
                      to={splitLabel(
                        chooseSplit(
                          pendingLiftDays,
                          buildsNoPullDay(profile?.equipment)
                        )
                      )}
                    />
                  )}
                </Changes>
              ) : (
                <Banner
                  variant="warning"
                  description="This week couldn’t be checked. Close it and try again."
                />
              )}
              <p className="px-1 text-sm leading-snug text-muted-foreground">
                <b className="font-semibold text-foreground">
                  {pendingLiftDays !== null
                    ? "Rebuilding can’t be undone."
                    : "This changes every week, not just this one."}
                </b>{" "}
                Workouts you’ve done stay in your history.
                {runModeWithPlan(profile, programState) !== "freeform" &&
                  " Coming runs may move to fit."}
              </p>
            </div>
          ) : (
            <div key="edit" className="part-in">
              {elsewhere && <div className="mb-3">{elsewhere}</div>}
              <WeekDays
                week={week}
                chosen={chosen}
                disabled={saving || sourceChanged}
                onChoose={(day) => {
                  if (day === chosen) return;
                  haptic("select");
                  setChosen(day);
                }}
              />
              <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className="text-h3 font-bold">{DAY_NAMES[chosen]}</h3>
                {was && now && was.type !== now.type && (
                  <p className="part-in text-sm text-muted-foreground">
                    {`Was ${SCHEDULE_TYPE_LABEL[was.type].toLowerCase()}`}
                  </p>
                )}
              </div>
              <SegmentedControl
                layout="fill-wrap"
                className="mt-[10px]"
                ariaLabel={`What ${DAY_NAMES[chosen]} is`}
                options={KINDS.map((kind) => ({
                  value: kind,
                  label: SCHEDULE_TYPE_LABEL[kind],
                }))}
                value={now?.type}
                onChange={(kind) => handleDayChange(chosen, kind)}
                disabled={saving || sourceChanged}
              />
              <dl
                aria-label="Your week in numbers"
                className={cardClasses({
                  size: "compact",
                  tone: "flat",
                  className:
                    "mt-4 mb-0 grid grid-cols-3 px-0 @max-[15em]:grid-cols-1 @max-[15em]:gap-y-1 @max-[15em]:px-4",
                })}
              >
                <Count
                  name="Lifts"
                  from={scheduleAtOpen.filter(isLift).length}
                  to={schedule.filter(isLift).length}
                  tone="text-lifting-strong"
                />
                <Count
                  name="Runs"
                  from={scheduleAtOpen.filter(isRun).length}
                  to={schedule.filter(isRun).length}
                  tone="text-running-strong"
                />
                <Count
                  name="Active days"
                  from={scheduleAtOpen.filter(isActive).length}
                  to={schedule.filter(isActive).length}
                />
              </dl>
              <Collapse open={scheduleError !== null || rebuildsLifts}>
                <p
                  role={scheduleError ? "alert" : undefined}
                  className={cn(
                    "px-1 pt-3 text-sm leading-snug",
                    scheduleError
                      ? "font-semibold text-warning-strong"
                      : "text-muted-foreground"
                  )}
                >
                  {scheduleError ?? (
                    <>
                      <b className="font-semibold text-foreground">
                        {schedule.filter(isLift).length === 1
                          ? "One lift day needs a new lift plan."
                          : `${Counted(schedule.filter(isLift).length)} lift days need a new lift plan.`}
                      </b>{" "}
                      You’ll check it before it’s saved.
                    </>
                  )}
                </p>
              </Collapse>
            </div>
          )}
        </FollowHeight>
        {/* Pinned, so the way on is never out of sight. In the largest text
            on the narrowest phone they would cover half the sheet, and there
            they scroll with it. */}
        <div className="sticky bottom-0 -mx-[16px] bg-background px-[16px] pt-[6px] pb-2 @max-[9em]:static">
          {onReview ? (
            <>
              <Button
                variant="neutral"
                size="lg"
                fullWidth
                onClick={() => void save()}
                disabled={
                  saving ||
                  sourceChanged ||
                  !changed ||
                  !preview ||
                  scheduleError !== null
                }
                loading={saving}
              >
                {pendingLiftDays !== null ? "Save and rebuild" : "Save changes"}
              </Button>
              <Button
                variant="ghost"
                fullWidth
                className="mt-1 text-base text-muted-foreground"
                onClick={onClose}
                disabled={saving}
              >
                Keep current week
              </Button>
            </>
          ) : (
            <Button
              variant="neutral"
              size="lg"
              fullWidth
              onClick={
                !changed ? onClose : review ? openReview : () => void save()
              }
              disabled={
                changed && (saving || sourceChanged || scheduleError !== null)
              }
              loading={saving}
            >
              {!changed ? "Done" : review ? "Review changes" : "Save changes"}
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={discard}
        overSheet
        title="Discard your changes?"
        description="Your week stays as it was."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setDiscard(false);
          onClose();
        }}
        onCancel={() => setDiscard(false)}
      />
    </BottomSheet>
  );
}

/** One of the week's three numbers. A change shows what it was before the
 *  arrow and rolls to what it is. */
function Count({
  name,
  from,
  to,
  tone,
}: {
  name: string;
  from: number;
  to: number;
  tone?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col-reverse justify-end px-1 text-center not-first:border-l not-first:border-border @max-[15em]:flex-row @max-[15em]:items-baseline @max-[15em]:justify-between @max-[15em]:px-0 @max-[15em]:not-first:border-l-0">
      <dt className="mt-1 text-sm text-muted-foreground">{name}</dt>
      <dd
        className={cn(
          "m-0 flex h-[1.15em] items-center justify-center gap-1 font-figure text-2xl font-bold leading-none tabular-nums",
          tone
        )}
      >
        {from !== to && (
          <span className="part-in flex items-center gap-1 text-base font-semibold leading-none text-muted-foreground">
            {from}
            <ArrowRight aria-label="to" className="size-[16px]" />
          </span>
        )}
        <RollingNumber value={to} />
      </dd>
    </div>
  );
}

function Changes({ children }: { children: ReactNode }) {
  return (
    <ul
      aria-label="What changes"
      className={cardClasses({
        size: "compact",
        tone: "flat",
        className:
          "m-0 list-none px-4 py-0 *:row-divider *:[--row-end:0px] *:[--row-start:0px]",
      })}
    >
      {children}
    </ul>
  );
}

function Change({
  name,
  from,
  to,
}: {
  name: string;
  /** None when the two would read the same: `to` says what is new. */
  from?: string;
  to: string;
}) {
  return (
    <li className="flex min-h-[50px] flex-wrap items-center justify-between gap-x-3 py-2.5">
      <span className="text-muted-foreground">{name}</span>
      {/* A long plan name ("Push / Pull / Legs ×2") takes a line of its own,
          with the arrow before what is new. */}
      <span className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-1.5 text-right font-semibold">
        {from !== undefined && (
          <span className="min-w-0 font-medium text-muted-foreground">
            {from}
          </span>
        )}
        <span className="flex min-w-0 items-center gap-1.5">
          {from !== undefined && (
            <ArrowRight
              aria-label="to"
              className="size-[16px] shrink-0 text-muted-foreground"
            />
          )}
          <span className="min-w-0">{to}</span>
        </span>
      </span>
    </li>
  );
}

function CountChange({
  name,
  from,
  to,
}: {
  name: string;
  from: number;
  to: number;
}) {
  if (from === to) return null;
  return <Change name={name} from={String(from)} to={String(to)} />;
}

/** Two and three lift days are both Full Body: the plan is new, its name is
 *  not. */
function PlanChange({ from, to }: { from: string; to: string }) {
  return from === to ? (
    <Change name="Lift plan" to={`New ${to}`} />
  ) : (
    <Change name="Lift plan" from={from} to={to} />
  );
}
