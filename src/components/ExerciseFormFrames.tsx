import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useFormClip } from "@/hooks/useFormClip";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { joinFacts } from "@/utils/formatters";
import type { FormBeat } from "@/lib/formGuides";
import type { FormArtFraming } from "@/lib/formArtFraming";
import type { FormArtComposite } from "@/lib/formArtComposites";
import type { FormMotion } from "@/lib/formMotion";
import { sheetSize } from "@/lib/heroMotion";

interface Props {
  beats: readonly FormBeat[];
  name: string;
  framing?: FormArtFraming;
  composite?: FormArtComposite;
  /** The rep as a flipbook, for a lift that has one: the guide then moves
   *  instead of stepping. */
  motion?: FormMotion | null;
  active?: boolean;
  compact?: boolean;
  initialIndex?: number;
  autoPlay?: boolean;
  loop?: boolean;
  onStep?: (index: number) => void;
}

const FRAME_COUNT = 6;
const DRAG_LOCK_PX = 10;

const frameUrl = (path: string) =>
  `${(import.meta.env.BASE_URL || "/").replace(/\/$/, "")}/${path.replace(/^\//, "")}`;

/**
 * A lift's six authored drawings, in order, or its rep in motion where a
 * reviewed flipbook of it exists (`motion`, scripts/art/form-motion.ts).
 * The drawings are what the steps' words describe, so the guide rests on
 * them either way. Never interpolate anatomy here or fall back to a rig: a
 * lift moves only with frames somebody has looked at.
 */
