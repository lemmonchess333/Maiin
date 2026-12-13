import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  isVoiceFoodInputSupported,
  joinSpokenTranscript,
  useVoiceFoodInput,
  voiceErrorMessage,
  type SpeechRecognitionLike,
} from "../useVoiceFoodInput";

const platform = vi.hoisted(() => ({ native: false }));
vi.mock("@/lib/platform", () => ({
  isNativePlatform: () => platform.native,
}));

let latestInstance: MockRecognition | null = null;

class MockRecognition implements SpeechRecognitionLike {
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: SpeechRecognitionLike["onresult"] = null;
  onerror: SpeechRecognitionLike["onerror"] = null;
  onend: SpeechRecognitionLike["onend"] = null;
  start = vi.fn();
  stop = vi.fn(() => {
    this.onend?.();
  });
  abort = vi.fn();
  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    latestInstance = this;
  }
}

beforeEach(() => {
  latestInstance = null;
  platform.native = false;
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  vi.restoreAllMocks();
});

describe("useVoiceFoodInput helpers", () => {
  it("reports unsupported when SpeechRecognition is absent and supported when webkitSpeechRecognition exists", () => {
    expect(isVoiceFoodInputSupported()).toBe(false);
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition =
      MockRecognition;
    expect(isVoiceFoodInputSupported()).toBe(true);
  });

  it("offers no mic in the phone app, whose keyboard dictates instead", () => {
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition =
      MockRecognition;
    platform.native = true;
    expect(isVoiceFoodInputSupported()).toBe(false);
    platform.native = false;
    expect(isVoiceFoodInputSupported()).toBe(true);
  });

  it("joins spoken transcripts cleanly with existing composer text", () => {
    expect(joinSpokenTranscript("", "200g chicken")).toBe("200g chicken");
    expect(joinSpokenTranscript("2 eggs", "toast")).toBe("2 eggs, toast");
    expect(joinSpokenTranscript("2 eggs,", "toast")).toBe("2 eggs, toast");
    expect(joinSpokenTranscript("2 eggs", "   ")).toBe("2 eggs");
  });

  it("maps error codes to calm actionable messages and ignores aborted", () => {
    expect(voiceErrorMessage("aborted")).toBeNull();
    expect(voiceErrorMessage("not-allowed")).toMatch(/microphone access/i);
    expect(voiceErrorMessage("no-speech")).toMatch(/didn’t hear/i);
    expect(voiceErrorMessage("audio-capture")).toMatch(/no microphone/i);
    expect(voiceErrorMessage("network")).toMatch(/internet connection/i);
  });
});

describe("useVoiceFoodInput hook", () => {
  it("streams interim and final results into onTranscript and finishes with onComplete", () => {
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition =
      MockRecognition;
    const onTranscript = vi.fn();
    const onComplete = vi.fn();
    const onError = vi.fn();

    const { result, unmount } = renderHook(() =>
      useVoiceFoodInput({ onTranscript, onComplete, onError })
    );

    expect(result.current.supported).toBe(true);
    expect(result.current.listening).toBe(false);

    act(() => {
      result.current.toggle("2 eggs");
    });

    expect(result.current.listening).toBe(true);
    expect(latestInstance?.start).toHaveBeenCalledOnce();
    expect(latestInstance?.interimResults).toBe(true);

    act(() => {
      latestInstance?.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: { isFinal: false, 0: { transcript: "sourdough" } },
        },
      });
    });
    expect(onTranscript).toHaveBeenLastCalledWith("2 eggs, sourdough");

    act(() => {
      latestInstance?.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: { isFinal: true, 0: { transcript: "sourdough toast" } },
        },
      });
      latestInstance?.onend?.();
    });

    expect(result.current.listening).toBe(false);
    expect(onTranscript).toHaveBeenLastCalledWith("2 eggs, sourdough toast");
    expect(onComplete).toHaveBeenCalledWith("2 eggs, sourdough toast");
    expect(onError).not.toHaveBeenCalled();

    unmount();
  });

  it("surfaces permission errors and aborts active recognition on unmount", () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition =
      MockRecognition;
    const onError = vi.fn();

    const { result, unmount } = renderHook(() =>
      useVoiceFoodInput({ onTranscript: vi.fn(), onError })
    );

    act(() => {
      result.current.start("");
    });
    const activeRec = latestInstance!;
    unmount();
    expect(activeRec.abort).toHaveBeenCalledOnce();

    const second = renderHook(() =>
      useVoiceFoodInput({ onTranscript: vi.fn(), onError })
    );
    act(() => {
      second.result.current.start("");
      latestInstance?.onerror?.({ error: "not-allowed" });
    });
    expect(second.result.current.listening).toBe(false);
    expect(onError).toHaveBeenCalledWith(
      expect.stringMatching(/microphone access/i)
    );
    second.unmount();
  });
});
