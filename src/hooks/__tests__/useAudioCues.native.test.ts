/**
 * Native iOS run audio bridge in useAudioCues: routes prime, speak, and reset
 * through TroposRunAudioPlugin (AVAudioSession ducking + lock-screen playback)
 * and falls back cleanly to Web Speech if an older build lacks the plugin.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nativeState = vi.hoisted(() => ({
  native: true,
  prime: vi.fn<() => Promise<{ ok: boolean }>>(),
  speak:
    vi.fn<
      (opts: {
        text: string;
        rate?: number;
        lang?: string;
        interrupt?: boolean;
      }) => Promise<{ spoken: boolean }>
    >(),
  playClips:
    vi.fn<
      (opts: {
        file: string;
        clips: number[];
        interrupt?: boolean;
      }) => Promise<{ played: boolean }>
    >(),
  saveClips:
    vi.fn<
      (opts: { file: string; clips: number[] }) => Promise<{ sound?: string }>
    >(),
  stop: vi.fn<() => Promise<{ ok: boolean }>>(),
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/lib/platform", () => ({
  isNativePlatform: () => nativeState.native,
}));
vi.mock("@capacitor/core", () => ({
  registerPlugin: () =>
    capacitorPlugin({
      prime: nativeState.prime,
      speak: nativeState.speak,
      playClips: nativeState.playClips,
      saveClips: nativeState.saveClips,
      stop: nativeState.stop,
    }),
}));

import { useAudioCues } from "../useAudioCues";
import {
  coachCanSay,
  loadCoach,
  resetCoachForTests,
  saveCueSound,
} from "@/lib/coachPlayer";
import { capacitorPlugin } from "@/test/capacitorPlugin";
import { resetTroposRunAudioForTests } from "@/lib/troposRunAudioPlugin";

class FakeUtterance {
  text: string;
  rate = 1;
  pitch = 1;
  volume = 1;
  lang = "";
  voice: unknown = null;
  constructor(text: string) {
    this.text = text;
  }
}

let webSpoken: string[] = [];

beforeEach(() => {
  resetTroposRunAudioForTests();
  resetCoachForTests();
  nativeState.playClips.mockReset().mockResolvedValue({ played: true });
  nativeState.saveClips
    .mockReset()
    .mockResolvedValue({ sound: "coach-warm-0-100.caf" });
  nativeState.native = true;
  nativeState.prime.mockReset().mockResolvedValue({ ok: true });
  nativeState.speak.mockReset().mockResolvedValue({ spoken: true });
  nativeState.stop.mockReset().mockResolvedValue({ ok: true });
  webSpoken = [];
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  vi.stubGlobal("speechSynthesis", {
    cancel: vi.fn(),
    speak: (u: { text: string }) => {
      if (u.text) webSpoken.push(u.text);
    },
    getVoices: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useAudioCues — native iOS TroposRunAudioPlugin", () => {
  it("routes prime, speak, and reset through TroposRunAudio on native iOS", () => {
    const { result } = renderHook(() => useAudioCues(true, "every_km"));

    act(() => {
      result.current.prime();
      result.current.speak("One kilometre.", { interrupt: true });
      result.current.reset();
    });

    expect(nativeState.prime).toHaveBeenCalledTimes(1);
    expect(nativeState.speak).toHaveBeenCalledWith({
      text: "One kilometre.",
      rate: 0.9,
      lang: "en-GB",
      interrupt: true,
    });
    expect(nativeState.stop).toHaveBeenCalledTimes(1);
    expect(webSpoken).toEqual([]);
  });

  it("falls back to Web Speech if an older native build lacks TroposRunAudio", async () => {
    nativeState.speak.mockRejectedValueOnce(new Error("not implemented"));
    const { result } = renderHook(() => useAudioCues(true, "every_km"));

    act(() => {
      result.current.speak("Halfway there.");
    });

    await waitFor(() => expect(webSpoken).toEqual(["Halfway there."]));

    // Subsequent cues skip the missing plugin and go straight to Web Speech.
    act(() => {
      result.current.speak("Final stretch.");
    });
    expect(nativeState.speak).toHaveBeenCalledTimes(1);
    expect(webSpoken).toEqual(["Halfway there.", "Final stretch."]);
  });
});

describe("useAudioCues — a coach's recordings on the iPhone", () => {
  /** Two clips recorded: bytes 0–99 and 100–149. */
  beforeEach(async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ "Go.": 100, "Halfway.": 50 }))
    );
    await loadCoach("warm");
  });
  const coached = () =>
    renderHook(() => useAudioCues(true, "every_km", { voice: "warm" })).result;

  it("plays the clips a cue is made of out of the coach's file", async () => {
    const cues = coached();
    act(() => cues.current.speak("Go. Halfway.", { interrupt: true }));
    await waitFor(() =>
      expect(nativeState.playClips).toHaveBeenCalledWith({
        file: expect.stringMatching(/warm.*\.mp3/),
        clips: [0, 100, 100, 50],
        interrupt: true,
      })
    );
    expect(nativeState.speak).not.toHaveBeenCalled();
    expect(webSpoken).toEqual([]);
  });

  /* What a locked phone plays as a rest ends: the app is asleep by then. */
  it("keeps a line as a sound for a notification, and only a line it has", async () => {
    expect(await saveCueSound("warm", "Halfway. Go.")).toBe(
      "coach-warm-0-100.caf"
    );
    expect(nativeState.saveClips).toHaveBeenCalledWith({
      file: expect.stringMatching(/warm.*\.mp3/),
      clips: [100, 50, 0, 100],
    });
    expect(await saveCueSound("warm", "Kennedy shuffle.")).toBeNull();
    expect(nativeState.saveClips).toHaveBeenCalledTimes(1);
  });

  it("has no sound to give in an iPhone build that cannot make one", async () => {
    nativeState.saveClips.mockRejectedValue(new Error("not implemented"));
    expect(await saveCueSound("warm", "Go.")).toBeNull();
    nativeState.saveClips.mockResolvedValue({});
    expect(await saveCueSound("warm", "Go.")).toBeNull();
  });

  it("knows what a coach has recorded, and says yes until it can tell", () => {
    expect(coachCanSay("warm", "Go. Halfway.")).toBe(true);
    expect(coachCanSay("warm", "Kennedy shuffle.")).toBe(false);
    expect(coachCanSay("bright", "Kennedy shuffle.")).toBe(true);
  });

  it("asks for the file's index and never for the sound itself", () => {
    const asked = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/\.json/);
  });

  it("says a line nobody recorded in the phone's voice, in its turn", async () => {
    const order: string[] = [];
    nativeState.playClips.mockImplementation(async () => {
      order.push("coach");
      return { played: true };
    });
    nativeState.speak.mockImplementation(async ({ text }) => {
      order.push(text);
      return { spoken: true };
    });
    const cues = coached();
    act(() => {
      cues.current.speak("Go.");
      cues.current.speak("Kennedy shuffle.");
      cues.current.speak("Halfway.");
    });
    await waitFor(() =>
      expect(order).toEqual(["coach", "Kennedy shuffle.", "coach"])
    );
  });

  it.each([
    ["plays nothing", async () => ({ played: false })],
    [
      "refuses",
      async () => {
        throw new Error("not implemented");
      },
    ],
  ])("speaks the line when the phone %s", async (_case, answer) => {
    nativeState.playClips.mockImplementation(answer);
    const cues = coached();
    act(() => cues.current.speak("Go."));
    await waitFor(() => expect(nativeState.speak).toHaveBeenCalledTimes(1));
    expect(nativeState.speak.mock.calls[0][0].text).toBe("Go.");
  });

  it("says the next line when one before it failed", async () => {
    nativeState.playClips.mockResolvedValueOnce({ played: false });
    nativeState.speak.mockImplementationOnce(() => {
      throw new Error("no voice");
    });
    const cues = coached();
    act(() => {
      cues.current.speak("Go.");
      cues.current.speak("Halfway.");
    });
    await waitFor(() => expect(nativeState.playClips).toHaveBeenCalledTimes(2));
  });

  it("says nothing with voice cues off", async () => {
    const { result } = renderHook(() =>
      useAudioCues(false, "every_km", { voice: "warm" })
    );
    act(() => result.current.speak("Go."));
    await act(async () => {});
    expect(nativeState.playClips).not.toHaveBeenCalled();
    expect(nativeState.speak).not.toHaveBeenCalled();
  });
});
