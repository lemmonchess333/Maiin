import StageReturnSheet, { type StageReturnProps } from "./StageReturnSheet";
import { ladderPlace } from "@/features/program/ladderChoice";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
/** The free runner's first day back. The assessment belongs to Home.
 * Selection and preview stay here. Only Start can enter the GPS flow. */
import { useEffect, useId, useRef, useState } from "react";
import { m } from "framer-motion";
import { Check } from "lucide-react";
import RunReturnFrame from "./RunReturnFrame";
import Button from "@/components/ui/Button";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { unlockSpeech } from "@/lib/speechUnlock";
import { EASE_OUT } from "@/lib/motion";
import { haptic } from "@/lib/haptic";
import { isRunWalkTemplateId, RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { runSessionAbout } from "@/lib/runSessionAbout";
import { HOME_PHOTOS, runPhoto } from "@/lib/homePhotos";
import { localDateString } from "@/lib/dateHelpers";
import { RETURN_RUN_TEMPLATE_ID } from "@/features/program/runReturn";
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
}

const template = (id?: string) => RUN_TEMPLATES.find((run) => run.id === id);
const short = template(RETURN_RUN_TEMPLATE_ID)!;

export default function RunReturnSheet(
  props:
    | RunReturnSheetProps
    | StageReturnProps
    | (RunReturnSheetProps & StageReturnProps)
) {
  if (
    "onStart" in props &&
    (!("onEasyRun" in props) ||
      ladderPlace(
        props.programState,
        props.profile,
        localWeekKey(parseLocalDate(props.todayKey))
      ))
  ) {
    return <StageReturnSheet {...props} />;
  }
  // A changed day or prescription voids the preview, including after a sync.
  return (
    <ReturnOffer
      key={[props.todayKey, props.planned?.id, props.templateId].join("/")}
      {...props}
    />
  );
}

function ReturnOffer({
  open,
  onClose,
  onEasyRun,
  daysAway,
  planned,
  templateId,
  firstName,
  todayKey = localDateString(),
  lastRunTemplateId,
}: RunReturnSheetProps) {
  const [shortSelected, setShortSelected] = useState(false);
  const [preview, setPreview] = useState(false);
  const settled = useRef(false);
  useEffect(() => {
    if (open) settled.current = false;
  }, [open]);
  const reduce = useReducedMotion();
  const scope = useId();
  const scheduled = template(planned?.id);
  const defaultRun = scheduled ?? template(templateId) ?? short;
  // A continuous 20 minutes is harder than a run-walk session.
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
  return (
    <RunReturnFrame
      open={open}
      onClose={closeSheet}
      description="Choose your first run back"
      firstName={firstName}
      daysAway={daysAway}
      lastRunTemplateId={lastRunTemplateId}
      preview={
        preview
          ? {
              name: selected.name,
              detail: selected.detail,
              photo: selected.photo,
              layoutId: reduce ? undefined : scope + selected.id,
              transition: photoMotion,
              back,
            }
          : undefined
      }
      footer={
        <>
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
        </>
      }
    >
      {preview ? (
        <p className="text-base text-pretty">
          {selected.id === short.id
            ? "Run at a pace you could talk at. There’s no distance to reach."
            : selected.description}
        </p>
      ) : compare ? (
        <div className="space-y-3" role="group" aria-label="Choose today’s run">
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
    </RunReturnFrame>
  );
}
