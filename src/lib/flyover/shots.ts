/**
 * The flight's camera, planned before it flies: down out of the whole route
 * to the runner, along it with them, closer and slower at the moment worth
 * it, and up over the whole of it again, as one move from the first frame to
 * the last. Worked out over time and not over distance, because it is the
 * film's seconds a turn or a rise has to be comfortable in.
 *
 * The limits are what a person can watch: `MAX_TURN` is about where a turn
 * begins to make people ill, a held shot turns no faster than `MAX_ORBIT`,
 * and no rise doubles what is in the picture in less than half a second.
 */
import type { FlyoverTrack } from "@/lib/runFlyover";
import {
  DT,
  HZ,
  SMOOTHER_PEAK,
  calmest,
  clamp,
  peak,
  plateau,
  rateOf,
  readCurve,
  smoothed,
  smoother,
  turnBetween,
} from "./curves";
import {
  DEGREE_M,
  between,
  cameraPx,
  fitWhole,
  holdZoom,
  onScreen,
  outline,
  pxPerMetre,
  zoomFor,
  type Fit,
  type FlightFrame,
  type Place,
  type Pose,
} from "./framing";
import { inTheMiddle, type FlightMoment } from "./moments";

const RAD = Math.PI / 180;

/** Degrees a second, and degrees a second gained in a second. */
export const MAX_TURN = 28;
export const MAX_TURN_GAIN = 45;
/** Degrees a second, where there is no road to follow: laps of a track. */
export const MAX_ORBIT = 7;
/** Zoom levels a second. */
export const MAX_RISE = 2;

/** Low enough for the horizon to be in the picture, and the sky over it. */
const CHASE_PITCH = 70;
/** At 42 the whole route is a street plan. At 56 the city stands on it. */
export const REST_PITCH = 56;

/** Landed, the camera sways once each way about the route and stops: a
 *  phone left on a table has nothing to keep warm for. */
export const SWAY_MS = 48_000;
export const SWAY_DEG = 12;

/** `finish` opens a run's finish and is every video; `player` is the one
 *  opened from the run's map, which opens on the whole route. */
export type FlightKind = "finish" | "player";

/** Where the runner and the camera are at one moment of the film. */
export interface Shot extends Pose {
  distM: number;
}

export interface FlightShots {
  /** The whole film, to the frame where the camera rests, ms. */
  durationMs: number;
  /** The runner is at the end and the count is final, ms. The camera is
   *  still on its way up. */
  landedMs: number;
  /** One moment of the film. Past its end the camera sways, for `SWAY_MS`. */
  at(ms: number): Shot;
  /** When the runner is this far along. */
  msAtDistance(distM: number): number;
  /** The whole route, looked at this way round. */
  whole(bearing: number): Pose;
  /** Where the film ends. */
  rest: Pose;
  /** Metres of the run a second of film, at its fastest. */
  cruiseMps: number;
}

/* ------------------------------------------------------ how long, how fast */

const MARATHON_KM = 42.195;

/** The whole film in seconds. A run ten times as long feels one step
 *  longer, not ten, so it grows with the logarithm of the distance. */
export function filmSeconds(kind: FlightKind, km: number): number {
  const u = clamp(Math.log(Math.max(1, km)) / Math.log(MARATHON_KM), 0, 1);
  if (kind === "finish") return 9 + 3.5 * u;
  return km < 1 ? 12 * Math.max(0.6, km) : 12 + 18 * u ** 1.5;
}

/** How fast the ground goes by, heights of the screen a second. */
const groundSpeed = (km: number) =>
  0.65 +
  0.45 * clamp(Math.log(Math.max(3, km) / 3) / Math.log(MARATHON_KM / 3), 0, 1);

/** The shape of one film, in its own seconds. */
interface Script {
  /** Seconds, and how many values each curve has. */
  end: number;
  count: number;
  /** It opens over the whole route. */
  opensWide: boolean;
  setOff: { at: number; over: number };
  /** The runner is at the end of the run. */
  arrive: number;
  hold: number;
}

