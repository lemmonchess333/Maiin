/**
 * Choosing a guided run before the start: off unless picked, set up as the
 * type and length it is, and let go of when the run stops being it.
 */
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";

vi.mock("@/lib/weather", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather")>()),
  getCurrentWeather: vi.fn(async () => null),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "runner" }, profile: {} }),
}));
vi.mock("@/lib/savedRuns", () => ({ fetchSavedRuns: vi.fn(async () => []) }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
// The real sheet's close waits on a transition jsdom does not run.
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({
    open,
    title,
    description,
    children,
  }: {
    open: boolean;
    title: string;
    description?: string;
    children: import("react").ReactNode;
  }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {description}
        {children}
      </div>
    ) : null,
}));
vi.mock("@/lib/coachPlayer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coachPlayer")>()),
  coachRecorded: vi.fn(() => true),
}));
vi.mock("../ShoeSelector", () => ({ default: () => null }));
vi.mock("../RunMapLazy", () => ({ default: () => null }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import RunSetupModal from "../RunSetupModal";
import RunTilePicker from "../RunTilePicker";
import type { RunConfig } from "../runConfigDefaults";
import { coachedRunOf, type CoachedRun } from "@/lib/coachedRun";
import { coachRecorded } from "@/lib/coachPlayer";

afterEach(cleanup);

const row = (value: string) =>
  screen.getByRole("button", { name: `Guided run: ${value}` });

async function pick(from: string, name: RegExp) {
  fireEvent.click(row(from));
  const sheet = await screen.findByRole("dialog", { name: "Guided run" });
  await act(async () => {
    fireEvent.click(within(sheet).getByRole("button", { name }));
  });
}

describe("on Start a run", () => {
  function Picker({ onPickType }: { onPickType: (type: string) => void }) {
    const [coached, setCoached] = useState<CoachedRun | null>(null);
    return (
      <RunTilePicker
        coached={coached}
        onCoachedChange={setCoached}
        paceTable={null}
        selectedShoeId={null}
        onSelectShoe={vi.fn()}
        onPickType={onPickType}
        onMoreOptions={vi.fn()}
        onBack={vi.fn()}
        coachVoice="bright"
      />
    );
  }
  function open() {
    const onPickType = vi.fn();
    render(<Picker onPickType={onPickType} />);
    return onPickType;
  }

  it("is off, and a run starts without one", () => {
    const onPickType = open();
    expect(row("Off")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(onPickType).toHaveBeenCalledWith("easy");
  });

  it("shows the one picked as the type and length it is", async () => {
    const onPickType = open();
    await pick("Off", /Steady with a push/);
    expect(screen.getByRole("radio", { name: "Free" })).toBeChecked();
    expect(screen.getByText(/^25 min( ·|$)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(onPickType).toHaveBeenCalledWith("freerun");
  });

  it("goes when another type is picked", async () => {
    open();
    await pick("Off", /Easy half hour/);
    fireEvent.click(screen.getByRole("radio", { name: "Long" }));
    expect(row("Off")).toBeInTheDocument();
  });

  it("says who talks, and which are not in their voice yet", async () => {
    // Both coaches have recorded all three, so one is played as a new run.
    vi.mocked(coachRecorded).mockImplementation(
      (_, run) => run.id !== "gentle-start"
    );
    open();
    fireEvent.click(row("Off"));
    const sheet = await screen.findByRole("dialog", { name: "Guided run" });
    expect(sheet).toHaveTextContent("Lottie talks you through it");
    const said = (name: RegExp) =>
      within(sheet).getByRole("button", { name }).textContent;
    expect(said(/Easy half hour/)).not.toMatch(/phone’s voice/);
    expect(said(/Gentle start/)).toMatch(/In your phone’s voice for now/);
  });
});

describe("in the full setup", () => {
  const TEMPO: Partial<RunConfig> = {
    activityType: "tempo",
    target: { type: "pace", value: 300 },
    segments: [
      {
        type: "hard",
        label: "Tempo",
        instruction: "Run",
        target: { kind: "duration", seconds: 1200 },
      },
    ],
  };

  const onCancel = vi.fn();
  function open(
    savedPreferences: Partial<RunConfig> = {},
    coached: CoachedRun | null = null
  ) {
    const onStart = vi.fn<(config: RunConfig) => void>();
    render(
      <RunSetupModal
        onStart={onStart}
        onCancel={onCancel}
        coached={coached}
        savedPreferences={savedPreferences}
      />
    );
    return () => {
      fireEvent.click(screen.getByRole("button", { name: /^Start / }));
      return onStart.mock.lastCall![0];
    };
  }

  it("sets up its type and length, with no steps under it and cues on", async () => {
    const start = open({ ...TEMPO, audioCues: false });
    await pick("Off", /Easy half hour/);
    expect(screen.queryByText("Goal")).toBeNull();
    expect(screen.queryByText("Duration")).toBeNull();
    const config = start();
    expect(config).toMatchObject({
      coachedRun: "easy-half-hour",
      activityType: "easy",
      target: { type: "time", value: 1800 },
      audioCues: true,
    });
    expect(config).not.toHaveProperty("segments");
  });

  it("gives the plan's session back when it is turned off", async () => {
    const start = open({ ...TEMPO, audioCues: false });
    await pick("Off", /Easy half hour/);
    await pick("Easy half hour", /^Off$/);
    const config = start();
    expect(config).toMatchObject({ ...TEMPO, audioCues: false });
    expect(config).not.toHaveProperty("coachedRun");
  });

  it("opens on the one picked before it, and hands back what it was left on", async () => {
    const start = open(TEMPO, coachedRunOf("gentle-start"));
    expect(start()).toMatchObject({
      coachedRun: "gentle-start",
      target: { type: "time", value: 1200 },
    });
    await pick("Gentle start", /Steady with a push/);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onCancel).toHaveBeenLastCalledWith(coachedRunOf("steady-push"));
  });

  it("goes with the voice cues it speaks through", async () => {
    const start = open();
    await pick("Off", /Gentle start/);
    fireEvent.click(screen.getByRole("button", { name: /Run controls/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Voice cues" }));
    expect(row("Off")).toBeInTheDocument();
    expect(start()).not.toHaveProperty("coachedRun");
  });
});
