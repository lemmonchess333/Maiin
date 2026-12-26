/**
 * A race with no build week left, for someone back from a break (D3,
 * `nearRace.ts`). Opened by the fell-behind sheet in place of its realign,
 * which changes nothing once every week left is taper, and by Train's
 * notice.
 *
 * It asks "Have you been ill?" first. A yes asks about a fever or chest
 * symptoms in the last seven days, and a yes to that says not to race and
 * offers only moving the race or skipping it. Someone whose runs are off
 * because they are ill (D2) has answered both already, and someone
 * whose runs are off because it hurts to run is offered no easy race. One
 * running easily with something sore goes straight to the race, and one with
 * a cold is asked about the fever first.
 *
 * The answers are a health detail: they choose what this sheet shows, and
 * are neither saved nor sent (docs/data-model.md). A yes to the fever leaves
 * the plan's runs as they were, so it offers to take them off, which is the
 * Adjust sheet's to ask and to save ("I'm ill", D2).
 */
import { useEffect, useRef, useState } from "react";
import { RunIcon } from "@/components/icons/TroposIcons";
import SectionLabel from "@/components/ui/SectionLabel";
import { ChoiceSheet, type Choice } from "@/components/ui/ChoiceSheet";
import {
  raceIsInLine,
  SYMPTOM_FREE_DAYS,
  type NearRace,
} from "@/features/program/nearRace";
import {
  track as trackLifecycleEvent,
  type ReturnChoice,
  type ReturnSurface,
} from "@/lib/lifecycleAnalytics";
import { WELCOME_BACK_DAYS } from "@/features/program/liftLayoff";
import { ILL_WEEK_PATH, PAUSE_SAFETY } from "@/lib/runPause";

/** Where moving the race and skipping it go: the run plan, on the race as
 *  it stands, or on a plan with no race date. */
export const MOVE_RACE_PATH = "/settings/run-plan";
export const SKIP_RACE_PATH = "/settings/run-plan?goal=keep_fit";

type Step = "ill" | "symptoms" | "unwell" | "hurts" | "choices";

const firstStep = (race: NearRace): Step =>
  race.said === "ill"
    ? "unwell"
    : race.said === "hurts"
      ? "hurts"
      : race.said === "sore"
        ? "choices"
        : race.said === "cold"
          ? "symptoms"
          : "ill";

interface NearRaceSheetProps {
  open: boolean;
  onClose: () => void;
  race: NearRace;
  /** Save that the race will be run easy; throws when it didn't land. */
  onRunEasy: () => Promise<void>;
  /** Open the run plan at `path`. The caller settles what opened this. */
  onEditPlan: (path: string) => void;
  /** "Not now". */
  onNotNow: () => Promise<unknown>;
  /** What opened it, for `return_choice`; null from Train, which is not a
   *  return surface. */
  surface: ReturnSurface | null;
}