function scriptFor(kind: FlightKind, km: number, speed: number): Script {
  const count = Math.round(Math.max(5, filmSeconds(kind, km) / speed) * HZ) + 1;
  // Played again faster or slower, it has been seen once: no opening.
  const opensWide = kind === "player" && speed === 1;
  const end = (count - 1) * DT;
  return {
    end,
    count,
    opensWide,
    setOff: opensWide ? { at: 1.8, over: 1.4 } : { at: 0.5, over: 1.3 },
    // The count is final a second before the camera stops: it is read while
    // the picture is still opening.
    arrive: end - 1,
    hold: kind === "finish" ? 0.7 : 1.1,
  };
}

/* ------------------------------------------------------------- the runner */

const ARRIVE_OVER = 1.5;
/** At a moment the flight drops to this share of its speed. Never less: the
 *  count's last figure has to keep turning, or it reads as a stall. */
const MOMENT_SPEED = 0.45;
const MOMENT_IN = 0.6;
const MOMENT_OUT = 0.7;
/** Two moments nearer each other than this would be one long lurch. */
const MOMENTS_APART = 2.4;
/** How much of the real difference in pace is flown, and its limits: enough
 *  to feel the hill, and the hill still ends. */
const PACE_SHARE = 0.6;
const SLOWEST = 0.75;
const QUICKEST = 1.33;
const PACE_OVER_M = 100;

/** How fast each point was run against the run's average, as it is flown.
 *  By the moving clock: a wait at a crossing is not a slow kilometre. */
function pacing(points: FlyoverTrack["points"]): Float64Array {
  const last = points.length - 1;
  const ran = points[last].clockMs - points[0].clockMs;
  const even = new Float64Array(points.length).fill(1);
  if (!(ran > 0)) return even;
  const average = points[last].distM / ran;
  let from = 0;
  let to = 0;
  return even.map((_, i) => {
    const { distM } = points[i];
    while (points[from].distM < distM - PACE_OVER_M / 2) from++;
    while (to < last && points[to].distM < distM + PACE_OVER_M / 2) to++;
    const metres = points[to].distM - points[from].distM;
    const ms = points[to].clockMs - points[from].clockMs;
    if (!(metres > 0 && ms > 0)) return 1;
    return clamp((metres / ms / average) ** PACE_SHARE, SLOWEST, QUICKEST);
  });
}

interface PlacedMoment extends FlightMoment {
  /** When in the film it is at its slowest and closest, seconds. */
  sec: number;
}

/** The moments this film has room for: the best one in a finish, two in the
 *  player if they are far enough apart. */
function placeMoments(
  moments: readonly FlightMoment[],
  kind: FlightKind,
  script: Script,
  totalDistM: number
): PlacedMoment[] {
  const { setOff, arrive } = script;
  const placed = moments
    .filter(({ distM }) => inTheMiddle(distM, totalDistM))
    .slice(0, kind === "finish" ? 1 : 2)
    .map((moment) => ({
      ...moment,
      sec: setOff.at + (moment.distM / totalDistM) * (arrive - setOff.at),
    }));
  const [first, second] = placed;
  return second && Math.abs(first.sec - second.sec) < MOMENTS_APART
    ? [first]
    : placed;
}

/** How far along the run the film has got, at each step of it: set off,
 *  cruise at the pace they ran, slow at the moments, arrive. Moves each
 *  moment's `sec` to when the runner is really there. */
function runOut(
  track: FlyoverTrack,
  script: Script,
  moments: PlacedMoment[]
): { dist: Float64Array; cruise: number } {
  const { count, setOff, arrive, hold } = script;
  const { points, totalDistM } = track;
  const pace = pacing(points);
  const speed = new Float64Array(count);
  const dist = new Float64Array(count);
  let flown: Float64Array = new Float64Array(count).fill(1);
  // Each of the three bends the others: a slower hill moves the moment
  // after it, and the moment moves the hill. They settle in a few rounds,
  // damped, or the moment hunts to and fro.
  for (let round = 0; round < 30; round++) {
    for (let i = 0; i < count; i++) {
      const t = i * DT;
      let v =
        smoother((t - setOff.at) / setOff.over) *
        (1 - smoother((t - (arrive - ARRIVE_OVER)) / ARRIVE_OVER));
      for (const { sec } of moments)
        v *=
          1 - (1 - MOMENT_SPEED) * plateau(t, sec, hold, MOMENT_IN, MOMENT_OUT);
      speed[i] = v * flown[i];
      dist[i] =
        i === 0 ? 0 : dist[i - 1] + ((speed[i] + speed[i - 1]) / 2) * DT;
    }
    const scale = totalDistM / dist[count - 1];
    for (let i = 0; i < count; i++) {
      speed[i] *= scale;
      dist[i] = Math.min(totalDistM, dist[i] * scale);
    }
    for (const moment of moments) {
      const i = dist.findIndex((d) => d >= moment.distM);
      moment.sec += 0.7 * (i * DT - moment.sec);
    }
    if (round < 24) {
      let k = 0;
      flown = smoothed(
        dist.map((d) => {
          while (k + 1 < points.length && points[k + 1].distM <= d) k++;
          return pace[k];
        }),
        0.5
      );
    }
  }
  dist.fill(totalDistM, Math.ceil(arrive / DT));
  return { dist, cruise: peak(speed) };
}

