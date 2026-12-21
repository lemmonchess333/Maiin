import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "node:module";

/**
 * The command ENVELOPE seam — client send shape ↔ server unwrap shape.
 *
 * This is the gap that let every programme command fail in production for a
 * week. The client posted the command as the whole callable payload; the
 * server read `data && data.command`, a property no client set. Every command
 * then failed `assertClientProgramCommand` with `invalid-argument`, and the
 * user saw "Couldn't save that set. Refreshing." on every single set.
 *
 * Neither existing suite could see it, and that is the lesson worth pinning:
 *
 *   - the client boundary test `vi.mock`s `programCommandClient` away, so
 *     the one line that builds the envelope never runs, and it then feeds the
 *     captured command DIRECTLY into the real validator, i.e. it simulates a
 *     server that already unwrapped correctly;
 *   - `functions/__tests__/programCommands.test.js` imports the pure validator
 *     from `lib/`, so nothing ever evaluates the callable's unwrap expression.
 *
 * This test is deliberately the join: it runs the REAL sender against a stub
 * callable, captures what actually goes over the wire, applies the server's
 * own unwrap, and pushes the result through the real server validator. It
 * fails if either side's shape moves.
 *
 * Since Compat1 (19 December 2026) the only shape is `{ command, expectedUid }`:
 * the server refuses a bare command, which only a client from before the
 * account check sent.
 */
const require = createRequire(import.meta.url);
const programCommands =
  require("../../../../functions/lib/programCommands") as {
    assertClientProgramCommand: (command: unknown) => { kind: string };
  };

/** The server's unwrap, mirrored from functions/index.js applyProgramCommand.
 *  Kept as an expression here on purpose: if the callable's read changes,
 *  this must change with it. A payload that names no account is refused
 *  before the command is read. */
function serverUnwrap(data: unknown): unknown {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !Object.prototype.hasOwnProperty.call(data, "expectedUid")
  )
    throw new Error("A programme command must name its account.");
  return (data as { command?: unknown }).command;
}

const captured: unknown[] = [];
const mockCall = vi.fn(async (payload: unknown) => {
  captured.push(payload);
  return { data: {} };
});

// NOT mocking programCommandClient — that module under test is the whole point.
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: () => mockCall,
}));

/** The real shape `useProgram.skipWorkoutDay` posts: the command's kind and
 *  id, and the precondition triple. Invented fields are rejected by
 *  `assertKeys`, which is the point — this fixture is only meaningful if it
 *  is the command production actually sends. (It was a `logExercise` set
 *  until #2284 moved progression to the finish and the app stopped sending
 *  one.) */
const SKIP_WORKOUT_DAY_COMMAND = {
  kind: "skipWorkoutDay" as const,
  commandId: "11111111-1111-4111-8111-111111111111",
  dayIndex: 0,
  expectedWeekNumber: 1,
  expectedDaySignature: "sig-abc",
};

beforeEach(() => {
  captured.length = 0;
  mockCall.mockClear();
});

describe("programme command envelope — client send ↔ server unwrap", () => {
  it("what the client posts survives the server's unwrap and validates", async () => {
    const { sendProgramCommand } = await import("../programCommandClient");
    await sendProgramCommand(SKIP_WORKOUT_DAY_COMMAND, "alice");

    expect(captured).toEqual([
      { command: SKIP_WORKOUT_DAY_COMMAND, expectedUid: "alice" },
    ]);
    // The join: the server's own unwrap applied to the real posted payload,
    // fed to the real server validator.
    const validated = programCommands.assertClientProgramCommand(
      serverUnwrap(captured[0])
    );
    expect(validated.kind).toBe("skipWorkoutDay");
  });

  it("a bare command, as a client from before the account check sent it, is refused", () => {
    expect(() => serverUnwrap(SKIP_WORKOUT_DAY_COMMAND)).toThrow(
      /must name its account/
    );
    expect(() => serverUnwrap({ command: SKIP_WORKOUT_DAY_COMMAND })).toThrow(
      /must name its account/
    );
  });

  it("an envelope with no command is rejected by the validator", () => {
    // The failure every user once hit on every set, kept legible.
    expect(() =>
      programCommands.assertClientProgramCommand(
        serverUnwrap({ expectedUid: "alice" })
      )
    ).toThrow(/programme command object is required/i);
  });
});
