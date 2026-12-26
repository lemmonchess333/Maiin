import "./VoiceClip.css";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Pause, Play } from "lucide-react";
import { clsx } from "clsx";

/** One clip speaks at a time: a second one stops the first. */
let speaking: HTMLAudioElement | null = null;

/**
 * One of the app's coaches saying one line. The clip is fetched on the
 * press and never before; its words are printed under it, so nothing is
 * only in the sound. Say `AI_VOICES` (`copy.ts`) wherever one stands.
 */
export default function VoiceClip({
  src,
  peaks,
  who,
  about,
  words,
  className,
}: {
  src: string;
  /** The clip's loudness from start to end, 0 to 1, about 48 of them. */
  peaks: readonly number[];
  who: string;
  /** "Warm and upbeat". */
  about?: string;
  words: string;
  className?: string;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [said, setSaid] = useState(0);

  useEffect(
    () => () => {
      audio.current?.pause();
    },
    []
  );

  const press = () => {
    if (playing) {
      audio.current?.pause();
      return;
    }
    let clip = audio.current;
    if (!clip) {
      clip = new Audio(src);
      const at = clip;
      at.addEventListener("play", () => setPlaying(true));
      at.addEventListener("pause", () => setPlaying(false));
      at.addEventListener("ended", () => setSaid(1));
      at.addEventListener("timeupdate", () => {
        if (at.duration > 0) setSaid(at.currentTime / at.duration);
      });
      audio.current = clip;
    }
    if (speaking !== clip) speaking?.pause();
    speaking = clip;
    // A browser that will not play says so here; the words are on the card.
    clip.play().catch(() => setPlaying(false));
  };

  return (
    <button
      type="button"
      className={clsx("voice-clip", className)}
      aria-label={`${playing ? "Pause" : "Play"} ${[who, about].filter(Boolean).join(" ")}: ${words}`}
      onClick={press}
    >
      <span className="voice-clip-play" aria-hidden="true">
        {playing ? (
          <Pause className="size-[20px]" fill="currentColor" strokeWidth={0} />
        ) : (
          <Play
            className="size-[20px] translate-x-px"
            fill="currentColor"
            strokeWidth={0}
          />
        )}
      </span>
      <span>
        <span className="block text-base text-muted-foreground">
          <b className="font-semibold text-foreground">{who}</b> {about}
        </span>
        <span className="block text-lg text-pretty">“{words}”</span>
      </span>
      <span className="voice-clip-wave col-start-2" aria-hidden="true">
        {peaks.map((peak, i) => (
          <i
            key={i}
            style={{ "--peak": peak } as CSSProperties}
            data-said={i / peaks.length < said ? "" : undefined}
          />
        ))}
      </span>
    </button>
  );
}
