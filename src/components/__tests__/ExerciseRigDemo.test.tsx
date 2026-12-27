/**
 * ExerciseRigDemo — looping form-demo pins.
 *
 *   1. Reduced motion renders the static two-up (start + end extremes),
 *      no cue line, no rAF loop.
 *   2. The animated path opens on the "Set" cue — the lead-in hold that
 *      keeps the figure still until the eye finds it — with the lockout
 *      frame as the first paint.
 *   3. The rep LOOPS: past the first full cycle the cue returns to the
 *      eccentric and frames keep scheduling — "Rep complete" and the
 *      replay control are gone (the Demo1 single-rep settle was
 *      superseded by owner feedback 2026-07-27: reps must repeat like
 *      the demo screens on gym equipment).
 *   4. The 30fps throttle advances in WHOLE intervals, so draw times are
 *      evenly spaced against a 60Hz rAF. The old `= now` re-anchor made
 *      spacing alternate ~33/50ms — the "reps spaz out" judder.
 *
 * The phase timeline itself is pinned in exerciseTempo.test.ts against
 * the pure repSampleLoopedAt — no rAF mocking there.
 */
import type { ReactElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render as renderSync,
  screen,
  act,
  waitFor,
} from "@testing-library/react";

const reduceRef = { current: false };
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduceRef.current,
}));

// Every animated draw is recorded so tests can compare full sequences.
const drawLog: Array<{ t: number; effort: number | undefined }> = [];
const demoRef = { current: { concentricTo: 0 } as Record<string, unknown> };
type TestBeat = {
  t: number;
  label: string;
  cue: string;
  image?: string;
};
const beatsRef = { current: null as readonly TestBeat[] | null };
/* Partial mocks are not an option here — the module is the rig, and its
   real render would need the whole figure. Every export the component
   imports must therefore be listed, which is exactly the trap CLAUDE.md
   names: adding an import to a component breaks a suite that mocks its
   module wholesale, and the failure surfaces at the CALL SITE. */
vi.mock("@/lib/bodyRig", () => ({
  getBodyDemo: () => demoRef.current,
  renderBodyDemo: (id: string, t: number, effort?: number) => {
    drawLog.push({ t, effort });
    return `<svg data-demo="${id}" data-t="${t}"></svg>`;
  },
}));

vi.mock("@/lib/formGuides", () => ({
  getFormBeats: () => beatsRef.current,
  getFormPlayback: () => "cycle",
}));

import { PLACARD_TIMING } from "@/lib/exerciseTempo";
import ExerciseRigDemo from "../ExerciseRigDemo";

async function render(element: ReactElement) {
  let result!: ReturnType<typeof renderSync>;
  await act(async () => {
    result = renderSync(element);
  });
  await waitFor(() => {
    expect(screen.queryByLabelText("Loading exercise demo")).toBeNull();
  });
  return result;
}

/* Controllable rAF harness (the WaterWave pattern): callbacks queue up
 * and step(now) drives exactly one frame at an explicit clock value. */
const rafQueue: FrameRequestCallback[] = [];
let clock = 0;

function step(now: number) {
  clock = now;
  const cbs = rafQueue.splice(0);
  act(() => {
    for (const cb of cbs) cb(now);
  });
}

beforeEach(() => {
  demoRef.current = { concentricTo: 0 };
  beatsRef.current = null;
  rafQueue.length = 0;
  drawLog.length = 0;
  clock = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.spyOn(performance, "now").mockImplementation(() => clock);
});

