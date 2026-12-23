/**
 * Guided runs: the coach talks a person through a whole run, not only its
 * splits. Each is a length, a run type the app already has, and a script of
 * lines timed on the run's clock, which stops when the run is paused.
 *
 * It is not a run type. Trim1 call 8 took out three fixed guided *workouts*
 * (`guidedRun.ts` still holds their steps' colours), because the plan and
 * Intervals already make sessions with steps. This adds a voice to an easy
 * or a free run and is saved as one.
 *
 * The rules for a line, held by `coachedRun.test.ts`: one thing to do or to
 * notice, then stop. It must be true at any pace, in any weather and
 * indoors, so it never says where the runner is, how fast, or how they
 * feel. Distance and pace are the app's own cues. Nothing is said twice, in
 * a run or between them.
 *
 * A changed line in a recorded run has to be recorded again
 * (`src/assets/coach/README.md`).
 */
import type { ActivityType } from "@/types/run";

export interface CoachedLine {
  /** Seconds on the run's clock. */
  at: number;
  say: string;
  /** How late it may still be said, when another cue is in the way. A line
   *  that tells the time has less room. */
  within?: number;
}

export interface CoachedRun {
  id: string;
  name: string;
  /** Who it is for, or what it asks, in the list. */
  about: string;
  minutes: number;
  /** The run it is saved as. An easy one is told when it stops being easy. */
  type: Extract<ActivityType, "easy" | "freerun">;
  lines: readonly CoachedLine[];
}

const min = (minutes: number, seconds = 0) => minutes * 60 + seconds;
/** How late a line that tells the time may be. */
const ON_TIME = 25;
const LATE_AT_MOST = 60;

