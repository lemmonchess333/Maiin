import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  COACH_VOICES,
  chosenCoachVoice,
  coachVoiceOf,
  DEFAULT_COACH,
} from "../coachVoice";

describe("the coach chosen", () => {
  it("is one of the voices, and none until one is chosen", () => {
    for (const voice of COACH_VOICES) {
      expect(chosenCoachVoice(voice)).toBe(voice);
      expect(coachVoiceOf(voice)).toBe(voice);
    }
    for (const other of [undefined, null, "robot", 3]) {
      expect(chosenCoachVoice(other)).toBeNull();
      expect(coachVoiceOf(other)).toBe(DEFAULT_COACH);
    }
  });

  it("is a list firestore.rules holds the account to", () => {
    const rules = readFileSync("firestore.rules", "utf8");
    const list = rules.match(/data\.coachVoice in \[([^\]]+)\]/)?.[1];
    expect(list?.match(/[a-z]+/g)).toEqual([...COACH_VOICES]);
  });
});
