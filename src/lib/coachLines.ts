/**
 * How a spoken cue maps to recorded clips. A cue is whole sentences
 * (`runCueCopy.ts`), and a coach's recording is one clip a sentence, keyed
 * by the sentence as the app writes it: "3K. Pace 5:44." is the clips "3K."
 * and "Pace 5:44.".
 *
 * Four kinds of sentence are two clips, joined where a person pauses. A
 * pace, so that the word "Pace" is held once and not a thousand times; and
 * three with too many forms to record each, a gap to the ghost past a
 * minute, a repeat in a session longer than the plan's own go, and a
 * lift's weight and reps.
 *
 * A guided run's line (`coachedRun.ts`) is one clip however many sentences
 * it has: it is always said whole, and sounds better read in one go.
 *
 * `scripts/voice/coachScript.ts` lists every sentence to record, and its
 * test holds the recordings to it.
 */

/** A cue's sentences. A stop inside a number ("1.5K.") ends nothing. */
export function sentencesOf(cue: string): string[] {
  return cue
    .trim()
    .replace(/([.!?])\s+/g, "$1\n")
    .split("\n")
    .filter(Boolean);
}

/** "Pace 5:44.", "1 minute 4 seconds ahead.", "Rep 14 of 20." and
 *  "82.5 kilos, 8 reps.". */
const IN_TWO = [
  /^(Pace) (\d+:\d+\.)$/,
  /^(\d+ minutes?) (\d+ seconds? .+)$/,
  /^(Rep \d+) (of \d+\.)$/,
  /^([\d.]+ (?:kilo|pound)s?,) (.+)$/,
];

/** The clips one sentence plays, or null when it was not recorded. */
function clipsOfSentence(
  sentence: string,
  recorded: (clip: string) => boolean
): string[] | null {
  if (recorded(sentence)) return [sentence];
  for (const pattern of IN_TWO) {
    const parts = sentence.match(pattern)?.slice(1);
    if (parts?.every(recorded)) return parts;
  }
  return null;
}

/**
 * The clips a whole cue plays, in order. Null when any part of it was never
 * recorded (a circuit move someone named themselves, a walk slower than the
 * paces recorded): the cue is then spoken by the phone's own voice, start to
 * finish, and never half by each.
 */
export function clipsForCue(
  cue: string,
  recorded: (clip: string) => boolean
): string[] | null {
  if (recorded(cue)) return [cue];
  const clips: string[] = [];
  for (const sentence of sentencesOf(cue)) {
    const found = clipsOfSentence(sentence, recorded);
    if (!found) return null;
    clips.push(...found);
  }
  return clips.length > 0 ? clips : null;
}
