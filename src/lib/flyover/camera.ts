/**
 * Whose the camera is, and how it changes hands. In flight it follows the
 * plan (`shots.ts`). The person can send it up over the whole route, or
 * take it in their own hands, and give it back: every one of those is one
 * eased move from wherever it is, with the runner going on under it. None
 * of them is an animation of the map's own, which starts from standing and
 * knows nothing of where the flight will be when it ends.
 */
import { turnBetween } from "./curves";
import { between, type Pose } from "./framing";

/** `follow` is the plan's, landing and all. `free` is the person's. */
export type CameraMode = "follow" | "overview" | "free";

/** A spring's stiffness, a second: this one is home in about half a second. */
const QUICK = 4;
const SLOW = 1.8;
/** A move that turns or rises far takes longer over it: at the spring's
 *  fastest, degrees and zoom levels a second. */
const MOST_TURN = 75;
const MOST_RISE = 3.5;
/** Close enough to where it is going to be there. */
const THERE = 0.002;

/** How much of the way is left, `sec` after a critically damped spring was
 *  let go: it leaves from rest, and never goes past. */
const left = (sec: number, stiffness: number) =>
  (1 + stiffness * sec) * Math.exp(-stiffness * sec);

interface Move {
  /** Where it came from, seen from the plan's pose now. */
  from: (plan: Pose) => Pose;
  sinceMs: number;
  stiffness: number;
}

export class FlightCamera {
  private current: CameraMode;
  private above: (() => Pose) | null = null;
  private move: Move | null = null;
  private last: Pose | null = null;
  private held = false;
  /** Reduce Motion: it is where it is asked to be at once. */
  private readonly still: boolean;

  constructor(mode: CameraMode, still: boolean) {
    this.current = mode;
    this.still = still;
  }

  get mode() {
    return this.current;
  }

  /** On its way from one place to another. */
  get moving() {
    return this.move !== null && !this.held;
  }

  /** A finger is on the map: the camera waits under it. */
  get waiting() {
    return this.held;
  }

  /** Where it looks now, given where the plan does. Null while it is not
   *  ours to move. */
  look(plan: Pose, nowMs: number): Pose | null {
    if (this.held || this.current === "free") return null;
    const to = this.goal(plan);
    let pose = to;
    if (this.move) {
      const { from, sinceMs, stiffness } = this.move;
      const share = left(Math.max(0, nowMs - sinceMs) / 1000, stiffness);
      if (share < THERE) this.move = null;
      else pose = between(to, from(plan), share);
    }
    this.last = pose;
    return pose;
  }

  /** With the runner, from `now`, or from where it last was. */
  follow(plan: Pose, nowMs: number, now?: Pose) {
    this.current = "follow";
    this.held = false;
    this.leave(plan, nowMs, now);
  }

  /** Up over the whole route, seen from `above`. */
  overview(above: Pose, plan: Pose, nowMs: number, now?: Pose) {
    this.current = "overview";
    this.held = false;
    this.above = () => above;
    this.leave(plan, nowMs, now);
  }

  /** The person has it. */
  take() {
    this.current = "free";
    this.held = false;
    this.move = null;
  }

  hold() {
    if (this.current !== "free") this.held = true;
  }

  /** The finger went up and had moved nothing: the camera catches up. */
  release(plan: Pose, nowMs: number) {
    if (!this.held) return;
    this.held = false;
    if (this.last) this.leave(plan, nowMs, this.last);
  }

  /** The plan has changed under it, at the same place along the run: what
   *  is different is carried over and let go of on the way. */
  carryOver(plan: Pose, nowMs: number) {
    const was = this.last;
    if (this.current !== "follow" || !was || this.still) return;
    const turn = turnBetween(plan.bearing, was.bearing);
    this.start(plan, was, nowMs, (now) => ({
      lon: now.lon + was.lon - plan.lon,
      lat: now.lat + was.lat - plan.lat,
      zoom: now.zoom + was.zoom - plan.zoom,
      pitch: now.pitch + was.pitch - plan.pitch,
      bearing: now.bearing + turn,
    }));
  }

  /** Wherever it was is forgotten: the next picture is a new one. */
  cut() {
    this.move = null;
    this.last = null;
    this.held = false;
  }

  /** Where it is going to be, or be on its way to, at each of the film's
   *  times: the same function for as long as that is the same film. */
  way(shots: { at: (ms: number) => Pose }): (ms: number) => Pose {
    return this.current === "overview" && this.above ? this.above : shots.at;
  }

  private goal(plan: Pose): Pose {
    return this.current === "overview" && this.above ? this.above() : plan;
  }

  private leave(plan: Pose, nowMs: number, now = this.last) {
    this.move = null;
    if (!now || this.still) return;
    const to = this.goal(plan);
    // The short way round, and kept to it while the plan goes on turning.
    const bearing = to.bearing + turnBetween(to.bearing, now.bearing);
    this.start(to, now, nowMs, () => ({ ...now, bearing }));
  }

  private start(to: Pose, now: Pose, sinceMs: number, from: Move["from"]) {
    const turn = Math.abs(turnBetween(to.bearing, now.bearing));
    const rise = Math.abs(to.zoom - now.zoom);
    // The spring is at its fastest one e-th of its stiffness a second.
    const allowed =
      Math.E * Math.min(MOST_TURN / (turn || 1e-6), MOST_RISE / (rise || 1e-6));
    this.move = {
      from,
      sinceMs,
      stiffness: Math.max(SLOW, Math.min(QUICK, allowed)),
    };
  }
}
