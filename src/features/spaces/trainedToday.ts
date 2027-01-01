/**
 * Who trained today in a Space, as its card on the Feed says it: "Maya and
 * Tom trained today". Every word is held to the posts that were read
 * (`useSpacesToday`):
 *
 * - "ran" and "lifted" only when every session read was one; a circuit, or
 *   a mix of both, is "trained";
 * - a number only when the whole day was read, and only from
 *   COUNTED_PEOPLE_MIN, the floor the app keeps for other counts of people
 *   (Soc16); otherwise "and others", and only for two or more of them;
 * - nothing when nobody trained, or only the reader did.
 */
import type { FeedItem } from "@/lib/activityFeedTypes";

/** The fewest further people given as a number ("and 3 more"). */
const COUNTED_PEOPLE_MIN = 3;
const FACES_MAX = 3;

export interface TodayPerson {
  uid: string;
  name: string;
  photoURL?: string;
}

export interface TrainedToday {
  /** The people to draw, in the order the line has them. */
  faces: TodayPerson[];
  /** The names the line says. */
  names: string[];
  /** Who else: how many, or only that there were others. */
  rest: number | "others" | null;
  verb: "ran" | "lifted" | "trained";
}

const firstName = (name: string) => name.trim().split(/\s+/)[0];

function verbFor(sessions: FeedItem[]): TrainedToday["verb"] {
  if (sessions.every((s) => s.type === "run")) return "ran";
  if (sessions.every((s) => s.type === "workout" && !s.activity?.circuit))
    return "lifted";
  return "trained";
}

/**
 * The line for one Space's sessions today, newest first. `more` says the
 * day holds rows that were not read.
 */
export function trainedToday(
  sessions: FeedItem[],
  { viewerUid, more }: { viewerUid: string | null; more: boolean }
): TrainedToday | null {
  const people = new Map<string, TodayPerson>();
  for (const s of sessions) {
    if (people.has(s.authorId)) continue;
    people.set(s.authorId, {
      uid: s.authorId,
      name: s.authorName,
      ...(s.authorPhotoURL ? { photoURL: s.authorPhotoURL } : {}),
    });
  }
  const viewer = viewerUid ? people.get(viewerUid) : undefined;
  const others = [...people.values()].filter((p) => p.uid !== viewerUid);
  if (others.length === 0) return null;

  const everyone = viewer ? [viewer, ...others] : others;
  const named = everyone.length <= 3 ? everyone : everyone.slice(0, 2);
  const left = everyone.length - named.length;
  /* Two people with one first name are told apart by their full names. */
  const shared = (p: TodayPerson) =>
    named.some((o) => o !== p && firstName(o.name) === firstName(p.name));
  return {
    faces: everyone.slice(0, FACES_MAX),
    names: named.map((p) =>
      p === viewer ? "You" : shared(p) ? p.name.trim() : firstName(p.name)
    ),
    rest:
      left === 0 ? null : more || left < COUNTED_PEOPLE_MIN ? "others" : left,
    verb: more ? "trained" : verbFor(sessions),
  };
}