describe("ExerciseRigDemo", () => {
  it("reduced motion → static two-up, no cue, no loop", async () => {
    reduceRef.current = true;
    const { container } = await render(
      <ExerciseRigDemo exerciseId="squat" name="Barbell Squat" />
    );
    expect(
      screen.getByRole("img", { name: /start and end positions/i })
    ).toBeInTheDocument();
    // Both extremes render (t=0 and t=1).
    expect(container.querySelector('[data-t="0"]')).not.toBeNull();
    expect(container.querySelector('[data-t="1"]')).not.toBeNull();
    for (const svg of container.querySelectorAll("svg[data-t]")) {
      expect(svg.parentElement).toHaveClass("[&>svg]:h-auto", "[&>svg]:w-full");
    }
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/set|lower under control/i)).toBeNull();
    expect(rafQueue.length).toBe(0);
    reduceRef.current = false;
  });

  it("animated path opens on the Set lead-in cue with the lockout frame", async () => {
    reduceRef.current = false;
    const { container } = await render(
      <ExerciseRigDemo exerciseId="squat" name="Barbell Squat" />
    );
    expect(
      screen.getByRole("img", { name: /looping reps/i })
    ).toBeInTheDocument();
    // The loop leads in with "Set" — not already mid-eccentric.
    expect(screen.getByText("Set")).toBeInTheDocument();
    // concentricTo 0 → lockout at t=0; the initial frame is the lockout.
    expect(container.querySelector('[data-t="0"]')).not.toBeNull();
    // No replay control exists anywhere in the looping player.
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("the rep loops — no settle, no Rep complete, frames keep coming", async () => {
    reduceRef.current = false;
    await render(<ExerciseRigDemo exerciseId="squat" name="Barbell Squat" />);
    // Default timing: SET 600 + (1650 ecc + 480 pause + 1050 drive +
    // 480 lockout) = 600 + 3660 cycle.
    step(40);
    step(2350); // 600 + 1650 + 100 → bottom pause
    expect(screen.getByText("Pause")).toBeInTheDocument();
    step(3230); // mid-drive
    expect(screen.getByText("Drive up")).toBeInTheDocument();
    // Past one full cycle: the cue is back on the eccentric — the loop
    // wrapped instead of settling.
    step(600 + 3660 + 300);
    expect(screen.getByText("Lower under control")).toBeInTheDocument();
    expect(screen.queryByText("Rep complete")).toBeNull();
    // Far past the old single-rep total, the loop is still scheduling.
    step(60_000);
    expect(rafQueue.length).toBeGreaterThan(0);
    expect(screen.queryByText("Rep complete")).toBeNull();
  });

  it("a phase change never repaints the initial lockout frame (the one-frame flash)", async () => {
    // Owner device recording 2026-09-02: at every cue change the figure
    // snapped to the lockout pose for a frame. The cue is React state,
    // so a phase change re-rendered the player, and React 19 re-applied
    // the figure's dangerouslySetInnerHTML (a fresh object each render)
    // — overwriting the live frame with the INITIAL svg until the next
    // tick. This drives mid-rep, crosses a phase boundary, and asserts
    // the figure still shows the last DRAWN frame, not the initial one.
    reduceRef.current = false;
    const { container } = await render(
      <ExerciseRigDemo exerciseId="squat" name="Barbell Squat" />
    );
    step(40);
    step(1500); // mid-eccentric: the live frame is t≈0.55, not 0
    expect(container.querySelector('[data-t="0"]')).toBeNull();
    step(2350); // → pause: draws t=1, then cues → React re-render
    expect(screen.getByText("Pause")).toBeInTheDocument();
    expect(container.querySelector('[data-t="1"]')).not.toBeNull();
    expect(container.querySelector('[data-t="0"]')).toBeNull();
  });

  it("a stretch-start demo opens at the BOTTOM and drives first", async () => {
    // `concentricTo` says which end finishes the lift, not where it
    // begins. A squat and a deadlift both lock out standing; the squat
    // starts there, the deadlift starts with the bar on the floor. The
    // player opened every demo at lockout, so the deadlift demo began
    // with the lift already done (owner, 2026-09-02).
    reduceRef.current = false;
    demoRef.current = { concentricTo: 0, startsAt: "stretch" };
    const { container } = await render(
      <ExerciseRigDemo exerciseId="deadlift" name="Deadlift" />
    );
    // concentricTo 0 → lockout at t=0, so the stretched end is t=1.
    expect(container.querySelector('[data-t="1"]')).not.toBeNull();
    expect(container.querySelector('[data-t="0"]')).toBeNull();
    expect(screen.getByText("Set")).toBeInTheDocument();
    step(40);
    // First motion is the DRIVE, not the lower.
    step(900);
    expect(screen.getByText("Drive up")).toBeInTheDocument();
    expect(screen.queryByText("Lower under control")).toBeNull();
  });

  it.each([
    [
      "seated-row",
      "Seated Cable Row",
      "Pull handle to lower ribs",
      "Reach forward under control",
    ],
    [
      "hip-abduction-machine",
      "Hip Abduction Machine",
      "Press knees apart",
      "Bring knees together slowly",
    ],
  ])(
    "%s names its actual drive and return directions",
    async (id, name, drive, eccentric) => {
      reduceRef.current = false;
      demoRef.current = { concentricTo: 1, startsAt: "stretch" };
      await render(<ExerciseRigDemo exerciseId={id} name={name} />);
      step(40);
      step(900);
      expect(screen.getByText(drive)).toBeInTheDocument();
      step(2400);
      expect(screen.getByText(eccentric)).toBeInTheDocument();
      expect(screen.queryByText("Drive up")).toBeNull();
      expect(screen.queryByText("Lower under control")).toBeNull();
    }
  );

  it("cues the burpee's plank brace and soft landing in its forward cycle", async () => {
    reduceRef.current = false;
    demoRef.current = { concentricTo: 1, cycle: true, cycleMs: 3600 };
    await render(<ExerciseRigDemo exerciseId="burpees" name="Burpees" />);
    step(40);
    step(900);
    expect(screen.getByText("Brace in plank, land softly")).toBeInTheDocument();
  });

  it("reduced motion shows the START frame first", async () => {
    // The two-up is start → finish, so a deadlift reads floor-then-
    // standing rather than the reverse.
    reduceRef.current = true;
    demoRef.current = { concentricTo: 0, startsAt: "stretch" };
    const { container } = await render(
      <ExerciseRigDemo exerciseId="deadlift" name="Deadlift" />
    );
    const frames = [...container.querySelectorAll("[data-t]")].map((n) =>
      n.getAttribute("data-t")
    );
    expect(frames).toEqual(["1", "0"]);
    reduceRef.current = false;
  });

  it("a cycle demo opens at t=0, cues the steady rhythm, and never runs backwards", async () => {
    // A gait, a pedal stroke, a jump-and-step-down: the rep player's
    // there-and-back would walk a treadmill backwards.
    reduceRef.current = false;
    demoRef.current = { concentricTo: 1, cycle: true, cycleMs: 1000 };
    const { container } = await render(
      <ExerciseRigDemo exerciseId="treadmill" name="Treadmill" />
    );
    expect(container.querySelector('[data-t="0"]')).not.toBeNull();
    expect(screen.getByText("Set")).toBeInTheDocument();
    step(40);
    for (let now = 700; now <= 2400; now += 1000 / 30) step(now);
    expect(screen.getByText("Steady rhythm")).toBeInTheDocument();
    expect(screen.queryByText("Lower under control")).toBeNull();
    const ts = drawLog.map((d) => d.t);
    // Monotonic between wraps: every decrease is a wrap back near 0,
    // and there are wraps (the cycle repeats).
    let wraps = 0;
    for (let i = 1; i < ts.length; i++) {
      if (ts[i] < ts[i - 1]) {
        wraps++;
        expect(ts[i]).toBeLessThan(0.1);
      }
    }
    expect(wraps).toBeGreaterThan(0);
    expect(Math.max(...ts)).toBeGreaterThan(0.9);
  });

  it("a cycle's reduced-motion two-up shows t=0 and its opposite phase t=0.5", async () => {
    reduceRef.current = true;
    demoRef.current = { concentricTo: 1, cycle: true };
    const { container } = await render(
      <ExerciseRigDemo exerciseId="treadmill" name="Treadmill" />
    );
    expect(
      screen.getByRole("img", {
        name: "Treadmill demonstration · two cycle positions",
      })
    ).toBeInTheDocument();
    const frames = [...container.querySelectorAll("[data-t]")].map((n) =>
      n.getAttribute("data-t")
    );
    expect(frames).toEqual(["0", "0.5"]);
    reduceRef.current = false;
  });

  it("shows Burpees' squat and defining jump as readable reduced-motion stills", async () => {
    reduceRef.current = true;
    demoRef.current = { concentricTo: 1, cycle: true, cycleMs: 3600 };
    const { container } = await render(
      <ExerciseRigDemo exerciseId="burpees" name="Burpees" />
    );
    expect(
      screen.getByRole("img", {
        name: "Burpees demonstration · squat and jump positions",
      })
    ).toBeInTheDocument();
    const frames = [...container.querySelectorAll("[data-t]")].map((node) =>
      node.getAttribute("data-t")
    );
    expect(frames).toEqual(["0", "0.84"]);
    expect(screen.getByText("Squat")).toBeInTheDocument();
    expect(screen.getByText("Jump")).toBeInTheDocument();
    expect(container.querySelectorAll("svg")).toHaveLength(2);
    reduceRef.current = false;
  });

  it("draw spacing is even under a 60Hz rAF (quantized 30fps steps)", async () => {
    reduceRef.current = false;
    await render(<ExerciseRigDemo exerciseId="squat" name="Barbell Squat" />);
    // Drive a 60Hz clock through the middle of the eccentric and read
    // the drawn t values: with quantized stepping every accepted draw
    // lands on the 33.33ms grid, so consecutive t deltas are constant.
    for (let now = 700; now <= 1600; now += 1000 / 60) step(now);
    const ts = drawLog.map((d) => d.t).filter((t) => t > 0.05 && t < 0.6);
    expect(ts.length).toBeGreaterThan(7);
    const deltas = ts.slice(1).map((t, i) => t - ts[i]);
    // Even spacing: no delta more than 1.6× the smallest. The old
    // `= now` re-anchor alternated 16.7/50ms (ratio 3) — judder.
    const min = Math.min(...deltas);
    const max = Math.max(...deltas);
    expect(max / min).toBeLessThan(1.6);
  });

  /* ── Placard mode (2026-09-03) ──────────────────────────────────────
   * The third player: named positions, each held long enough to read
   * its cue, tweening between them — a gym form card animated rather
   * than printed.
   *
   * The clock is DERIVED from PLACARD_TIMING, not written out. The
   * first draft hard-coded a 2160 ms slot; the hold then moved 1600 →
   * 1800 (it is a read budget, and seven words at four a second is
   * 1750), and two of these tests started asserting the wrong
   * position at the right time. The full suite caught it — a
   * single-file run before the constant changed did not. */
  const SLOT = PLACARD_TIMING.holdMs + PLACARD_TIMING.moveMs;
  const PLACARD_BEATS: TestBeat[] = [
    { t: 0, label: "Top position", cue: "Arms locked, chest tall." },
    { t: 0.5, label: "Mid descent", cue: "Elbows travel back." },
    { t: 1, label: "Bottom position", cue: "Upper arms parallel." },
  ];

  it("opens on its FIRST position, NAMED but not captioned", async () => {
    reduceRef.current = false;
    beatsRef.current = PLACARD_BEATS;
    const { container } = await render(
      <ExerciseRigDemo exerciseId="dips" name="Dips" />
    );
    expect(container.querySelector('[data-t="0"]')).not.toBeNull();
    // The label NAMES the position and says where in the sequence it
    // falls. Not the rep player's generic phase word.
    expect(screen.getByText(/Top position/)).toBeInTheDocument();
    expect(screen.getByText("1/3")).toBeInTheDocument();
    expect(screen.queryByText("Set")).toBeNull();
    expect(screen.queryByText("Lower under control")).toBeNull();
    /* The CUE is not on the stage. It belongs to the numbered list
       beneath the player, where it is readable at the reader's own
       pace — which is what let the hold come down from 1750ms. A cue
       under the figure sets the tempo of the whole demo. */
    expect(screen.queryByText("Arms locked, chest tall.")).toBeNull();
    // Nor is the muscle key: the Primary/Secondary pills below the
    // player already carry it, and a second copy cost three lines
    // above the figure.
    expect(screen.queryByText("Primary")).toBeNull();
  });

  it("reports each position to the caller, for the list highlight", async () => {
    reduceRef.current = false;
    beatsRef.current = PLACARD_BEATS;
    const seen: number[] = [];
    await render(
      <ExerciseRigDemo
        exerciseId="dips"
        name="Dips"
        onStep={(i) => seen.push(i)}
      />
    );
    step(40);
    step(SLOT + 100);
    step(2 * SLOT + 100);
    expect(seen).toEqual([1, 2]);
  });

  it("it HOLDS on a position, then tweens to the next", async () => {
    reduceRef.current = false;
    beatsRef.current = PLACARD_BEATS;
    await render(<ExerciseRigDemo exerciseId="dips" name="Dips" />);
    step(40);
    // Anywhere inside the hold the frame is beat 0 EXACTLY — a still,
    // which is what makes the cue readable.
    step(PLACARD_TIMING.holdMs * 0.5);
    step(PLACARD_TIMING.holdMs - 40);
    expect(drawLog.every((d) => d.t === 0)).toBe(true);
    expect(screen.getByText("Top position")).toBeInTheDocument();
    // Into the tween: between beat 0 and beat 1, and the caption still
    // names the position being LEFT, not the one being approached.
    drawLog.length = 0;
    step(PLACARD_TIMING.holdMs + 100);
    expect(drawLog[0].t).toBeGreaterThan(0);
    expect(drawLog[0].t).toBeLessThan(0.5);
    expect(screen.getByText("Top position")).toBeInTheDocument();
    // Next slot: settled on beat 1, captioned as beat 1.
    drawLog.length = 0;
    step(SLOT + 100);
    expect(drawLog[0].t).toBe(0.5);
    expect(screen.getByText(/Mid descent/)).toBeInTheDocument();
    expect(screen.getByText("2/3")).toBeInTheDocument();
  });

  it("the sequence wraps back to the first position and repeats", async () => {
    reduceRef.current = false;
    beatsRef.current = PLACARD_BEATS;
    await render(<ExerciseRigDemo exerciseId="dips" name="Dips" />);
    step(40);
    step(2 * SLOT + 100); // third slot → the bottom
    expect(screen.getByText("Bottom position")).toBeInTheDocument();
    // Past the last slot it is back on the first position — a loop,
    // not a settle.
    step(3 * SLOT + 100);
    expect(screen.getByText("Top position")).toBeInTheDocument();
    expect(rafQueue.length).toBeGreaterThan(0);
  });

  it("effort brightens on the way to the finished position, not away", async () => {
    // concentricTo 0: t=0 IS the finished position, so travelling
    // DOWNWARD in t is the drive. The rep player reads this off a named
    // phase; a placard has only the direction of travel.
    reduceRef.current = false;
    beatsRef.current = PLACARD_BEATS;
    demoRef.current = { concentricTo: 0 };
    await render(<ExerciseRigDemo exerciseId="dips" name="Dips" />);
    step(40);
    drawLog.length = 0;
    step(PLACARD_TIMING.holdMs + 100); // tween 0 → 0.5: away from the finish
    const lowering = drawLog[0].effort!;
    expect(drawLog[0].t).toBeGreaterThan(0); // really mid-tween, not a hold
    drawLog.length = 0;
    // The wrap tween: the last beat (t=1) travelling back to the first
    // (t=0) — toward the finish, so this is the press.
    step(2 * SLOT + PLACARD_TIMING.holdMs + 100);
    const pressing = drawLog[0].effort!;
    expect(drawLog[0].t).toBeLessThan(1);
    expect(pressing).toBeGreaterThan(lowering);
  });

  it("reduced motion falls back to the drawn two-up without frames", async () => {
    // Unframed placards have no pictures to print, so they get the
    // ordinary start-and-end pair like every other demo.
    reduceRef.current = true;
    beatsRef.current = PLACARD_BEATS;
    const { container } = await render(
      <ExerciseRigDemo exerciseId="dips" name="Dips" />
    );
    const frames = [...container.querySelectorAll("[data-t]")].map((n) =>
      n.getAttribute("data-t")
    );
    expect(frames).toHaveLength(2);
    expect(rafQueue.length).toBe(0);
    reduceRef.current = false;
  });

  it("routes a complete supplied sequence to the frame player without drawing the rig", async () => {
    reduceRef.current = false;
    beatsRef.current = Array.from({ length: 6 }, (_, i) => ({
      t: i / 5,
      label: `Position ${i + 1}`,
      cue: `Cue ${i + 1}`,
      image: `form-frames/straight-arm-pulldown/${i + 1}.webp`,
    }));
    const view = await render(
      // A lift with no video: one that has it mounts a single drawing.
      <ExerciseRigDemo
        exerciseId="straight-arm-pulldown"
        name="Straight-Arm Pulldown"
      />
    );
    expect(view.container.querySelectorAll("img")).toHaveLength(2);
    expect(drawLog).toHaveLength(0);
    expect(rafQueue).toHaveLength(0);
  });

  it("a requested cue selects that still and pauses playback", async () => {
    reduceRef.current = false;
    beatsRef.current = Array.from({ length: 6 }, (_, i) => ({
      t: i / 5,
      label: `Position ${i + 1}`,
      cue: `Cue ${i + 1}`,
      image: `form-frames/dips/${i + 1}.webp`,
    }));
    const view = await render(
      <ExerciseRigDemo exerciseId="dips" name="Dips" />
    );
    view.rerender(
      <ExerciseRigDemo
        exerciseId="dips"
        name="Dips"
        stepRequest={{ index: 4, serial: 1 }}
      />
    );
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Dips, Position 5");
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(view.container.querySelectorAll("img")).toHaveLength(1);
  });

  /* ── The capture channel's anchor ────────────────────────────────
   * CLAUDE.md: a capture selector that a component renders standalone
   * must be pinned against the real render. This one earned the rule
   * the hard way — the spec waited on the two-up's accessible name,
   * the placard's still version has no such element, and the capture
   * run broke at `dips`, losing every demo after it. */
  it("marks the reduced-motion roots, and ONLY those", async () => {
    reduceRef.current = true;
    beatsRef.current = null;
    const twoUp = await render(
      <ExerciseRigDemo exerciseId="squat" name="Barbell Squat" />
    );
    expect(twoUp.container.querySelector("[data-demo-still]")).not.toBeNull();
    twoUp.unmount();

    beatsRef.current = PLACARD_BEATS;
    const still = await render(
      <ExerciseRigDemo exerciseId="dips" name="Dips" />
    );
    expect(still.container.querySelector("[data-demo-still]")).not.toBeNull();
    still.unmount();

    /* The animated roots carry no anchor, which is the guarantee the
       old exact-string locator was really enforcing: a looser selector
       once shipped screenshots of a running loop. */
    reduceRef.current = false;
    const placard = await render(
      <ExerciseRigDemo exerciseId="dips" name="Dips" />
    );
    expect(placard.container.querySelector("[data-demo-still]")).toBeNull();
    placard.unmount();

    beatsRef.current = null;
    const looping = await render(
      <ExerciseRigDemo exerciseId="squat" name="Barbell Squat" />
    );
    expect(looping.container.querySelector("[data-demo-still]")).toBeNull();
  });

  it("a demo with no beats is untouched by any of it", async () => {
    // The style is opt-in per exercise: everything without a beat list
    // still plays the two-way rep with its phase cues.
    reduceRef.current = false;
    beatsRef.current = null;
    await render(<ExerciseRigDemo exerciseId="squat" name="Barbell Squat" />);
    expect(screen.getByText("Set")).toBeInTheDocument();
    expect(screen.queryByText("Primary")).toBeNull();
  });
});
