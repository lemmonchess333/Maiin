/**
 * The coach picker, and the two places that show it: the question before a
 * first run (its answers are in Run.startOnArrival.test.tsx) and Settings.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CoachPicker from "../CoachPicker";
import { MemoryRouter } from "react-router-dom";
import SettingsCoachVoice from "@/pages/settings/SettingsCoachVoice";
import { liftSampleCue } from "@/features/program/liftCues";
import type { UserProfile } from "@/lib/auth";
import { COACHES, coachSampleCue, DEFAULT_COACH } from "@/lib/coachVoice";

const h = vi.hoisted(() => ({
  seconds: 2,
  played: [] as [string, string][],
  spoken: [] as string[],
  stops: 0,
  toasts: [] as string[],
  auth: {} as Record<string, unknown>,
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => h.auth }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
vi.mock("@/lib/coachPlayer", () => ({
  loadCoach: async () => {},
  playCue: async (coach: string, cue: string) => {
    h.played.push([coach, cue]);
    return h.seconds;
  },
  stopVoices: () => {
    h.stops += 1;
  },
}));
vi.mock("@/lib/phoneVoice", () => ({
  speakAsPhone: (line: string) => h.spoken.push(line),
}));
vi.mock("@/lib/toast", () => ({
  toast: { error: (m: string) => h.toasts.push(m) },
}));

const [first, second] = COACHES;
const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(h, {
    seconds: 2,
    played: [],
    spoken: [],
    stops: 0,
    toasts: [],
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CoachPicker", () => {
  it("plays a voice without choosing it, and offers Stop until it ends", async () => {
    const onChange = vi.fn();
    render(<CoachPicker value={first.id} onChange={onChange} />);
    await tap(`Hear ${second.name}`);
    expect(h.played).toEqual([[second.id, coachSampleCue("km")]]);
    expect(onChange).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: `Stop ${second.name}` })
    ).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2000));
    expect(
      screen.getByRole("button", { name: `Hear ${second.name}` })
    ).toBeInTheDocument();
  });

  it("stops on a second tap, and before another voice speaks", async () => {
    render(<CoachPicker value={first.id} onChange={() => {}} />);
    await tap(`Hear ${first.name}`);
    await tap(`Stop ${first.name}`);
    expect(h.stops).toBe(1);
    expect(h.played).toHaveLength(1);
    await tap(`Hear ${first.name}`);
    await tap(`Hear ${second.name}`);
    expect(h.stops).toBe(2);
    expect(h.played.at(-1)?.[0]).toBe(second.id);
    expect(screen.queryAllByRole("button", { name: /^Stop/ })).toHaveLength(1);
  });

  it("falls silent when it closes mid-line", async () => {
    const view = render(<CoachPicker value={first.id} onChange={() => {}} />);
    await tap(`Hear ${first.name}`);
    view.unmount();
    expect(h.stops).toBe(1);
  });

  it("says so when a voice can't be played", async () => {
    h.seconds = 0;
    render(<CoachPicker value={first.id} onChange={() => {}} />);
    await tap(`Hear ${first.name}`);
    expect(h.toasts).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: `Hear ${first.name}` })
    ).toBeInTheDocument();
  });

  it("is chosen by tap or by arrow key", () => {
    const onChange = vi.fn();
    render(<CoachPicker value={first.id} onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: second.name }));
    fireEvent.keyDown(screen.getByRole("radio", { name: first.name }), {
      key: "ArrowDown",
    });
    expect(onChange.mock.calls).toEqual([[second.id], [second.id]]);
  });
});

describe("Settings › Coach voice", () => {
  const show = (profile: Partial<UserProfile>, ok = true) => {
    const updateProfile = vi.fn(async () =>
      ok ? ({ ok: true } as const) : ({ ok: false, error: null } as const)
    );
    h.auth = { profile: { uid: "u1", ...profile }, updateProfile };
    render(
      <MemoryRouter>
        <SettingsCoachVoice />
      </MemoryRouter>
    );
    return updateProfile;
  };

  it("offers the phone's own voice beside the coaches, and saves the choice", async () => {
    const updateProfile = show({});
    expect(screen.getAllByRole("radio")).toHaveLength(COACHES.length + 1);
    expect(screen.getByRole("radio", { name: COACHES[0].name })).toBeChecked();
    expect(DEFAULT_COACH).toBe(COACHES[0].id);
    const phone = screen.getByRole("radio", { name: "Phone’s voice" });
    await act(async () => {
      fireEvent.click(phone);
    });
    expect(updateProfile).toHaveBeenCalledWith({ coachVoice: "phone" });
    expect(phone).toBeChecked();
    await tap("Hear Phone’s voice");
    expect(h.spoken).toEqual([coachSampleCue("km")]);
  });

  it("goes back when the choice isn't saved", async () => {
    show({ coachVoice: "warm" }, false);
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: first.name }));
    });
    expect(screen.getByRole("radio", { name: second.name })).toBeChecked();
  });

  it("says the coaches are AI voices", () => {
    show({});
    expect(screen.getByText(/are AI voices/)).toBeInTheDocument();
  });

  it("switches them on for runs and for workouts, each on its own", async () => {
    const updateProfile = show({});
    const runs = screen.getByRole("switch", { name: "Coach on runs" });
    const workouts = screen.getByRole("switch", { name: "Coach in workouts" });
    // A run has always started with them; a workout asks first.
    expect(runs).toBeChecked();
    expect(workouts).not.toBeChecked();
    await act(async () => {
      fireEvent.click(workouts);
      fireEvent.click(runs);
    });
    expect(updateProfile.mock.calls).toEqual([
      [{ liftCues: true }],
      [{ audioCues: false }],
    ]);
    expect(runs).not.toBeChecked();
    expect(workouts).toBeChecked();
  });

  it("lets someone who doesn't run hear a workout's line", async () => {
    show({
      weekSchedule: [{ day: 1, type: "lift" }],
    });
    await tap(`Hear ${first.name}`);
    expect(h.played).toEqual([[first.id, liftSampleCue("kg")]]);
  });
});
