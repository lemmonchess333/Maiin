/** The free runner's first day back. The assessment belongs to Home.
 * Selection and preview stay here. Only Start can enter the GPS flow.
 *
 * Someone on a ladder of stages starts its own next session: the short easy
 * run was 20 minutes without a walk for everybody, someone on 90 second runs
 * among them (E2). Three weeks or more away they are asked first where to
 * pick up (`returnQuestion`), a few stages back or where they left off,
 * since the plan had stepped back by itself and said nothing. */
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { m } from "framer-motion";
import { Check, ChevronLeft, X } from "lucide-react";
import MotionMaxRoot from "@/components/MotionMaxRoot";
import BottomSheet, { SheetDisc } from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { unlockSpeech } from "@/lib/speechUnlock";
import { EASE_OUT } from "@/lib/motion";
import { haptic } from "@/lib/haptic";
import type { UserProfile } from "@/lib/auth";
import { isRunWalkTemplateId, RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { runSessionAbout } from "@/lib/runSessionAbout";
import { HOME_PHOTOS, runPhoto } from "@/lib/homePhotos";
import { localDateString } from "@/lib/dateHelpers";
import daybreak from "@/assets/plan/return-daybreak.svg";
import {
  RETURN_RUN_TEMPLATE_ID,
  returnGap,
} from "@/features/program/runReturn";
import {
  ladderRun,
  returnQuestion,
  type ReturnQuestion,
  type ReturnStage,
} from "@/features/program/ladderChoice";
import type { ProgramOutcome } from "@/features/program/programOutcome";
import type { ProgramState } from "@/features/program/programTypes";
import {
  track as trackLifecycleEvent,
  type ReturnChoice,
} from "@/lib/lifecycleAnalytics";

interface RunReturnSheetProps {
  open: boolean;
  onClose: () => void;
  onEasyRun: (templateId: string) => void;
  daysAway: number;
  templateId?: string;
  planned?: { id: string; name?: string | null; dose: string | null };
  todayKey?: string;
  firstName?: string;
  lastRunTemplateId?: string;
  profile?: UserProfile | null;
  programState?: ProgramState | null;
  /** E2: write the stage chosen. A refusal is said by the writer. */
  returnToStage?: (
    choice: ReturnStage,
    daysAway: number
  ) => Promise<ProgramOutcome>;
}

const template = (id?: string) => RUN_TEMPLATES.find((run) => run.id === id);
const short = template(RETURN_RUN_TEMPLATE_ID)!;

export default function RunReturnSheet(props: RunReturnSheetProps) {
  const { programState, profile, daysAway, returnToStage } = props;
  const todayKey = props.todayKey ?? localDateString();
  // Answered, the sheet goes on to the run, whatever the plan reads next. It
  // is held out here: the plan just rebuilt changes the offer's key.
  const [answered, setAnswered] = useState(false);
  const question =
    answered || !returnToStage
      ? null
      : returnQuestion(programState, profile, todayKey, daysAway);
  // With no run on the plan today, the session of the ladder's stage.
  const templateId =
    ladderRun(programState, profile, todayKey) ?? props.templateId;
  // A changed day or prescription voids the preview, including after a sync.
  return (
    <ReturnOffer
      key={[todayKey, props.planned?.id, templateId].join("/")}
      {...props}
      templateId={templateId}
      todayKey={todayKey}
      question={question}
      answered={answered}
      onAnswer={async (choice) => {
        if ((await returnToStage?.(choice, daysAway))?.status !== "applied")
          return;
        trackLifecycleEvent("return_choice", {
          returnSurface: "run-return",
          choice: choice === "back" ? "stages_back" : "left_off",
        });
        setAnswered(true);
      }}
    />
  );
}

interface ReturnOfferProps extends RunReturnSheetProps {
  todayKey: string;
  question: ReturnQuestion | null;
  /** The question's answer was this opening's one report. */
  answered: boolean;
  onAnswer: (choice: ReturnStage) => Promise<void>;
}

function ReturnOffer({
  open,
  onClose,
  onEasyRun,
  daysAway,
  planned,
  templateId,
  firstName,
  todayKey,
  lastRunTemplateId,
  question,
  answered,
  onAnswer,
}: ReturnOfferProps) {
  const [shortSelected, setShortSelected] = useState(false);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState<ReturnStage | null>(null);
  const settled = useRef(false);
  useEffect(() => {
    if (open) settled.current = false;
  }, [open]);
  const reduce = useReducedMotion();
  const scope = useId();
  const last = template(lastRunTemplateId);
  const scheduled = template(planned?.id);
  const defaultRun = scheduled ?? template(templateId) ?? short;
  // Twenty minutes without a walk is not the easier run on a ladder.
  const walks = isRunWalkTemplateId(defaultRun.id);
  const compare = !!scheduled && scheduled.id !== short.id && !walks;
  const runs = compare ? [defaultRun, short] : [defaultRun];
  const plannedPhoto = runPhoto(defaultRun.type, todayKey);
  const choices = runs.map((run, index) => ({
    ...run,
    name: (index === 0 && scheduled && planned?.name) || run.name,
    detail:
      (index === 0 && scheduled && planned?.dose) ||
      (run.id === short.id
        ? `${run.estimatedDuration} min · No distance target`
        : `${run.estimatedDuration} min`),
    photo:
      index === 0
        ? plannedPhoto
        : HOME_PHOTOS.easy.find((src) => src !== plannedPhoto)!,
  }));
  const selected = choices[shortSelected && compare ? 1 : 0];
  const close = (choice: ReturnChoice, start = false) => {
    if (settled.current) return;
    settled.current = true;
    // Voice unlock must share the Start tap, never a Preview or selection.
    if (start) unlockSpeech();
    if (!answered)
      trackLifecycleEvent("return_choice", {
        returnSurface: "run-return",
        choice,
      });
    onClose();
    if (start) onEasyRun(selected.id);
  };
  const photoMotion = { duration: reduce ? 0 : 0.578, ease: EASE_OUT };
  const back = () => setPreview(false);
  const closeSheet = () => close("dismissed");
  const answer = async (choice: ReturnStage) => {
    setSaving(choice);
    try {
      await onAnswer(choice);
    } finally {
      setSaving(null);
    }
  };
  return (
    <BottomSheet
      open={open}
      onOpenChange={(v) => {
        if (!v) closeSheet();
      }}
      onBack={preview ? back : undefined}
      title="Welcome back"
      description={
        question ? "Where to pick up your plan" : "Choose your first run back"
      }
      hideHeader
      maxHeight="max-h-[95dvh]"
      className="overflow-hidden"
    >
      <MotionMaxRoot>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4">
          <div className="relative isolate -mx-4 flex min-h-[clamp(205px,38svh,385px)] flex-col justify-between overflow-hidden bg-black p-4 text-white">
            {preview ? (
              <m.img
                src={selected.photo}
                alt=""
                layoutId={reduce ? undefined : scope + selected.id}
                transition={photoMotion}
                className="absolute inset-0 size-full object-cover object-[50%_30%]"
              />
            ) : (
              <img
                src={daybreak}
                className="absolute inset-0 size-full object-cover object-[50%_38%]"
                alt=""
              />
            )}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-linear-to-t from-black/90 via-black/10 to-transparent"
            />
            <div className="relative dark on-photo flex items-center justify-between">
              {preview ? (
                <SheetDisc label="Back" icon={ChevronLeft} onClick={back} />
              ) : (
                <span />
              )}
              <SheetDisc label="Close" icon={X} onClick={closeSheet} />
            </div>
            <div
              className="relative mt-14"
              aria-live="polite"
              aria-atomic="true"
            >
              <h2
                className="photo-hero__title text-white text-pretty wrap-anywhere"
                style={
                  {
                    "--title-size": "2.5rem",
                    "--title-cap": "3.5rem",
                    "--title-fit": "11vw",
                  } as CSSProperties
                }
              >
                {preview
                  ? selected.name
                  : firstName
                    ? `Welcome back, ${firstName}`
                    : "Welcome back"}
              </h2>
              <p className="mt-2 text-sm text-white">
                <InlineNumerals>
                  {preview
                    ? selected.detail
                    : last
                      ? `Your last run was ${last.name}, ${returnGap(daysAway)} ago.`
                      : `It’s been ${returnGap(daysAway)} since your last run`}
                </InlineNumerals>
              </p>
            </div>
          </div>
          <div className="space-y-3 py-4">
            {question ? (
              <p className="text-base text-pretty">
                Where do you want to pick up? Going back a little first is the
                gentler way in.
              </p>
            ) : preview ? (
              <p className="text-base text-pretty">
                {selected.id === short.id
                  ? "Run at a pace you could talk at. There’s no distance to reach."
                  : selected.description}
              </p>
            ) : compare ? (
              <div
                className="space-y-3"
                role="group"
                aria-label="Choose today’s run"
              >
                {choices.map((run, i) => {
                  const picked = run.id === selected.id;
                  return (
                    <Button
                      key={run.id}
                      fullWidth
                      variant="ghost"
                      aria-pressed={picked}
                      className="relative justify-start gap-3 rounded-xl bg-card surface-flat p-3 text-left"
                      onClick={() => {
                        if (!picked) haptic("select");
                        setShortSelected(i === 1);
                      }}
                    >
                      {picked && (
                        <m.span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-xl border-2 border-foreground"
                          layoutId={reduce ? undefined : scope + "outline"}
                          transition={{
                            duration: reduce ? 0 : 0.32,
                            ease: EASE_OUT,
                          }}
                        />
                      )}
                      <m.img
                        alt=""
                        src={run.photo}
                        layoutId={reduce ? undefined : scope + run.id}
                        transition={photoMotion}
                        className="size-14 shrink-0 rounded-lg object-cover"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-normal text-muted-foreground">
                          {i === 0 ? "Today’s plan" : "Take it easy"}
                        </span>
                        <span className="block text-base font-semibold">
                          {run.name}
                        </span>
                        <span className="block text-sm font-normal text-muted-foreground">
                          {run.detail}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={
                          picked
                            ? "rounded-full bg-foreground p-1 text-background"
                            : "size-6 rounded-full border border-muted-foreground"
                        }
                      >
                        {picked && <Check className="size-4" />}
                      </span>
                    </Button>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-pretty">
                <InlineNumerals>
                  {walks
                    ? `Pick up with ${selected.name}. ${runSessionAbout(defaultRun).what}`
                    : defaultRun.id === short.id
                      ? `A short, easy run is a good way back in: ${defaultRun.estimatedDuration} minutes at a pace you could talk at.`
                      : `Your plan starts you back easy: ${defaultRun.estimatedDuration} minutes at a pace you could talk at.`}
                </InlineNumerals>
              </p>
            )}
          </div>
          {/* Three answers of two lines each: they scroll with the question,
              or at large text they cover it. */}
          {question && (
            <StageChoice
              question={question}
              saving={saving}
              onAnswer={answer}
              onSkip={() => close("skip")}
            />
          )}
        </div>
        {!question && (
          <div className="space-y-1 px-4 pb-2 pt-2">
            <Button
              fullWidth
              variant="neutral"
              size="lg"
              onClick={() => {
                if (compare && !preview) {
                  setPreview(true);
                  return;
                }
                close(
                  selected.id === short.id || !compare
                    ? "easy_run"
                    : "acknowledge",
                  true
                );
              }}
            >
              {compare
                ? `${preview ? "Start" : "Preview"} ${selected.name}`
                : walks
                  ? `Start ${selected.name}`
                  : "Start with an easy run"}
            </Button>
            <Button
              fullWidth
              variant="ghost"
              onClick={preview ? back : () => close("skip")}
            >
              {preview ? "Back to choices" : "Not now"}
            </Button>
          </div>
        )}
      </MotionMaxRoot>
    </BottomSheet>
  );
}

/** Where to pick up: each answer names the session it goes on to. */
function StageChoice({
  question,
  saving,
  onAnswer,
  onSkip,
}: {
  question: ReturnQuestion;
  saving: ReturnStage | null;
  onAnswer: (choice: ReturnStage) => Promise<void>;
  onSkip: () => void;
}) {
  const answers = [
    {
      choice: "back",
      variant: "neutral",
      label:
        question.leftOff.stage - question.back.stage === 1
          ? "Start a stage back"
          : "Start a few stages back",
      session: template(question.back.templateId)?.name,
    },
    {
      choice: "left-off",
      variant: "secondary",
      label: "Where I left off",
      session: template(question.leftOff.templateId)?.name,
    },
  ] as const;
  return (
    <div className="space-y-2 pb-2">
      {answers.map(({ choice, variant, label, session }) => (
        <Button
          key={choice}
          fullWidth
          variant={variant}
          size="lg"
          disabled={saving !== null}
          onClick={() => void onAnswer(choice)}
        >
          {saving === choice ? (
            "Saving…"
          ) : (
            <span>
              <span className="block">{label}</span>
              <span className="block text-sm font-normal">{session}</span>
            </span>
          )}
        </Button>
      ))}
      <Button
        fullWidth
        variant="ghost"
        disabled={saving !== null}
        onClick={onSkip}
      >
        Not now
      </Button>
    </div>
  );
}