export const COACHED_RUNS: readonly CoachedRun[] = [
  {
    id: "gentle-start",
    name: "Gentle start",
    about: "Your first run, or the first in a while",
    minutes: 20,
    type: "easy",
    lines: [
      {
        at: 10,
        say: "20 minutes, slower than you think you need. Walk whenever you like.",
      },
      {
        at: min(2),
        say: "The first few minutes often feel clumsy. That usually passes.",
      },
      {
        at: min(4, 20),
        say: "Try saying a whole sentence out loud. If you can’t, ease off.",
      },
      {
        at: min(6, 40),
        say: "Walking breaks count. Take one before you need it, not after.",
      },
      {
        at: min(8, 20),
        say: "Let your shoulders drop. They creep up without you noticing.",
      },
      {
        at: min(10),
        say: "10 minutes done, 10 to go. No need to go any faster.",
        within: ON_TIME,
      },
      {
        at: min(12, 20),
        say: "Loosen your hands. Tight fists make tight arms.",
      },
      {
        at: min(14, 40),
        say: "If your legs feel heavy, take smaller steps.",
      },
      {
        at: min(17),
        say: "3 minutes left. Finish feeling you could do more.",
        within: ON_TIME,
      },
      {
        at: min(19),
        say: "Last minute. Notice what was easier than you expected.",
        within: ON_TIME,
      },
      {
        at: min(20),
        say: "That’s 20 minutes on your feet. Walk for a bit before you stop.",
      },
    ],
  },
  {
    id: "easy-half-hour",
    name: "Easy half hour",
    about: "Relaxed from start to finish",
    minutes: 30,
    type: "easy",
    lines: [
      {
        at: 10,
        say: "Half an hour, all of it easy. Start slower than feels right.",
      },
      {
        at: min(2, 30),
        say: "Listen to your breathing. If it’s loud, slow down.",
      },
      {
        at: min(5, 40),
        say: "Nothing to chase today. If someone passes you, let them.",
      },
      {
        at: min(8, 20),
        say: "Check your jaw, then your shoulders. Let both go loose.",
      },
      {
        at: min(11),
        say: "Even the fastest runners do most of their running easy.",
      },
      {
        at: min(13),
        say: "Look ahead, not down at your feet. It helps you run taller.",
      },
      {
        at: min(15),
        say: "15 minutes done, 15 to go. Make the second half as easy as the first.",
        within: ON_TIME,
      },
      {
        at: min(17, 40),
        say: "Try breathing in for 3 steps and out for 3. If it feels forced, forget it.",
      },
      {
        at: min(20, 30),
        say: "If your mind has wandered, good. Easy running leaves room for it.",
      },
      {
        at: min(23),
        say: "Swing your arms forward and back, not across you.",
      },
      {
        at: min(25, 40),
        say: "If you feel fresh, save it for your next run.",
      },
      {
        at: min(27),
        say: "Last 3 minutes. No sprint finish today.",
        within: ON_TIME,
      },
      {
        at: min(29),
        say: "1 more minute. Compare how you feel now with how you started.",
        within: ON_TIME,
      },
      {
        at: min(30),
        say: "That’s your half hour. Slow to a walk and let your breathing settle.",
      },
    ],
  },
  {
    id: "steady-push",
    name: "Steady with a push",
    about: "Easy, then steady, then 4 harder minutes",
    minutes: 25,
    type: "freerun",
    lines: [
      {
        at: 10,
        say: "25 minutes, with one push near the end. Start easy and save something for it.",
      },
      {
        at: min(2, 30),
        say: "Take your time getting going. This part should feel almost too slow.",
      },
      {
        at: min(5, 20),
        say: "Listen to your feet. See if you can land more quietly.",
      },
      {
        at: min(8),
        say: "Now move up to steady. You can still talk, just in shorter sentences.",
      },
      { at: min(10, 20), say: "Lean from your ankles, not your waist." },
      {
        at: min(12, 30),
        say: "Half the run done. The push is still to come, so stay relaxed.",
        within: ON_TIME,
      },
      {
        at: min(15),
        say: "1 minute until the push. Relax your face and your hands.",
        within: ON_TIME,
      },
      {
        at: min(16),
        say: "Push now, for 4 minutes. Quicker, but not flat out.",
        within: ON_TIME,
      },
      {
        at: min(17, 10),
        say: "Breathing hard is right for this part. Keep your shoulders out of it.",
        within: ON_TIME,
      },
      {
        at: min(18),
        say: "2 minutes left of the push. Quick steps, not long ones.",
        within: ON_TIME,
      },
      {
        at: min(20),
        say: "Push over. Slow right down and get your breath back.",
      },
      {
        at: min(22, 20),
        say: "Shake your arms out. All that’s left is easy.",
      },
      {
        at: min(24),
        say: "60 seconds to go. Slower still.",
        within: ON_TIME,
      },
      {
        at: min(25),
        say: "That’s the lot. Keep walking for a couple of minutes before you sit down.",
      },
    ],
  },
];

/** The run an id names, or null for none (or an id this build has not). */
export function coachedRunOf(id: unknown): CoachedRun | null {
  return COACHED_RUNS.find((run) => run.id === id) ?? null;
}

/** The last line due by `elapsed`, by its place in the script; -1 before
 *  the first. A run picked up again starts from here, so nothing said
 *  before the app closed is said twice. */
export function lineReached(run: CoachedRun, elapsed: number): number {
  return run.lines.filter((line) => line.at <= elapsed).length - 1;
}

/**
 * What to say now, if anything, and how far through the script that leaves
 * the run. A line waits while the app has something of its own to say
 * (`quiet` false), and one overtaken by the next, or too late to be true,
 * is passed over: two are never said together to catch up.
 */
export function nextCoachedLine(
  run: CoachedRun,
  elapsed: number,
  passed: number,
  quiet: boolean
): { say: string | null; passed: number } {
  const reached = lineReached(run, elapsed);
  if (reached <= passed) return { say: null, passed };
  const line = run.lines[reached];
  if (elapsed - line.at > (line.within ?? LATE_AT_MOST))
    return { say: null, passed: reached };
  return quiet ? { say: line.say, passed: reached } : { say: null, passed };
}