/* ---------------------------------------------------- the road, over time */

interface Road {
  /** Where the runner is, and where the camera looks: their own path,
   *  calmed, a touch ahead of them. Metres. */
  runX: Float64Array;
  runY: Float64Array;
  lookX: Float64Array;
  lookY: Float64Array;
  /** How fast the look point goes, metres a second. */
  lookSpeed: Float64Array;
  /** The way the road goes, degrees unwrapped, and how far that can be
   *  trusted, 0 to 1. */
  heading: Float64Array;
  trust: Float64Array;
  /** The way round they go, 1 or -1, where the road goes round. */
  hand: number;
}

const LEAD_SEC = 0.12;
/** A road that comes back the way it went is the same line on the screen
 *  both ways, so the camera keeps to the road's axis and the runner comes
 *  back towards it. Only a way home longer than this is worth swinging
 *  round behind them. */
const FACES_FOR_SEC = 9;

function readRoad(
  track: FlyoverTrack,
  places: readonly Place[],
  dist: Float64Array,
  cruise: number,
  arrive: number
): Road {
  const { points } = track;
  const count = dist.length;
  const runX = new Float64Array(count);
  const runY = new Float64Array(count);
  let k = 0;
  for (let i = 0; i < count; i++) {
    while (k + 2 < points.length && points[k + 1].distM <= dist[i]) k++;
    const from = points[k];
    const to = points[k + 1];
    const length = to.distM - from.distM;
    const share =
      length > 0 && !to.breakBefore
        ? clamp((dist[i] - from.distM) / length, 0, 1)
        : 0;
    runX[i] = places[k][0] + (places[k + 1][0] - places[k][0]) * share;
    runY[i] = places[k][1] + (places[k + 1][1] - places[k][1]) * share;
  }

  const calmX = smoothed(runX, 0.4);
  const calmY = smoothed(runY, 0.4);
  const speedOf = (path: Float64Array) =>
    smoothed(
      path.map(
        (_, i) =>
          (path[Math.min(count - 1, i + 1)] - path[Math.max(0, i - 1)]) /
          (2 * DT)
      ),
      0.3
    );
  const speedX = speedOf(calmX);
  const speedY = speedOf(calmY);

  // The way the road goes is the average of its steps as arrows, not of
  // their angles. Over a lap, or a hairpin, the arrows come to nothing, and
  // nothing is what the camera should do about it.
  const stepsOf = (path: Float64Array) =>
    path.map((x, i) => path[Math.min(count - 1, i + 1)] - x);
  const stepX = stepsOf(runX);
  const stepY = stepsOf(runY);
  const wayX = smoothed(stepX, 0.7);
  const wayY = smoothed(stepY, 0.7);
  const went = smoothed(
    stepX.map((x, i) => Math.hypot(x, stepY[i])),
    0.7
  );
  const trust = wayX.map(
    (x, i) =>
      smoother((Math.hypot(x, wayY[i]) / (went[i] + 1e-6) - 0.3) / 0.55) *
      clamp((went[i] / DT / cruise) * 2, 0, 1)
  );
  const way = (i: number) => Math.atan2(wayX[i], wayY[i]) / RAD;
  const facing = facesBack(way, trust, arrive);
  const heading = new Float64Array(count);
  let last: number | null = null;
  for (let i = 0; i < count; i++) {
    if (trust[i] > 0.1) {
      const now = way(i) + facing[i];
      if (last === null) heading.fill(now, 0, i);
      last = last === null ? now : last + turnBetween(last, now);
    }
    heading[i] = last ?? 0;
  }

  let round = 0;
  for (let i = 0; i + 1 < count; i++)
    round +=
      (runX[i] - calmX[i]) * (runY[i + 1] - calmY[i]) -
      (runY[i] - calmY[i]) * (runX[i + 1] - calmX[i]);
  return {
    runX,
    runY,
    lookX: calmX.map((x, i) => x + LEAD_SEC * speedX[i]),
    lookY: calmY.map((y, i) => y + LEAD_SEC * speedY[i]),
    lookSpeed: smoothed(
      speedX.map((x, i) => Math.hypot(x, speedY[i])),
      0.3
    ),
    heading,
    trust,
    hand: Math.sign(round) || 1,
  };
}

