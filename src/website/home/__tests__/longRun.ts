/**
 * The told week's long run on the ground: the made-up trace beside this
 * file, cut at the run's distance and set to its time. Read by the test
 * that prints `exampleRun.ts` and by the account the app's screens are
 * taken from, so the site's run and the app's are one.
 */
import { segmentMetres, type GPSPoint } from "../../../lib/gps";
import { WEEK6 } from "../../data/week";

/** An easy run keeps closer to one pace than the trace does: this much of
 *  its ups and downs are kept. */
const UNEVEN = 0.6;

/** [lat, lon, metres above the sea, seconds] */
export type TracePoint = readonly number[];

export function longRun(trace: readonly TracePoint[]): {
  points: GPSPoint[];
  km: number;
  seconds: number;
} {
  const long = WEEK6.days
    .flatMap((day) => day.sessions)
    .find((session) => session.kind === "long");
  if (!long?.km) throw new Error("The told week has no long run.");
  const raw = trace.map(([lat, lon, altitude, s]): GPSPoint => ({
    lat,
    lon,
    altitude,
    accuracy: 5,
    speed: null,
    timestamp: s * 1000,
    rawLat: lat,
    rawLon: lon,
  }));
  let metres = 0;
  const points = [raw[0]];
  const along = [0];
  for (let i = 1; i < raw.length; i++) {
    metres += segmentMetres(raw[i - 1], raw[i]);
    // The point past the distance is kept, so its last split closes.
    points.push(raw[i]);
    along.push(metres);
    if (metres >= long.km * 1000) break;
  }
  const seconds = long.minutes * 60;
  const last = points[points.length - 1].timestamp;
  return {
    km: long.km,
    seconds,
    points: points.map((p, i) => ({
      ...p,
      timestamp:
        seconds *
        1000 *
        (UNEVEN * (p.timestamp / last) + (1 - UNEVEN) * (along[i] / metres)),
    })),
  };
}
