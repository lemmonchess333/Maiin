import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isVoiceFoodInputSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function voiceErrorMessage(code: string): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow it in browser settings to dictate meals.";
    case "no-speech":
      return "Didn’t hear anything — tap the mic and speak clearly.";
    case "audio-capture":
      return "No microphone found on this device.";
    case "network":
      return "Voice input needs an internet connection.";
    default:
      return "Couldn’t transcribe voice right now. Try typing instead.";
  }
}

export function joinSpokenTranscript(base: string, spoken: string): string {
  const cleanBase = base.trim();
  const cleanSpoken = spoken.trim();
  if (!cleanSpoken) return cleanBase;
  if (!cleanBase) return cleanSpoken;
  return cleanBase.endsWith(",")
    ? `${cleanBase} ${cleanSpoken}`
    : `${cleanBase}, ${cleanSpoken}`;
}

export interface UseVoiceFoodInputOptions {
  /** Called live as interim and final words arrive. */
  onTranscript: (combinedText: string) => void;
  /** Called once when listening finishes with at least one spoken word. */
  onComplete?: (finalText: string) => void;
  /** Called when speech recognition reports an actionable error. */
  onError?: (message: string) => void;
}

export interface VoiceFoodInputState {
  supported: boolean;
  listening: boolean;
  start: (existingInput: string) => void;
  stop: () => void;
  toggle: (existingInput: string) => void;
}

export function useVoiceFoodInput({
  onTranscript,
  onComplete,
  onError,
}: UseVoiceFoodInputOptions): VoiceFoodInputState {
  const supported = isVoiceFoodInputSupported();
  const [listening, setListening] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef("");
  const finalSpokenRef = useRef("");
  const latestSpokenRef = useRef("");
  const callbacksRef = useRef({ onTranscript, onComplete, onError });
  useEffect(() => {
    callbacksRef.current = { onTranscript, onComplete, onError };
  }, [onTranscript, onComplete, onError]);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    if (!rec) return;
    try {
      rec.stop();
    } catch {
      /* already stopped */
    }
  }, []);

  const start = useCallback((existingInput: string) => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        /* ignore cleanup race */
      }
      recognitionRef.current = null;
    }

    baseTextRef.current = existingInput;
    finalSpokenRef.current = "";
    latestSpokenRef.current = "";

    const rec = new Ctor();
    rec.lang =
      (typeof navigator !== "undefined" && navigator.language) || "en-GB";
    rec.continuous = false;
    rec.interimResults = true;

    rec.onresult = (event) => {
      let finals = finalSpokenRef.current;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result?.[0]?.transcript ?? "";
        if (result?.isFinal) {
          finals = finals ? `${finals} ${piece.trim()}` : piece.trim();
        } else {
          interim = interim ? `${interim} ${piece.trim()}` : piece.trim();
        }
      }
      finalSpokenRef.current = finals;
      const spoken = [finals, interim].filter(Boolean).join(" ").trim();
      latestSpokenRef.current = spoken;
      if (spoken) {
        callbacksRef.current.onTranscript(
          joinSpokenTranscript(baseTextRef.current, spoken)
        );
      }
    };

    rec.onerror = (event) => {
      const msg = voiceErrorMessage(event.error);
      if (msg) callbacksRef.current.onError?.(msg);
      setListening(false);
      recognitionRef.current = null;
    };

    rec.onend = () => {
      setListening(false);
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
      const finalSpoken = (
        finalSpokenRef.current || latestSpokenRef.current
      ).trim();
      if (finalSpoken) {
        callbacksRef.current.onComplete?.(
          joinSpokenTranscript(baseTextRef.current, finalSpoken)
        );
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      callbacksRef.current.onError?.(
        "Couldn’t start microphone right now. Try again."
      );
    }
  }, []);

  const toggle = useCallback(
    (existingInput: string) => {
      if (listening) {
        stop();
      } else {
        start(existingInput);
      }
    },
    [listening, start, stop]
  );

  useEffect(
    () => () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          /* ignore */
        }
        recognitionRef.current = null;
      }
    },
    []
  );

  return { supported, listening, start, stop, toggle };
}