/** Half a turn to add to the road's direction, wherever the runner is on
 *  their way back along it. */
function facesBack(
  way: (i: number) => number,
  trust: Float64Array,
  arrive: number
): Float64Array {
  const turns: number[] = [];
  let before: number | null = null;
  let lost = -1;
  trust.forEach((sure, i) => {
    if (sure <= 0.5) {
      if (lost < 0 && before !== null) lost = i;
      return;
    }
    const now = way(i);
    if (
      before !== null &&
      lost >= 0 &&
      Math.abs(turnBetween(before, now)) > 110
    ) {
      // Where the road is least sure of itself, or the bearing unwraps the
      // long way round.
      let least = lost;
      for (let k = lost; k <= i; k++) if (trust[k] < trust[least]) least = k;
      turns.push(least);
    }
    before = now;
    lost = -1;
  });
  const facing = new Float64Array(trust.length);
  const ends = [...turns, Math.round(arrive / DT)];
  let back = false;
  turns.forEach((i, n) => {
    const homeSec = (ends[n + 1] - i) * DT;
    back = homeSec < FACES_FOR_SEC && !back;
    facing.fill(back ? 180 : 0, i);
  });
  return facing;
}

/* ------------------------------------------------------------- the camera */

/** The calmest bearing inside both limits, or null where the end cannot be
 *  reached inside them. Turning is made dearer until it holds. */
function steer(
  heading: Float64Array,
  trust: Float64Array,
  drift: Float64Array
): Float64Array | null {
  let turning = 0.02;
  let jerking = 0.02;
  for (let tries = 0; tries < 40 && turning <= 400; tries++) {
    const bearing = calmest(heading, trust, drift, turning, jerking);
    const turn = rateOf(bearing);
    const tooFast = peak(turn) > MAX_TURN;
    if (!tooFast && peak(rateOf(turn)) <= MAX_TURN_GAIN) return bearing;
    if (tooFast) turning *= 1.35;
    jerking *= tooFast ? 1.35 : 1.8;
  }
  return null;
}

/** This many times round the outside of itself, and a route is laps. */
const LAPS = 2.5;
const roundThe = (edge: readonly Place[]) =>
  edge.reduce((sum, [east, north], i) => {
    const [e, n] = edge[(i + 1) % edge.length];
    return sum + Math.hypot(e - east, n - north);
  }, 0);

const midway = (xs: Float64Array) =>
  (xs.reduce((a, b) => Math.min(a, b)) + xs.reduce((a, b) => Math.max(a, b))) /
  2;

/** The long side of a lap, which stands up the tall screen. */
function longWay({ runX, runY }: Road): number {
  const mean = (xs: Float64Array) => xs.reduce((a, x) => a + x, 0) / xs.length;
  const midX = mean(runX);
  const midY = mean(runY);
  let across = 0;
  let along = 0;
  let both = 0;
  runX.forEach((x, i) => {
    across += (x - midX) ** 2;
    along += (runY[i] - midY) ** 2;
    both += (x - midX) * (runY[i] - midY);
  });
  return (0.5 * Math.atan2(2 * both, along - across)) / RAD;
}

/** The two that hold hands: whichever is less, with the corner rounded. */
const softMin = (a: number, b: number) =>
  -Math.log2(2 ** (-6 * a) + 2 ** (-6 * b)) / 6;

export interface FlightOptions {
  kind: FlightKind;
  frame: FlightFrame;
  /** Best first (`momentsOf`). */
  moments?: readonly FlightMoment[];
  /** 2 is half as long. The camera keeps to the same limits: a plan played
   *  faster would turn faster. */
  speed?: number;
}

