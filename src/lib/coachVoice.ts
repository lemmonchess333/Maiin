/**
 * Who says the run and circuit cues: one of the two recorded coaches, or
 * the phone's own voice.
 *
 * Kept on `users/{uid}.coachVoice`. Absent means not chosen yet: the first
 * run with voice cues on asks (`CoachVoiceSheet`), and until then a circuit
 * is called by the first coach.
 */
import type { DistanceUnit } from "./distanceUnits";
import { halfwayCue, splitCue } from "./runCueCopy";

export const COACHES = [
  { id: "bright", name: "Lottie", about: "Bright and relaxed" },
  { id: "warm", name: "Adam", about: "Warm and upbeat" },
] as const;

export type Coach = (typeof COACHES)[number]["id"];
export type CoachVoice = Coach | "phone";

export const COACH_VOICES: readonly CoachVoice[] = [
  ...COACHES.map((c) => c.id),
  "phone",
];

export const DEFAULT_COACH: Coach = COACHES[0].id;

/** What a voice says when its play button is tapped: a real split and a
 *  real halfway, so it sounds as it will on a run. */
export function coachSampleCue(unit: DistanceUnit): string {
  const split =
    unit === "mi" ? splitCue(3, "mi", "8:20") : splitCue(5, "km", "5:12");
  return `${split} ${halfwayCue(false)}`;
}

/** The choice, or null when none was made (or it is not one of these). */
export function chosenCoachVoice(value: unknown): CoachVoice | null {
  return COACH_VOICES.find((v) => v === value) ?? null;
}

/** Whose voice to use now. */
export function coachVoiceOf(value: unknown): CoachVoice {
  return chosenCoachVoice(value) ?? DEFAULT_COACH;
}
