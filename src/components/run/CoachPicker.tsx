import { useId, useRef, type KeyboardEvent } from "react";
import { Check, Play, Square } from "lucide-react";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { useVoicePreview } from "@/hooks/useVoicePreview";
import { COACHES, type CoachVoice } from "@/lib/coachVoice";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/** What the picker says about the two coaches: they are not people. */
export const AI_VOICES_LINE = `${COACHES.map((c) => c.name).join(" and ")} are AI voices.`;

const PHONE_VOICE = {
  id: "phone",
  name: "Phone’s voice",
  about: "The one built into your phone",
} as const;

/**
 * Who calls your sessions: each voice with a play button to hear it, and a tick
 * on the one chosen. `withPhone` adds the phone's own voice, which Settings
 * offers and the question before a first session does not. `sample` is what
 * the play button says, a run's split unless given.
 */
export default function CoachPicker({
  value,
  onChange,
  withPhone = false,
  sample,
  className,
}: {
  value: CoachVoice;
  onChange: (next: CoachVoice) => void;
  withPhone?: boolean;
  sample?: string;
  className?: string;
}) {
  const groupId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const preview = useVoicePreview(sample);
  const voices: readonly { id: CoachVoice; name: string; about: string }[] =
    withPhone ? [...COACHES, PHONE_VOICE] : COACHES;

  function select(index: number) {
    const next = voices[index];
    refs.current[index]?.focus();
    if (next.id === value) return;
    haptic("select");
    onChange(next.id);
  }

  function onKeyDown(e: KeyboardEvent, index: number) {
    const step =
      e.key === "ArrowDown" || e.key === "ArrowRight"
        ? 1
        : e.key === "ArrowUp" || e.key === "ArrowLeft"
          ? -1
          : 0;
    if (step === 0) return;
    e.preventDefault();
    select((index + step + voices.length) % voices.length);
  }

  return (
    <div
      role="radiogroup"
      aria-label="Coach"
      className={cn("divide-y divide-border/40", className)}
    >
      {voices.map((voice, index) => {
        const selected = voice.id === value;
        const playing = preview.playing === voice.id;
        const id = `${groupId}-${voice.id}`;
        return (
          <div key={voice.id} className="flex items-center gap-1 pl-2">
            <IconButton
              aria-label={playing ? `Stop ${voice.name}` : `Hear ${voice.name}`}
              variant="ghost"
              className="rounded-full bg-muted text-foreground hover:bg-muted hover:text-foreground"
              onClick={() => preview.toggle(voice.id)}
              icon={
                playing ? (
                  <Square
                    className="size-3.5 fill-current"
                    aria-hidden="true"
                  />
                ) : (
                  <Play
                    className="size-4 translate-x-px fill-current"
                    aria-hidden="true"
                  />
                )
              }
            />
            <Button
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              variant="ghost"
              fullWidth
              role="radio"
              aria-checked={selected}
              aria-labelledby={`${id}-name`}
              aria-describedby={`${id}-about`}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(index)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className="h-auto min-h-[60px] min-w-0 flex-1 justify-start gap-3 rounded-none py-3 pl-2 pr-[16px] text-left font-normal whitespace-normal hover:bg-muted/35"
            >
              <span className="min-w-0 flex-1">
                <span
                  id={`${id}-name`}
                  className="block text-sm font-semibold text-foreground leading-tight"
                >
                  {voice.name}
                </span>
                <span
                  id={`${id}-about`}
                  className="mt-0.5 block text-xs text-muted-foreground leading-snug"
                >
                  {voice.about}
                </span>
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                  selected
                    ? "bg-foreground text-background"
                    : "border border-border/80 bg-transparent"
                )}
              >
                {selected && <Check className="size-3" strokeWidth={2.75} />}
              </span>
            </Button>
          </div>
        );
      })}
    </div>
  );
}