export function planShots(
  track: FlyoverTrack,
  { kind, frame, moments: wanted = [], speed = 1 }: FlightOptions
): FlightShots {
  const { points, totalDistM } = track;
  const { lat: lat0, lon: lon0 } = points[0];
  const degreeX = DEGREE_M * Math.cos(lat0 * RAD);
  const places = points.map((p): Place => [
    (p.lon - lon0) * degreeX,
    (p.lat - lat0) * DEGREE_M,
  ]);
  const km = totalDistM / 1000;
  const script = scriptFor(kind, km, speed);
  const { count, end, arrive, opensWide } = script;
  const over = (at: (t: number, i: number) => number) =>
    Float64Array.from({ length: count }, (_, i) => at(i * DT, i));

  const moments = placeMoments(wanted, kind, script, totalDistM);
  const { dist, cruise } = runOut(track, script, moments);
  const road = readRoad(track, places, dist, cruise, arrive);
  const { heading, trust, lookX, lookY } = road;

  // With nothing to follow it turns slowly against the runner, as someone
  // standing in the middle of the track would watch them round it.
  const straight = smoothed(trust, 0.8).map((x) => smoother(x * 1.6));
  const drift = over(
    (t, i) =>
      -road.hand *
      MAX_ORBIT *
      (1 - straight[i]) *
      smoother(t / 1.5) *
      (1 - smoother((t - (end - 2)) / 1.5))
  );
  const lapped = trust.reduce((sum, x) => sum + x, 0) / count < 0.35;
  const edge = outline(places);
  if (lapped) {
    if (totalDistM > LAPS * roundThe(edge)) {
      // It stands over the middle of the track. The runner's path, calmed,
      // comes to nearly that by itself, but not as they slow to a stop: it
      // wandered off to where they were and back again.
      lookX.fill(midway(road.runX));
      lookY.fill(midway(road.runY));
    }
    // Nor does it tip up to look along a road that goes round and round.
    straight.fill(0);
    heading.fill(longWay(road));
    trust.forEach((_, i) => {
      trust[i] = i > count * 0.3 && i < count * 0.7 ? 0.02 : 0;
    });
  }
  const free =
    steer(heading, trust, drift) ?? new Float64Array(count).fill(heading[0]);

  const fit = (bearing: number): Fit =>
    fitWhole(edge, bearing, REST_PITCH, frame, SWAY_DEG);
  const poseOf = (at: Fit, bearing: number): Pose => ({
    lon: lon0 + at.east / degreeX,
    lat: lat0 + at.north / DEGREE_M,
    zoom: zoomFor(at.pxM, lat0),
    bearing,
    pitch: REST_PITCH,
  });

  // Where it may rest, best first: the way round that fills the picture
  // best, near the way it arrives, with north up where that costs little.
  const arrivesAt = free[Math.round(arrive / DT)];
  const rests = Array.from({ length: 15 }, (_, i) => (i - 7) * 10).map(
    (turn) => ({ turn, favour: 0 })
  );
  const toNorth = turnBetween(arrivesAt, 0);
  if (Math.abs(toNorth) <= 70) rests.push({ turn: toNorth, favour: 0.15 });
  const choices = rests
    .map(({ turn, favour }) => {
      const at = fit(arrivesAt + turn);
      const score = Math.log2(at.size) - 0.35 * (turn / 70) ** 2 + favour;
      return { at, bearing: arrivesAt + turn, score };
    })
    .sort((a, b) => b.score - a.score);

  // The look point's speed and not the runner's: round a track the runner
  // is quick and the camera hardly moves.
  const fastest = peak(road.lookSpeed);
  const cruiseZoom = holdZoom(
    zoomFor((groundSpeed(km) * frame.height) / fastest, lat0)
  );
  // Every run's ground goes by at about one rate, and the camera comes
  // down as it slows.
  const bySpeed = road.lookSpeed.map(
    (v) =>
      cruiseZoom -
      0.45 * Math.log2(Math.hypot(v / fastest, 0.35) / Math.hypot(1, 0.35))
  );

  const swing =
    ((Math.abs(cruiseZoom - zoomFor(choices[0].at.pxM, lat0)) + 0.6) *
      SMOOTHER_PEAK) /
    MAX_RISE;
  const chasePitch = smoothed(
    over((t, i) => {
      let pitch =
        CHASE_PITCH -
        12 *
          (1 - straight[i]) *
          smoother((t - 1) / 2) *
          (1 - smoother((t - (end - 2.5)) / 2));
      if (kind === "finish") pitch -= 22 * (1 - smoother(t / 2.2));
      for (const { kind: what, sec } of moments)
        pitch +=
          (what === "summit" ? 3 : 1.5) *
          plateau(t, sec, script.hold, 0.8, 0.9);
      return pitch;
    }),
    0.2
  );

  /** One go at the whole move. `stretch` gives a landing with further to
   *  climb than was guessed longer to do it in. */
  const compose = (stretch: number) => {
    const landFor = Math.min(end * 0.45, Math.max(2.2, swing) * stretch);
    const openFor = Math.min(end * 0.3, Math.max(2.4, swing) * stretch);
    /** How far the camera has left the runner for the whole route. */
    const away = over((t) =>
      clamp(
        smoother((t - (end - landFor)) / landFor) +
          (opensWide ? 1 - smoother((t - 0.4) / openFor) : 0),
        0,
        1
      )
    );

    // The bearing again, knowing where it will rest: the turn is spent over
    // the whole flight and not saved for its end.
    const resting = (i: number) => i * DT > end - 0.2;
    const follow = trust.map((x, i) => (resting(i) ? 1e5 : x * (1 - away[i])));
    let bearing: Float64Array | null = null;
    let rest = choices[0];
    for (const choice of choices) {
      bearing = steer(
        heading.map((x, i) => (resting(i) ? choice.bearing : x)),
        follow,
        drift
      );
      if (bearing) {
        rest = choice;
        break;
      }
    }
    if (!bearing) {
      bearing = free;
      rest = { ...rest, at: fit(free[count - 1]), bearing: free[count - 1] };
    }
    // Within a hair of the one asked for, and where the sway starts from.
    const wide = poseOf(rest.at, bearing[count - 1]);
    const opening = opensWide ? poseOf(fit(bearing[0]), bearing[0]) : wide;

    const zoom = chaseZoom(road, bearing, chasePitch, bySpeed, frame, lat0);
    if (kind === "finish")
      zoom.forEach((_, i) => {
        zoom[i] -= 1.2 * (1 - smoother((i * DT) / 2.2));
      });
    const poses = Array.from(away, (share, i) =>
      between(
        {
          lon: lon0 + lookX[i] / degreeX,
          lat: lat0 + lookY[i] / DEGREE_M,
          zoom: zoom[i],
          bearing: bearing[i],
          pitch: chasePitch[i],
        },
        // The bearing has its own way to where it rests.
        { ...(i < count / 2 ? opening : wide), bearing: bearing[i] },
        share
      )
    );
    // Still running as the camera leaves them, they may be on the far side
    // of the route from where it is going: it stands off until they are not.
    const standOff = roundAbout(
      over((_, i) => {
        const east = road.runX[i] - (poses[i].lon - lon0) * degreeX;
        const north = road.runY[i] - (poses[i].lat - lat0) * DEGREE_M;
        const at = onScreen(east, north, {
          bearing: poses[i].bearing,
          pitch: poses[i].pitch,
          pxM: pxPerMetre(poses[i].zoom, lat0),
          cameraPx: cameraPx(frame.height),
        });
        if (!at) return 0;
        const most = KEEP_LEAVING_X * frame.width;
        return Math.max(0, Math.log2(Math.abs(at.right) / most));
      })
    );
    poses.forEach((pose, i) => {
      pose.zoom -= standOff[i];
    });
    return { poses, rest: wide };
  };
  let made = compose(1);
  for (let round = 0, stretch = 1; round < 3; round++) {
    const rise = peak(
      rateOf(
        smoothed(
          made.poses.map((p) => p.zoom),
          0.05
        )
      )
    );
    if (rise <= MAX_RISE) break;
    stretch *= Math.min(1.4, (rise / MAX_RISE) * 1.05);
    made = compose(stretch);
  }

  const { poses, rest } = made;
  const curve = (of: keyof Pose) => Float64Array.from(poses, (p) => p[of]);
  const curves = {
    lon: curve("lon"),
    lat: curve("lat"),
    zoom: curve("zoom"),
    bearing: curve("bearing"),
    pitch: curve("pitch"),
  };
  // Two steps past the arrival the curve through the distances is flat.
  const landedMs = (Math.ceil(arrive / DT) + 2) * DT * 1000;
  const durationMs = end * 1000;
  const distAt = (ms: number) =>
    ms >= landedMs ? totalDistM : readCurve(dist, ms / 1000);
  return {
    durationMs,
    landedMs,
    rest,
    cruiseMps: cruise,
    whole: (bearing) => poseOf(fit(bearing), bearing),
    at(ms) {
      if (ms >= durationMs)
        return {
          ...rest,
          bearing: rest.bearing + swayAt((ms - durationMs) / 1000),
          distM: totalDistM,
        };
      const sec = ms / 1000;
      return {
        distM: distAt(ms),
        lon: readCurve(curves.lon, sec),
        lat: readCurve(curves.lat, sec),
        zoom: readCurve(curves.zoom, sec),
        bearing: readCurve(curves.bearing, sec),
        pitch: readCurve(curves.pitch, sec),
      };
    },
    msAtDistance(distM) {
      if (distM <= 0) return 0;
      if (distM >= totalDistM) return landedMs;
      let before = 0;
      let after = landedMs;
      for (let i = 0; i < 24; i++) {
        const mid = (before + after) / 2;
        if (distAt(mid) < distM) before = mid;
        else after = mid;
      }
      return after;
    },
  };
}