export default function NearRaceSheet({
  open,
  onClose,
  race,
  onRunEasy,
  onEditPlan,
  onNotNow,
  surface,
}: NearRaceSheetProps) {
  const [step, setStep] = useState<Step>(() => firstStep(race));
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    // Asked afresh each time it opens.
    if (open) setStep(firstStep(race));
  }
  // One answer an opening, as the fell-behind sheet reports its own.
  const reported = useRef(false);
  useEffect(() => {
    if (open) reported.current = false;
  }, [open]);
  const report = (choice: ReturnChoice) => {
    if (!surface || reported.current) return;
    reported.current = true;
    trackLifecycleEvent("return_choice", { returnSurface: surface, choice });
  };

  const answer = (id: string, label: string, next: Step): Choice => ({
    id,
    label,
    variant: "secondary",
    staysOpen: true,
    onSelect: async () => setStep(next),
  });
  // Said to be sore or down with a cold, moving the race comes first.
  const isHurting = race.said === "sore" || race.said === "cold";
  const runEasy: Choice = {
    id: "run-easy",
    label: "Run it easy",
    pendingLabel: "Saving…",
    variant: isHurting ? "secondary" : "sport",
    onSelect: async () => {
      await onRunEasy();
      report("easy_race");
    },
  };
  const move: Choice = {
    id: "move-race",
    label: "Move my race",
    variant: step === "choices" && !isHurting ? "secondary" : "sport",
    onSelect: async () => {
      report("shift");
      onEditPlan(MOVE_RACE_PATH);
    },
  };
  const skip: Choice = {
    id: "skip-race",
    label: "Skip this race",
    variant: "secondary",
    onSelect: async () => {
      report("skip_race");
      onEditPlan(SKIP_RACE_PATH);
    },
  };
  const takeRunsOff: Choice = {
    id: "runs-off",
    label: "Take my runs off",
    variant: "secondary",
    onSelect: async () => {
      report("skip");
      onEditPlan(ILL_WEEK_PATH);
    },
  };
  const notNow: Choice = {
    id: "skip",
    label: "Not now",
    pendingLabel: "Dismissing…",
    variant: "ghost",
    onSelect: async () => {
      report("skip");
      await onNotNow();
    },
  };

  const line = raceIsInLine(race.daysToRace);
  // A few days are said by the person, in race week (`pausedNearRace`).
  const off =
    race.daysOff < WELCOME_BACK_DAYS
      ? "You’ve just had time off your runs"
      : race.stillAway
        ? `It’s been ${race.daysOff} days since your last run`
        : `You’ve just had ${race.daysOff} days without a run`;
  const why =
    race.said === "sore"
      ? "It still hurts to run, and there’s no time left to build up before the race."
      : race.said === "cold"
        ? "You’ve said you have a cold."
        : race.isShort
          ? "Your longest run in the last month is well short of what you’d built, and there’s no time left to build up before the race."
          : `${off}, and there’s no time left to build up before the race.`;
  const words: Record<Step, { heading: string; lines: string[] }> = {
    ill: { heading: "Have you been ill?", lines: [] },
    symptoms: {
      heading: `Any fever or chest symptoms in the last ${SYMPTOM_FREE_DAYS} days?`,
      lines: [],
    },
    unwell: {
      heading: "Don’t race this one",
      lines: [
        "Ask your doctor before you run hard again.",
        PAUSE_SAFETY.ill[1],
      ],
    },
    hurts: {
      heading: "Your runs aren’t back yet",
      lines: [
        "Moving the race gives you time to come back to it.",
        PAUSE_SAFETY.hurts[0],
      ],
    },
    choices: {
      heading: line,
      lines: [
        why,
        "Running it easy means no goal time, and walking is fine.",
        ...(race.said === "sore"
          ? [PAUSE_SAFETY.hurts[0]]
          : race.said === "cold"
            ? [PAUSE_SAFETY.ill[0]]
            : []),
      ],
    },
  };
  const { heading, lines } = words[step];
  let choices: Choice[];
  if (step === "ill")
    choices = [
      answer("ill-no", "No", "choices"),
      answer("ill-yes", "Yes", "symptoms"),
      notNow,
    ];
  else if (step === "symptoms")
    choices = [
      answer("symptoms-no", "No", "choices"),
      answer("symptoms-yes", "Yes", "unwell"),
      notNow,
    ];
  else if (step === "choices")
    choices = isHurting
      ? [move, runEasy, skip, notNow]
      : [runEasy, move, skip, notNow];
  else if (step === "unwell" && race.said !== "ill")
    choices = [move, skip, takeRunsOff, notNow];
  else choices = [move, skip, notNow];
  return (
    <ChoiceSheet
      open={open}
      onClose={() => {
        report("dismissed");
        onClose();
      }}
      title={line.replace(/\.$/, "")}
      description="Decide about your race"
      hideHeader
      choices={choices}
      logTag="nearRace"
    >
      <div className="flex items-start gap-2.5">
        <RunIcon
          className="mt-0.5 size-5 shrink-0 text-running"
          aria-hidden="true"
        />
        <div aria-live="polite">
          <SectionLabel>{step === "choices" ? "Your race" : line}</SectionLabel>
          <p className="mt-0.5 text-base font-semibold text-foreground">
            {heading}
          </p>
        </div>
      </div>
      {lines.map((text) => (
        <p key={text} className="text-sm text-muted-foreground">
          {text}
        </p>
      ))}
    </ChoiceSheet>
  );
}
