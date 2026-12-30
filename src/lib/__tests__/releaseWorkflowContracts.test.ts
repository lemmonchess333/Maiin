/** Release wiring that compiles green while changing what people receive:
 * the screenshot comparison baseline, and the word that a release failed. */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function steps(workflow: string): string[] {
  return readFileSync(resolve(repoRoot, ".github/workflows", workflow), "utf8")
    .replace(/\r\n/g, "\n")
    .split(/^ {6}- /m)
    .slice(1);
}

function onlyStep(workflow: string, content: string): string {
  const found = steps(workflow).filter((step) => step.includes(content));
  expect(
    found,
    `${workflow}: expected one step containing ${content}`
  ).toHaveLength(1);
  return found[0];
}

/** These workflow conditions use the same boolean/string operators as JS.
 * Execute the actual scalar against Actions-style outcomes; a status check
 * function suppresses Actions' implicit success() prerequisite. */
function runs(step: string, outcome: string, status: string): boolean {
  const scalar = /^ {8}if: (.+)$/m.exec(step)?.[1] ?? "success()";
  const expression = scalar.replace(/^\$\{\{\s*|\s*\}\}$/g, "");
  const statusCheck = /\b(?:always|success|failure|cancelled)\s*\(/.test(
    expression
  );
  return (
    (statusCheck || status === "success") &&
    Boolean(
      runInNewContext(expression, {
        always: () => true,
        success: () => status === "success",
        failure: () => status === "failure",
        cancelled: () => status === "cancelled",
        steps: { capture: { outcome } },
      })
    )
  );
}

describe("screenshot baselines only come from complete successful runs", () => {
  const workflow = "app-screenshots.yml";

  it("identifies the capture whose outcome gates publication", () => {
    const capture = onlyStep(workflow, "id: capture");
    expect(capture).toContain("npm run test:e2e -- capture.spec.ts");
  });

  it.each([
    ["success", "success", true],
    ["failure", "failure", false],
    ["cancelled", "cancelled", false],
    ["skipped", "success", false],
    // A successful capture still cannot publish after a failed diff or
    // after a newer run has cancelled this one.
    ["success", "failure", false],
    ["success", "cancelled", false],
  ] as const)("capture=%s, job=%s publishes=%s", (outcome, status, publish) => {
    const commit = onlyStep(workflow, "git push -f origin app-screenshots");
    expect(runs(commit, outcome, status)).toBe(publish);
  });

  it.each([
    ["failure", "failure"],
    ["cancelled", "cancelled"],
    ["skipped", "failure"],
    ["success", "failure"],
  ])(
    "keeps capture=%s, job=%s available as a review artifact",
    (outcome, status) => {
      const artifact = onlyStep(workflow, "uses: actions/upload-artifact@");
      expect(runs(artifact, outcome, status)).toBe(true);
      expect(artifact).toMatch(/^ {12}screenshots\/$/m);
      expect(artifact).toMatch(/^ {12}screenshot-diff\/$/m);
      expect(artifact).toMatch(/^ {10}if-no-files-found: ignore$/m);
    }
  );
});

describe("a failed production release is reported, whichever part failed", () => {
  const workflow = readFileSync(
    resolve(repoRoot, ".github/workflows/deploy-production.yml"),
    "utf8"
  ).replace(/\r\n/g, "\n");
  /** Each job's own text, by name. */
  const jobs = new Map(
    workflow
      .slice(workflow.indexOf("\njobs:\n") + "\njobs:\n".length)
      .split(/^ {2}(?=[\w-]+:$)/m)
      .slice(1)
      .map((text) => [text.slice(0, text.indexOf(":")), text] as const)
  );
  const alert = jobs.get("alert") ?? "";
  const parts = [...jobs.keys()].filter((name) => name !== "alert");

  /** The step's script and the names its RESULTS gives the parts. */
  const script = (/^ {8}run: \|\n([\s\S]*)$/m.exec(alert)?.[1] ?? "").replace(
    /^ {10}/gm,
    ""
  );
  const names = new Map(
    [
      ...alert.matchAll(/^ {12}(.+)=\$\{\{ needs\.([\w-]+)\.result \}\}$/gm),
    ].map((match) => [match[2], match[1]] as const)
  );

  const folders: string[] = [];
  afterEach(() => {
    for (const folder of folders.splice(0))
      rmSync(folder, { recursive: true, force: true });
  });

  /** Runs the real script with a `gh` that writes down what it was asked. */
  function report(results: Record<string, string>, openIssue = "") {
    const folder = mkdtempSync(join(tmpdir(), "release-alert-"));
    folders.push(folder);
    const log = join(folder, "calls");
    writeFileSync(log, "");
    writeFileSync(
      join(folder, "gh"),
      `#!/usr/bin/env bash\nif [ "$2" = list ]; then echo "$OPEN_ISSUE"; else printf '%s\\n' "$*" >> "$CALLS"; fi\n`
    );
    chmodSync(join(folder, "gh"), 0o755);
    const run = spawnSync("bash", ["-c", script], {
      encoding: "utf8",
      env: {
        PATH: `${folder}${delimiter}${process.env.PATH ?? ""}`,
        CALLS: log,
        OPEN_ISSUE: openIssue,
        GITHUB_SHA: "abc123",
        GITHUB_SERVER_URL: "https://github.example",
        GITHUB_REPOSITORY: "owner/app",
        GITHUB_RUN_ID: "77",
        RESULTS:
          [...names]
            .map(([part, name]) => `${name}=${results[part] ?? "success"}`)
            .join("\n") + "\n",
      },
    });
    expect(run.status, run.stderr).toBe(0);
    return readFileSync(log, "utf8");
  }

  it("runs last, whatever happened, and only for main", () => {
    expect(parts).toContain("functions");
    const needs = /^ {4}needs: \[(.+)\]$/m.exec(alert)?.[1].split(", ");
    expect(needs?.sort()).toEqual([...parts].sort());
    expect(alert).toMatch(
      /^ {4}if: always\(\) && github\.ref == 'refs\/heads\/main'$/m
    );
    // Every part has a name of its own in the words the alert prints.
    expect([...names.keys()].sort()).toEqual([...parts].sort());
    expect(new Set(names.values()).size).toBe(parts.length);
  });

  it.each(
    parts.flatMap((part) => [
      [part, "failure"],
      [part, "cancelled"],
    ])
  )("names %s when it ends in %s", (part, result) => {
    const calls = report({ [part]: result });
    expect(calls).toMatch(/^issue create /);
    expect(calls).toContain(`- ${names.get(part)} (${result})`);
    expect(calls).toContain("https://github.example/owner/app/actions/runs/77");
    for (const other of parts.filter((name) => name !== part))
      expect(calls).not.toContain(`- ${names.get(other)}`);
  });

  it("adds to the open report instead of opening another", () => {
    const calls = report({ firestore: "failure", storage: "skipped" }, "12");
    expect(calls).toMatch(/^issue comment 12 /);
    expect(calls).not.toContain("issue create");
  });

  it("says nothing when a website-only release skips the server", () => {
    const skipped = {
      firestore: "skipped",
      storage: "skipped",
      functions: "skipped",
    };
    expect(report(skipped)).toBe("");
    // And that release, once finished, closes the report left open.
    expect(report(skipped, "12")).toMatch(/^issue close 12 /);
  });
});