/** Degrees either side of the resting shot, `sec` after it is reached: one
 *  whole wave, its clock let go and brought to rest over four seconds so
 *  that it never starts or stops with a jerk. */
function swayAt(sec: number): number {
  const whole = SWAY_MS / 1000;
  const ease = 4;
  const gone = (t: number) => (t < ease ? t ** 2 / (2 * ease) : t - ease / 2);
  if (sec >= whole) return 0;
  const waves =
    sec < whole / 2
      ? gone(sec) / (whole - ease)
      : 1 - gone(whole - sec) / (whole - ease);
  return SWAY_DEG * Math.sin(2 * Math.PI * waves);
}

/** The runner stays inside this much of the frame, either side of the look
 *  point: shares of its width and height. */
const KEEP_X = 0.3;
const KEEP_Y = 0.16;
/** And this much of its width while the camera leaves them for the route. */
const KEEP_LEAVING_X = 0.4;
/** What is done to keep them there is done this long before and after. */
const KEEP_SEC = 0.5;

/** The most of a curve within `KEEP_SEC` either way, smoothed. */
function roundAbout(curve: Float64Array): Float64Array {
  const reach = Math.round(KEEP_SEC / DT);
  return smoothed(
    curve.map((_, i) =>
      curve
        .subarray(Math.max(0, i - reach), i + reach + 1)
        .reduce((most, x) => Math.max(most, x), -Infinity)
    ),
    0.3
  );
}

