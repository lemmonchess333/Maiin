/**
 * The two session hooks that say no: the Stop hook that holds a cloud
 * session to `scripts/check.sh`, and the guard on whole-tree overwrites.
 * Each runs for real, against a small repository of its own with a stand-in
 * check, since a hook that breaks says nothing: Claude Code treats any exit
 * but 0 and 2 as the hook's fault and lets the session finish.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HOOKS = resolve(process.cwd(), ".claude/hooks");
let repo: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });

/** The stand-in check: counts its runs, then passes or fails. */
function check(exit: 0 | 1) {
  writeFileSync(
    join(repo, "scripts/check.sh"),
    `echo run >> .git/runs\necho "1 test failed"\nexit ${exit}\n`
  );
}
const runs = () => {
  try {
    return readFileSync(join(repo, ".git/runs"), "utf8").trim().split("\n")
      .length;
  } catch {
    return 0;
  }
};

function stop(input: object = {}, env: Record<string, string> = {}) {
  const out = spawnSync("bash", [join(HOOKS, "on-stop.sh")], {
    encoding: "utf8",
    input: JSON.stringify({ session_id: "s1", background_tasks: [], ...input }),
    env: {
      ...process.env,
      CLAUDE_CODE_REMOTE: "true",
      CLAUDE_PROJECT_DIR: repo,
      ...env,
    },
  });
  return { code: out.status, stdout: out.stdout, stderr: out.stderr };
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "on-stop-"));
  mkdirSync(join(repo, "scripts"));
  check(0);
  git("init", "-q", "-b", "work");
  git("config", "user.email", "test@tropos.test");
  git("config", "user.name", "Test");
  // A throwaway repo inherits the machine's commit.gpgsign. `--no-verify`
  // skips hooks, not signing, and a hung signer blows the 10 s hook timeout.
  git("config", "commit.gpgsign", "false");
  git("add", "-A");
  git("commit", "-q", "-m", "start", "--no-verify");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("the Stop hook", () => {
  it("lets a session finish when the checks pass", () => {
    expect(stop().code).toBe(0);
    expect(runs()).toBe(1);
  });

  it("sends a failing session back with what failed", () => {
    check(1);
    const out = stop();
    expect(out.code).toBe(2);
    expect(out.stderr).toContain("1 test failed");
    // Claude Code reads an empty stdout beside "no such file" on stderr as
    // a missing hook.
    expect(out.stdout.trim()).not.toBe("");
  });

  it("gives up after three tries, says so, and does not start again on the same tree", () => {
    check(1);
    expect([stop().code, stop().code, stop().code]).toEqual([2, 2, 2]);
    const last = stop();
    expect(last.code).toBe(0);
    expect(JSON.parse(last.stdout).systemMessage).toContain("still failing");
    expect(stop().code).toBe(0);
    expect(runs()).toBe(4);
  });

  it("checks a tree once, and again when a file changes or is added", () => {
    stop();
    stop();
    expect(runs()).toBe(1);
    writeFileSync(join(repo, "new.ts"), "export {};\n");
    stop();
    expect(runs()).toBe(2);
    // Read from a copy of the index: nothing is staged.
    expect(git("status", "--short").trim()).toBe("?? new.ts");
  });

  it("sees an edit that keeps a file's size, made in the second git wrote its index", () => {
    // Every stamp in one second, as a quick commit and edit leave them. Git
    // compares the contents then, but only while the index is that old too.
    const then = new Date("2026-01-01T00:00:00Z");
    const write = (text: string) => {
      writeFileSync(join(repo, "a.ts"), text);
      utimesSync(join(repo, "a.ts"), then, then);
    };
    git("config", "core.trustctime", "false");
    write("one");
    git("add", "-A");
    git("commit", "-q", "-m", "a", "--no-verify");
    utimesSync(join(repo, ".git/index"), then, then);
    stop();
    expect(runs()).toBe(1);
    write("two");
    stop();
    expect(runs()).toBe(2);
  });

  it("leaves a turn alone while a suite or a subagent is still running", () => {
    check(1);
    const waiting = (task: object) =>
      stop({ background_tasks: [{ status: "running", ...task }] }).code;
    expect(waiting({ type: "shell", command: "npm run verify" })).toBe(0);
    expect(waiting({ type: "subagent", description: "Review" })).toBe(0);
    expect(runs()).toBe(0);
    // A dev server left running is not work to wait for.
    expect(waiting({ type: "shell", command: "npm run dev" })).toBe(2);
  });

  it("runs only in a cloud session", () => {
    check(1);
    expect(stop({}, { CLAUDE_CODE_REMOTE: "" }).code).toBe(0);
    expect(runs()).toBe(0);
  });
});

describe("the guard on overwriting the whole tree", () => {
  const decision = (command: string) => {
    const out = execFileSync(
      "bash",
      [join(HOOKS, "guard-worktree-overwrite.sh")],
      {
        encoding: "utf8",
        input: JSON.stringify({ tool_input: { command } }),
      }
    );
    return out.trim()
      ? JSON.parse(out).hookSpecificOutput.permissionDecision
      : "none";
  };

  it.each([
    "git checkout origin/main -- .",
    "git restore .",
    "git -C /repo reset --hard HEAD~1",
    "git clean -fd",
    "npm test && git checkout -- .",
  ])(
    "refuses %s, since a session left running has nobody to ask",
    (command) => {
      expect(decision(command)).toBe("deny");
    }
  );

  it.each([
    "git checkout -b new origin/main",
    "git checkout src/lib/foo.ts",
    "git reset HEAD~1",
    'git commit -m "Say why git reset --hard is refused"',
    "grep -rn 'git clean -fd' docs",
    "git status",
  ])("lets %s go ahead", (command) => {
    expect(decision(command)).toBe("none");
  });
});

describe("the repo's own settings", () => {
  const settings = JSON.parse(
    readFileSync(resolve(process.cwd(), ".claude/settings.json"), "utf8")
  );

  it("run the Stop hook", () => {
    const commands = settings.hooks.Stop.flatMap(
      (group: { hooks: { args?: string[] }[] }) => group.hooks
    ).flatMap((hook: { args?: string[] }) => hook.args ?? []);
    expect(commands).toContain(
      "${CLAUDE_PROJECT_DIR}/.claude/hooks/on-stop.sh"
    );
  });

  it("refuse what cannot be undone, and leave the merge the owner asks for", () => {
    const deny: string[] = settings.permissions.deny;
    for (const rule of [
      "Read(.env)",
      "Bash(git reset --hard*)",
      "Bash(git clean *)",
      "Bash(firebase deploy*)",
      "Bash(node functions/scripts/* --apply*)",
    ])
      expect(deny).toContain(rule);
    // `--force-with-lease` is how a merged branch is restarted.
    expect(deny.filter((rule) => rule.includes("with-lease"))).toEqual([]);
    expect(deny.filter((rule) => rule.includes("merge"))).toEqual([]);
  });
});
