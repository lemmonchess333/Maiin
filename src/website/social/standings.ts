import { promotionCount, rankStandings } from "@/features/league/leagueRules";

/** A league group on the Friday of the site's example week, and once your
 *  long run is done on the Saturday. Everyone in it is made up. The place
 *  of each is the app's own rule: by points, then by who got there first. */
interface Row {
  uid: string;
  done: number;
  planned: number;
  reachedAt: number;
}

const OTHERS: readonly Row[] = [
  { uid: "Tom", done: 3, planned: 3, reachedAt: 4 },
  { uid: "Maya", done: 4, planned: 4, reachedAt: 5 },
  { uid: "Leah", done: 6, planned: 7, reachedAt: 5 },
  { uid: "Priya", done: 5, planned: 6, reachedAt: 5 },
  { uid: "Jordan", done: 4, planned: 5, reachedAt: 3 },
  { uid: "Sam", done: 3, planned: 4, reachedAt: 4 },
];

export const GROUP = 20;
export const MOVE_UP = promotionCount(GROUP);

export function standings(done: number, planned: number) {
  const rows = [...OTHERS, { uid: "You", done, planned, reachedAt: 6 }];
  return rankStandings(
    rows.map((row) => ({
      ...row,
      points: Math.round((row.done / row.planned) * 100),
    }))
  );
}
