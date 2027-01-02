import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FUNCTIONS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

/**
 * What a process that has loaded `functions/index.js`, as each deployed
 * function does, writes when `code` runs. A process of its own, because the
 * level is in the line that leaves it, and a test's console is not that.
 */
function written(code) {
  const run = spawnSync(
    process.execPath,
    ["-e", `require("./index.js"); ${code}; process.exit(0);`],
    { cwd: FUNCTIONS, encoding: "utf8" }
  );
  expect(run.status, run.stderr).toBe(0);
  return { out: run.stdout.trim(), err: run.stderr.trim() };
}

describe("the level of what the server logs", () => {
  it("files a console.error as an error, in one entry that keeps every detail", () => {
    const { err } = written(
      `console.error("completeOnboarding error:", {
        message: "the write was refused",
        code: "permission-denied",
        stack: "a long line, past the width at which Node breaks an object up",
      })`
    );
    expect(err.split("\n")).toHaveLength(1);
    const entry = JSON.parse(err);
    expect(entry.severity).toBe("ERROR");
    expect(entry.message).toContain("completeOnboarding error:");
    expect(entry.message).toContain("the write was refused");
    expect(entry.message).toContain("permission-denied");
  });

  it("keeps a thrown error's stack", () => {
    const { err } = written(
      `console.error("Error analyzing food:", new TypeError("no candidates"))`
    );
    const entry = JSON.parse(err);
    expect(entry.severity).toBe("ERROR");
    expect(entry.message).toMatch(/TypeError: no candidates\n\s+at /);
  });

  it("leaves logger.error, a warning and a plain line as they were", () => {
    const { out, err } = written(
      `require("firebase-functions/v1").logger.error("refused", { code: 7 });
       console.warn(JSON.stringify({ r1aEvent: "x" }));
       console.log("starting")`
    );
    const [error, warning] = err.split("\n");
    expect(JSON.parse(error)).toMatchObject({ severity: "ERROR", code: 7 });
    expect(JSON.parse(warning)).toEqual({ r1aEvent: "x" });
    expect(out).toBe("starting");
  });
});