/** The speed's own zoom, further out wherever the runner would otherwise
 *  leave the picture. */
function chaseZoom(
  road: Road,
  bearing: Float64Array,
  pitch: Float64Array,
  bySpeed: Float64Array,
  frame: FlightFrame,
  lat: number
): Float64Array {
  const count = bearing.length;
  const needed = bearing.map((degrees, i) => {
    const turn = degrees * RAD;
    const east = road.runX[i] - road.lookX[i];
    const north = road.runY[i] - road.lookY[i];
    const aside = Math.abs(east * Math.cos(turn) - north * Math.sin(turn));
    const ahead =
      Math.abs(east * Math.sin(turn) + north * Math.cos(turn)) *
      Math.cos(pitch[i] * RAD);
    return zoomFor(
      Math.min(
        (KEEP_X * frame.width) / (aside + 1),
        (KEEP_Y * frame.height) / (ahead + 1)
      ),
      lat
    );
  });
  const held = roundAbout(needed.map((z) => -z));
  // Then no faster than it may rise: it starts early and not late and fast.
  const zoom = bySpeed.map((z, i) => softMin(z, -held[i]));
  const step = 0.7 * MAX_RISE * DT;
  for (let i = 1; i < count; i++)
    zoom[i] = Math.min(zoom[i], zoom[i - 1] + step);
  for (let i = count - 2; i >= 0; i--)
    zoom[i] = Math.min(zoom[i], zoom[i + 1] + step);
  return smoothed(zoom, 0.2);
}
