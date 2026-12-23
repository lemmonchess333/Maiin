/**
 * Plays a cue in a coach's recorded voice.
 *
 * A coach is one sound file holding every sentence end to end, and an index
 * of where each starts (`src/assets/coach/`, made by `scripts/voice/`). The
 * iPhone cuts the clips out of the file in the app
 * (`TroposRunAudioPlugin.playClips`), so they play with the screen locked;
 * the web fetches the file once and plays it with Web Audio.
 *
 * `playCue` answers how long the cue will play, and 0 when it played
 * nothing: no file yet, a page no tap has let make sound, or a sentence
 * nobody recorded. The caller then says the line in the phone's voice.
 */
import brightAudio from "@/assets/coach/bright.mp3?url";
import brightIndex from "@/assets/coach/bright.json?url";
import warmAudio from "@/assets/coach/warm.mp3?url";
import warmIndex from "@/assets/coach/warm.json?url";
import { clipsForCue } from "./coachLines";
import type { Coach } from "./coachVoice";
import { logger } from "./logger";
import { troposRunAudio } from "./troposRunAudioPlugin";
import { webAudio, webAudioSoon } from "./webAudio";

const FILES: Record<Coach, { audio: string; index: string }> = {
  bright: { audio: brightAudio, index: brightIndex },
  warm: { audio: warmAudio, index: warmIndex },
};

/** The files' bytes a second (`pack.py`'s BITRATE, constant). */
const BYTES_PER_SECOND = 32_000 / 8;

/** Each clip's length in bytes, in the order they stand in the file. */
export type CoachIndex = Record<string, number>;

interface Recording {
  /** Clip → byte offset and length. */
  clips: Map<string, readonly [number, number]>;
  /** The whole file, on the web; the iPhone reads its own. */
  bytes: ArrayBuffer | null;
}

export function clipRanges(
  index: CoachIndex
): Map<string, readonly [number, number]> {
  const clips = new Map<string, readonly [number, number]>();
  let at = 0;
  for (const [clip, length] of Object.entries(index)) {
    clips.set(clip, [at, length]);
    at += length;
  }
  return clips;
}

const ready = new Map<Coach, Recording>();
const loading = new Map<Coach, Promise<void>>();

async function load(coach: Coach): Promise<void> {
  const { audio, index } = FILES[coach];
  const [names, bytes] = await Promise.all([
    fetch(index).then((r) => {
      if (!r.ok) throw new Error(`coach index ${r.status}`);
      return r.json() as Promise<CoachIndex>;
    }),
    troposRunAudio()
      ? null
      : fetch(audio).then((r) => {
          if (!r.ok) throw new Error(`coach audio ${r.status}`);
          return r.arrayBuffer();
        }),
  ]);
  ready.set(coach, { clips: clipRanges(names), bytes });
}

/** Gets a coach ready to speak. Safe to call again; a failed load (offline,
 *  on the web) is tried afresh the next time. */
export function loadCoach(coach: Coach): Promise<void> {
  if (ready.has(coach)) return Promise.resolve();
  let started = loading.get(coach);
  if (!started) {
    started = load(coach)
      .catch((err) => logger.warn("[coach] recordings not loaded", err))
      .finally(() => loading.delete(coach));
    loading.set(coach, started);
  }
  return started;
}

/** Where in the coach's file a cue's clips are, or null when any part of it
 *  was not recorded or the coach is not loaded yet. */
function rangesOf(
  coach: Coach,
  cue: string
): (readonly [number, number])[] | null {
  const recording = ready.get(coach);
  if (!recording) return null;
  const names = clipsForCue(cue, (clip) => recording.clips.has(clip));
  return names && names.map((name) => recording.clips.get(name)!);
}

/** Whether a coach has a line recorded, for a caller with a plainer one to
 *  use instead. Yes until the coach is loaded and can tell. */
export function coachCanSay(coach: Coach, cue: string): boolean {
  return !ready.has(coach) || rangesOf(coach, cue) !== null;
}

/**
 * Keeps a cue as a sound a notification can play, for the moment the app is
 * asleep behind a locked screen and cannot speak. Its file name, or null on
 * the web, for a line nobody recorded, and in an iPhone build without it.
 */
export async function saveCueSound(
  coach: Coach,
  cue: string
): Promise<string | null> {
  const native = troposRunAudio();
  if (!native) return null;
  await loadCoach(coach);
  const ranges = rangesOf(coach, cue);
  if (!ranges) return null;
  try {
    const { sound } = await native.saveClips({
      file: FILES[coach].audio,
      clips: ranges.flat(),
    });
    return sound ?? null;
  } catch {
    return null;
  }
}

/* ── Web Audio ───────────────────────────────────────────────────────── */

/** When the last clip queued ends, on the context's clock. */
let endsAt = 0;
let sources: AudioBufferSourceNode[] = [];

function stopOnWeb(): void {
  for (const source of sources) source.stop();
  sources = [];
  endsAt = 0;
}

/** Stops whoever is talking, a coach or the phone's own voice, and forgets
 *  what was waiting to be said. */
export function stopVoices(): void {
  const native = troposRunAudio();
  if (native) {
    void native.stop().catch(() => {});
    return;
  }
  stopOnWeb();
  if ("speechSynthesis" in globalThis) speechSynthesis.cancel();
}

/** Seconds until the web's queue is silent. The iPhone's own queue also
 *  holds the phone's voice, so nothing there has to wait for it. */
export function coachBusySeconds(): number {
  const ctx = webAudio();
  return ctx ? Math.max(0, endsAt - ctx.currentTime) : 0;
}

async function playOnWeb(
  bytes: ArrayBuffer,
  ranges: readonly (readonly [number, number])[]
): Promise<boolean> {
  const ctx = await webAudioSoon();
  if (!ctx) return false;
  // decodeAudioData takes its buffer, so each clip is a copy of its bytes.
  const clips = await Promise.all(
    ranges.map(([at, length]) =>
      ctx.decodeAudioData(bytes.slice(at, at + length))
    )
  );
  for (const buffer of clips) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const start = Math.max(endsAt, ctx.currentTime);
    source.start(start);
    endsAt = start + buffer.duration;
    sources.push(source);
    source.onended = () => {
      sources = sources.filter((s) => s !== source);
    };
  }
  return true;
}

/** Plays `cue` after whatever is playing, or in its place. Answers the
 *  seconds it lasts, 0 when nothing was played. */
export async function playCue(
  coach: Coach,
  cue: string,
  options?: { interrupt?: boolean }
): Promise<number> {
  const recording = ready.get(coach);
  if (!recording) return 0;
  const ranges = rangesOf(coach, cue);
  if (!ranges) return 0;
  const seconds =
    ranges.reduce((sum, [, length]) => sum + length, 0) / BYTES_PER_SECOND;
  try {
    const native = troposRunAudio();
    if (native) {
      const { played } = await native.playClips({
        file: FILES[coach].audio,
        clips: ranges.flat(),
        interrupt: options?.interrupt ?? false,
      });
      return played ? seconds : 0;
    }
    if (!recording.bytes) return 0;
    if (options?.interrupt) stopOnWeb();
    return (await playOnWeb(recording.bytes, ranges)) ? seconds : 0;
  } catch (err) {
    logger.warn("[coach] cue not played", err);
    return 0;
  }
}

/** Test-only: forget what was loaded. */
export function resetCoachForTests(): void {
  ready.clear();
  loading.clear();
  endsAt = 0;
  sources = [];
}