export default function ExerciseFormFrames({
  beats,
  name,
  framing,
  composite,
  motion = null,
  active = true,
  compact = false,
  initialIndex = 0,
  autoPlay = true,
  loop = true,
  onStep,
}: Props) {
  const reducedMotion = useReducedMotion();
  const [index, setIndex] = useState(Math.max(0, Math.min(5, initialIndex)));
  const [playing, setPlaying] = useState(autoPlay);
  const [slow, setSlow] = useState(false);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  const [failed, setFailed] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [visible, setVisible] = useState(() => !document.hidden);
  const dragRef = useRef<{
    kind: "stage" | "track";
    x: number;
    y: number;
    start: number;
    id: number;
    locked: boolean;
    last: number;
  } | null>(null);
  const callback = useRef(onStep);
  useEffect(() => {
    callback.current = onStep;
  }, [onStep]);
  useEffect(() => {
    callback.current?.(index);
  }, [index]);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  const complete =
    beats.length === FRAME_COUNT && beats.every((beat) => Boolean(beat.image));
  const next = (index + 1) % FRAME_COUNT;
  const ready = (frame: number) =>
    Boolean(loaded[frame]) &&
    (composite?.layers
      .filter((layer) => layer.targetIndex === frame)
      .every((layer) => Boolean(loaded[layer.sourceIndex])) ??
      true);
  const currentReady = ready(index);
  const nextReady = ready(next);
  const sequenceEnd = !loop && index === FRAME_COUNT - 1;
  const { ref: clipRef, ...clip } = useFormClip({
    motion: reducedMotion ? null : motion,
    url: motion && frameUrl(motion.sheet.src),
    open: active,
    playing: complete && playing && active && visible,
    slow,
    initialBeat: index,
    onBeat: setIndex,
  });
  // A clip still loading holds the first drawing; one that does not load
  // leaves the guide stepping through them.
  const moves = motion !== null && !reducedMotion && !clip.failed;
  const running =
    !moves &&
    complete &&
    playing &&
    active &&
    visible &&
    !reducedMotion &&
    !sequenceEnd &&
    failed === null;
  // One missing drawing does not stop a rep whose clip is there.
  const missing = clip.ready ? null : failed;
  const drawing = `${clip.rest}-${index}`;
  const [drawn, setDrawn] = useState("");
  const showsClip = clip.ready && drawn !== drawing;
  useEffect(() => {
    if (!running || !currentReady || !nextReady) return;
    const timer = window.setTimeout(() => setIndex(next), slow ? 2400 : 1200);
    return () => window.clearTimeout(timer);
  }, [running, currentReady, nextReady, index, next, slow]);

  if (!complete)
    return (
      <p role="status" className="mt-4 text-muted-foreground">
        This form guide isn’t ready yet.
      </p>
    );

  const clamp = (n: number) => Math.max(0, Math.min(FRAME_COUNT - 1, n));
  const select = (direction: 1 | -1) => {
    const target = (index + direction + FRAME_COUNT) % FRAME_COUNT;
    setPlaying(false);
    setFailed(null);
    setIndex(target);
    clip.stepTo(target, direction);
  };
  const jump = (value: number, from = index) => {
    const target = clamp(value);
    if (target !== from) haptic("tick");
    setPlaying(false);
    setFailed(null);
    setIndex(target);
    clip.restOn(target);
    return target;
  };
  /** A finger moving through the rep: every frame of a clip, or the
   *  nearest drawing. `place` counts positions, with the way between. */
  const drag = (place: number, from: number) => {
    if (!clip.ready) {
      const target = clamp(Math.round(place));
      return target === from ? from : jump(target, from);
    }
    setPlaying(false);
    const target = clip.dragTo(clamp(place));
    if (target !== from) haptic("tick");
    setIndex(target);
    return target;
  };
  const fail = (value: number) => {
    setFailed(value);
    // A clip on its way plays without the drawing that did not come.
    if (!moves) setPlaying(false);
  };
  const beatAt = (e: PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    return width > 0
      ? clamp(Math.floor(((e.clientX - left) / width) * FRAME_COUNT))
      : index;
  };
  const onStageDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.isPrimary)
      dragRef.current = {
        kind: "stage",
        x: e.clientX,
        y: e.clientY,
        start: clip.ready ? clamp(clip.place()) : index,
        id: e.pointerId,
        locked: false,
        last: index,
      };
  };
  const onStageMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = dragRef.current;
    if (!g || g.kind !== "stage" || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.locked) {
      if (Math.abs(dy) > DRAG_LOCK_PX && Math.abs(dy) > Math.abs(dx)) {
        dragRef.current = null;
        return;
      }
      if (
        Math.abs(dx) < (e.pointerType === "mouse" ? 6 : DRAG_LOCK_PX) ||
        Math.abs(dx) < Math.abs(dy)
      )
        return;
      g.locked = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    const span = Math.max(
      120,
      e.currentTarget.getBoundingClientRect().width * 0.72
    );
    g.last = drag(g.start + (dx / span) * 5, g.last);
  };
  const onTrackDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const target = jump(beatAt(e));
    dragRef.current = {
      kind: "track",
      x: 0,
      y: 0,
      start: target,
      id: e.pointerId,
      locked: true,
      last: target,
    };
  };
  const onTrackMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = dragRef.current;
    if (!g || g.kind !== "track" || e.pointerId !== g.id) return;
    const { left, width } = e.currentTarget.getBoundingClientRect();
    // The middle of a step's bar is that step: the ends lie half a bar in.
    if (width > 0)
      g.last = drag(((e.clientX - left) / width) * FRAME_COUNT - 0.5, g.last);
  };
  const endDrag = () => {
    dragRef.current = null;
  };
  const onTrackKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const nextIdx =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? FRAME_COUNT - 1
              : null;
    if (nextIdx === null) return;
    e.preventDefault();
    jump(nextIdx);
  };

  const camera = framing
    ? `translate(${framing.x * 100}%, ${framing.y * 100}%) scale(${framing.scale})`
    : undefined;
  // Two mounted images at most; preloading is limited to the adjacent frame.
  const mounted = clip.rest === null ? [] : running ? [index, next] : [index];
  return (
    <section
      className="mt-4"
      aria-label={`${name} form guide`}
      data-demo-still={reducedMotion ? "placard" : undefined}
    >
      <div className="bg-stage rounded-2xl p-3">
        <div
          data-testid="form-frames-stage"
          className={cn(
            "relative mx-auto aspect-square w-full max-w-[360px] overflow-hidden touch-pan-y select-none cursor-grab active:cursor-grabbing",
            compact && "max-w-[min(260px,34dvh)]"
          )}
          onPointerDown={onStageDown}
          onPointerMove={onStageMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {mounted.map((i) => {
            const overlays =
              composite?.layers.filter((layer) => layer.targetIndex === i) ??
              [];
            const visible =
              i === index &&
              missing !== index &&
              !showsClip &&
              (overlays.length === 0 || ready(i));
            return (
              <div
                key={`${beats[i].image}-${attempt}-${clip.rest}`}
                className="absolute inset-0 mix-blend-lighten"
                style={{
                  visibility: visible ? "visible" : "hidden",
                  transform: camera,
                }}
              >
                <div
                  className="relative mx-auto h-full"
                  // Crop coordinates belong to the 700×920 artwork, not
                  // the square stage's letterbox margins. All layers share
                  // this one centered canvas and camera transform.
                  style={{
                    width: composite
                      ? `${(composite.width / composite.height) * 100}%`
                      : "100%",
                  }}
                >
                  <img
                    src={frameUrl(beats[i].image!)}
                    alt={
                      i === index && !showsClip
                        ? `${name}, ${beats[i].label}`
                        : ""
                    }
                    aria-hidden={i !== index || showsClip}
                    draggable={false}
                    // Drawn in the same paint as its step. "async" left the
                    // stage empty for up to 0.1 s each time the step changed.
                    decoding="sync"
                    // The frames are drawn on black. Lighten merges that black
                    // into the stage so no darker box sits behind the figure.
                    className="absolute inset-0 size-full object-contain"
                    onLoad={() => {
                      if (i === index) setDrawn(drawing);
                      setLoaded((previous) =>
                        previous[i] ? previous : { ...previous, [i]: true }
                      );
                    }}
                    onError={() => fail(i)}
                  />
                  {overlays.map((layer) => (
                    <img
                      key={`${layer.sourceIndex}-${layer.left}-${layer.top}`}
                      src={frameUrl(beats[layer.sourceIndex].image!)}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      decoding="sync"
                      className="absolute inset-0 size-full object-contain"
                      style={{
                        clipPath: composite
                          ? `inset(${(layer.top / composite.height) * 100}% ${((composite.width - layer.left - layer.width) / composite.width) * 100}% ${((composite.height - layer.top - layer.height) / composite.height) * 100}% ${(layer.left / composite.width) * 100}%)`
                          : undefined,
                      }}
                      onLoad={() =>
                        setLoaded((previous) =>
                          previous[layer.sourceIndex]
                            ? previous
                            : { ...previous, [layer.sourceIndex]: true }
                        )
                      }
                      onError={() => fail(i)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          {motion && clip.ready && (
            <div
              className="absolute inset-0 mix-blend-lighten"
              style={{
                visibility: showsClip ? "visible" : "hidden",
                transform: camera,
              }}
            >
              <div
                ref={clipRef}
                data-testid="form-clip"
                role="img"
                aria-label={`${name}, ${beats[index].label}`}
                aria-hidden={!showsClip}
                className="absolute"
                style={{
                  left: `${motion.box.left * 100}%`,
                  top: `${motion.box.top * 100}%`,
                  width: `${motion.box.width * 100}%`,
                  height: `${motion.box.height * 100}%`,
                  backgroundImage: `url("${frameUrl(motion.sheet.src)}")`,
                  backgroundSize: sheetSize(motion.sheet),
                  backgroundRepeat: "no-repeat",
                }}
              />
            </div>
          )}
          {!ready(index) && !clip.ready && failed === null && (
            <p
              role="status"
              className="absolute inset-x-0 bottom-0 text-center text-small text-stage-muted"
            >
              Loading frame…
            </p>
          )}
          {missing === index && (
            <p
              role="status"
              className="absolute inset-0 flex items-center justify-center text-small text-stage-muted"
            >
              Couldn’t load this frame.
            </p>
          )}
        </div>

        {/* 6-beat rep scrubber: tap or drag across the authored poses (or drag
            the figure directly) with a 44px touch target and keyboard arrows. */}
        <div
          role="slider"
          tabIndex={0}
          data-testid="form-frames-scrubber"
          aria-label={`${name} rep position`}
          aria-valuemin={1}
          aria-valuemax={FRAME_COUNT}
          aria-valuenow={index + 1}
          aria-valuetext={`${beats[index].label}, frame ${index + 1} of ${FRAME_COUNT}`}
          className="mx-auto mt-1 flex min-h-11 max-w-[360px] items-center gap-1.5 px-1 touch-none select-none cursor-ew-resize rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onPointerDown={onTrackDown}
          onPointerMove={onTrackMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onTrackKey}
        >
          {beats.map((beat, i) => (
            <span
              key={beat.label + i}
              aria-hidden="true"
              className={cn(
                "flex-1 rounded-full transition-[background-color,height] duration-150",
                i === index
                  ? "h-2 bg-lifting"
                  : i < index
                    ? "h-1.5 bg-lifting/55"
                    : "h-1.5 bg-stage-foreground/20"
              )}
            />
          ))}
        </div>

        <p
          aria-live={running || clip.moving ? "off" : "polite"}
          className={cn(
            "text-center text-stage-muted",
            compact ? "text-small" : "text-micro"
          )}
        >
          {joinFacts([
            `Step ${index + 1} of ${FRAME_COUNT}`,
            // The placards call the start "Set", which reads as a set.
            beats[index].label === "Set" ? "Get set" : beats[index].label,
          ])}
        </p>
        {compact && (
          <p
            aria-live={running || clip.moving ? "off" : "polite"}
            className="mt-1 min-h-10 text-center text-small leading-relaxed text-stage-foreground"
          >
            {/* A moving rep passes a step in half a second, too fast to
                read its cue. */}
            {clip.moving
              ? "Pause or drag to read each step."
              : beats[index].cue}
          </p>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        <IconButton
          aria-label="Previous frame"
          icon={<ChevronLeft />}
          onClick={() => select(-1)}
        />
        {!reducedMotion && (
          <Button
            variant="secondary"
            disabled={missing !== null}
            leftIcon={
              playing && !sequenceEnd ? (
                <Pause className="size-4" />
              ) : (
                <Play className="size-4" />
              )
            }
            onClick={() => {
              if (sequenceEnd) {
                setIndex(0);
                setPlaying(true);
              } else {
                setPlaying((value) => !value);
              }
            }}
          >
            {sequenceEnd ? "Replay" : playing ? "Pause" : "Play"}
          </Button>
        )}
        <IconButton
          aria-label="Next frame"
          icon={<ChevronRight />}
          onClick={() => select(1)}
        />
        {!reducedMotion && (
          <Button
            variant="ghost"
            aria-label="Slower playback"
            aria-pressed={slow}
            onClick={() => setSlow((value) => !value)}
          >
            {slow ? "Slower" : "Normal"}
          </Button>
        )}
      </div>
      {missing !== null && (
        <div className="mt-2 text-center">
          <p role="status" className="text-small text-muted-foreground">
            {failed !== index
              ? "Couldn’t load the next frame. Playback is paused."
              : "You can still read the instructions below."}
          </p>
          <Button
            variant="outline"
            className="mt-2"
            onClick={() => {
              setLoaded({});
              setFailed(null);
              setAttempt((value) => value + 1);
              setPlaying(!reducedMotion);
            }}
          >
            Retry images
          </Button>
        </div>
      )}
    </section>
  );
}
