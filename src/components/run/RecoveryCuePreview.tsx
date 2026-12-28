import { Headphones, Play, Square } from "lucide-react";
import Button from "@/components/ui/Button";
import { useVoicePreview } from "@/hooks/useVoicePreview";
import { coachVoiceOf, type CoachVoice } from "@/lib/coachVoice";
import type { SessionSegment } from "@/lib/runSegments";
import { haptic } from "@/lib/haptic";
import { formatDuration } from "@/utils/formatters";
import IntervalRhythm from "./IntervalRhythm";

/** Keep preview in the audio player, never the run-start path. A change
 * to the prescribed line or voice stops the old sample on unmount. */
export default function RecoveryCuePreview({
  segments,
  voice,
  enabled,
  showRhythm = false,
}: {
  segments: readonly SessionSegment[];
  voice?: CoachVoice | null;
  enabled: boolean;
  showRhythm?: boolean;
}) {
  const cue = segments.find(
    (step) => step.type === "recovery" && step.cue
  )?.cue;
  if (!cue) return null;
  const coach = coachVoiceOf(voice);
  return (
    <div className="rounded-xl surface-flat bg-card p-3 space-y-3">
      {showRhythm && <Plan segments={segments} />}
      <Sample key={coach + cue} voice={coach} line={cue} enabled={enabled} />
    </div>
  );
}

function Plan({ segments }: { segments: readonly SessionSegment[] }) {
  const work = segments.filter(
    (s) => s.type === "moderate" || s.type === "hard"
  );
  const rest = segments.filter((s) => s.type === "recovery");
  const describe = (
    segment: SessionSegment | undefined,
    count: number,
    label: string
  ) =>
    segment?.target.kind === "duration"
      ? `${count > 1 ? `${count} × ` : ""}${formatDuration(segment.target.seconds, { seconds: true })} ${label}`
      : null;
  // Only collapse a genuinely repeating step. For distance efforts, the
  // launch page already names the distance above these marks.
  const repeated = (steps: SessionSegment[], label: string) => {
    const first = steps[0]?.target;
    return first?.kind === "duration" &&
      steps.every(
        (s) =>
          s.target.kind === "duration" && s.target.seconds === first.seconds
      )
      ? describe(steps[0], steps.length, label)
      : null;
  };
  const line = [
    describe(
      segments.find((s) => s.type === "warmup"),
      1,
      "warm-up"
    ),
    repeated(work, "work"),
    repeated(rest, "recovery"),
    describe(
      segments.find((s) => s.type === "cooldown"),
      1,
      "cool-down"
    ),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="space-y-2">
      <IntervalRhythm segments={segments} />
      {line && (
        <p className="text-xs text-muted-foreground text-pretty">{line}</p>
      )}
    </div>
  );
}

function Sample({
  voice,
  line,
  enabled,
}: {
  voice: CoachVoice;
  line: string;
  enabled: boolean;
}) {
  const { playing, toggle } = useVoicePreview(line);
  const active = playing === voice;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Headphones
        aria-hidden="true"
        className="size-5 shrink-0 text-running-strong"
      />
      <div aria-live="polite" className="grid flex-1 basis-32 text-sm">
        {/* Both labels size the row, so Start stays still while listening. */}
        <div
          aria-hidden={active}
          className="col-start-1 row-start-1 self-center transition-opacity motion-reduce:transition-none"
          style={{
            opacity: active ? 0 : 1,
            transitionDuration: active ? "205ms" : "225ms",
          }}
        >
          <p className="font-semibold text-foreground">Voice cues</p>
          <p className="text-muted-foreground">
            {enabled ? "At each change" : "Off during the run"}
          </p>
        </div>
        <p
          aria-hidden={!active}
          className="col-start-1 row-start-1 self-center font-semibold text-foreground transition-opacity motion-reduce:transition-none"
          style={{
            opacity: active ? 1 : 0,
            transitionDuration: active ? "205ms" : "225ms",
          }}
        >
          {line}
        </p>
      </div>
      <Button
        type="button"
        variant="secondary"
        className="ml-auto min-w-[112px] rounded-full"
        aria-label={active ? "Stop preview" : "Preview recovery cue"}
        leftIcon={
          active ? (
            <Square className="size-3 fill-current" aria-hidden="true" />
          ) : (
            <Play className="size-3 fill-current" aria-hidden="true" />
          )
        }
        onClick={() => {
          haptic("light");
          toggle(voice);
        }}
      >
        {active ? "Stop" : "Preview"}
      </Button>
    </div>
  );
}
