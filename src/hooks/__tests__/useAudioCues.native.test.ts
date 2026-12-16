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
  registerPlugin: () => ({
    prime: nativeState.prime,
    speak: nativeState.speak,
    stop: nativeState.stop,
  }),
}));

import { useAudioCues } from "../useAudioCues";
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
