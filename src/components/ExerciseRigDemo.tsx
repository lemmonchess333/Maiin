import { Suspense } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { getFormBeats, getFormPlayback } from "@/lib/formGuides";
import { getFormArtFraming } from "@/lib/formArtFraming";
import { getFormMotion } from "@/lib/formMotion";
import ExerciseFormFrames from "@/components/ExerciseFormFrames";
import { Spinner } from "@/components/ui/Spinner";

const LegacyExerciseRigDemo = lazyRetry(
  () => import("./LegacyExerciseRigDemo")
);

interface ExerciseRigDemoProps {
  exerciseId: string;
  name: string;
  active?: boolean;
  compact?: boolean;
  tempo?: string;
  onStep?: (index: number) => void;
  stepRequest?: { index: number; serial: number };
}

// A numbered instruction remounts the guide on the chosen drawing. Reveal
// that drawing once if it is off screen. Playback never moves the page.
function revealRequestedStep(stage: HTMLDivElement | null) {
  if (!stage) return;
  const { top, bottom } = stage.getBoundingClientRect();
  if (top >= 0 && bottom <= window.innerHeight) return;
  stage.scrollIntoView({ block: "center", behavior: "instant" });
  stage.parentElement
    ?.querySelector<HTMLElement>('[role="slider"]')
    ?.focus({ preventScroll: true });
}

/** A supplied sequence owns its playback, including loading and errors. */
export default function ExerciseRigDemo(props: ExerciseRigDemoProps) {
  const beats = getFormBeats(props.exerciseId);
  if (beats?.every((beat) => beat.image)) {
    return (
      <ExerciseFormFrames
        key={`${props.exerciseId}-${props.stepRequest?.serial ?? 0}`}
        beats={beats}
        name={props.name}
        framing={getFormArtFraming(props.exerciseId)}
        motion={getFormMotion(props.exerciseId)}
        active={props.active}
        compact={props.compact}
        onStep={props.onStep}
        initialIndex={props.stepRequest?.index}
        stageRef={
          props.stepRequest && props.active !== false
            ? revealRequestedStep
            : undefined
        }
        autoPlay={!props.stepRequest}
        loop={getFormPlayback(props.exerciseId) === "cycle"}
      />
    );
  }
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-12">
          <Spinner label="Loading exercise demo" />
        </div>
      }
    >
      <LegacyExerciseRigDemo key={props.exerciseId} {...props} />
    </Suspense>
  );
}
