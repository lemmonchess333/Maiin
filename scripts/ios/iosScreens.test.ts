/**
 * The iPhone Simulator screens (`.github/workflows/ios-screens.yml`): the
 * parts a pull request can break without that workflow running, since it
 * runs only when dispatched.
 *
 * - The web bundle's policy change (`emulator-web-bundle.ts`) against the
 *   real index.html, and the emulator addresses against the app's own.
 * - The Maestro flows (`e2e/ios/`) find the app's screens by their words.
 *   A word renamed in the app would leave a flow waiting on nothing, found
 *   only at the next dispatch, so every word a flow taps or waits on is
 *   listed here with the source that draws it.
 * - The signed-in flow runs against the capture rig's seed chain, the same
 *   seeds in the same order (captureSeedChain.test.ts holds the rig's two
 *   copies together; this holds the third).
 * - Maestro is fetched at one version and checked against its digest.
 */
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sheetLayout } from "./contact-sheet";
import {
  CONSOLE_RELAY,
  CONSOLE_SCRIPT,
  CONSOLE_SOURCE,
  E2E_MARKER,
  EMULATOR_ORIGINS,
  patchBundle,
  pointAtEmulators,
} from "./emulator-web-bundle";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) =>
  readFileSync(resolve(root, rel), "utf8").replace(/\r\n/g, "\n");
const workflow = read(".github/workflows/ios-screens.yml");

/** The CSP meta tag's content, one directive per entry. */
function csp(html: string): Map<string, string[]> {
  const content = html.match(
    /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/
  )?.[1];
  expect(content, "index.html's CSP meta tag").toBeTruthy();
  return new Map(
    content!
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...sources]) => [name, sources])
  );
}

describe("the web bundle pointed at the emulators", () => {
  const html = read("index.html");
  const patched = pointAtEmulators(html);

  it("lets the web view reach each emulator, and Storage's pictures", () => {
    const before = csp(html);
    const after = csp(patched);
    const origins = Object.values(EMULATOR_ORIGINS);
    for (const origin of origins) {
      expect(before.get("connect-src")).not.toContain(origin);
      expect(after.get("connect-src")).toContain(origin);
    }
    expect(after.get("img-src")).toContain(EMULATOR_ORIGINS.storage);
    expect(after.get("connect-src")).toEqual([
      "'self'",
      ...origins,
      CONSOLE_RELAY,
      ...before.get("connect-src")!.slice(1),
    ]);
  });

  it("changes nothing else in the policy", () => {
    const before = csp(html);
    const after = csp(patched);
    expect([...after.keys()]).toEqual([...before.keys()]);
    for (const [name, sources] of before) {
      if (name === "connect-src" || name === "img-src") continue;
      expect(after.get(name), name).toEqual(sources);
    }
  });

  it("hides the emulator's banner, which sits over the tab bar", () => {
    expect(patched).toMatch(
      /<style id="ios-screens-emulator">\.firebase-emulator-warning\{display:none !important\}<\/style>/
    );
  });

  it("sends the web view's console to the runner before the app starts", () => {
    const tag = `<script src="/${CONSOLE_SCRIPT}"></script>`;
    expect(patched).toContain(`${tag}\n</head>`);
    // Under the policy, which covers only what follows it.
    expect(patched.indexOf(tag)).toBeGreaterThan(
      patched.indexOf('http-equiv="Content-Security-Policy"')
    );
    expect(CONSOLE_SOURCE).toContain(JSON.stringify(CONSOLE_RELAY));
    for (const hook of ["unhandledrejection", "securitypolicyviolation"])
      expect(CONSOLE_SOURCE).toContain(hook);
    // It runs in the web view as written: plain script that parses.
    expect(() => new Function(CONSOLE_SOURCE)).not.toThrow();
    const relay = read("scripts/ios/console_relay.py");
    expect(relay).toContain(`PORT = int(sys.argv[2]) if len(sys.argv) > 2 else ${new URL(CONSOLE_RELAY).port}`);
    expect(workflow).toContain("scripts/ios/console_relay.py");
  });

  it("is the same when run twice", () => {
    expect(pointAtEmulators(patched)).toBe(patched);
  });

  it("refuses a bundle without the e2e build's marker", () => {
    const dist = mkdtempSync(join(tmpdir(), "ios-screens-"));
    writeFileSync(join(dist, "index.html"), html);
    expect(() => patchBundle(dist)).toThrow(E2E_MARKER);
    expect(read(join(dist, "index.html"))).toBe(html);
    writeFileSync(join(dist, E2E_MARKER), E2E_MARKER);
    patchBundle(dist);
    expect(read(join(dist, "index.html"))).toBe(patched);
    expect(read(join(dist, CONSOLE_SCRIPT))).toBe(CONSOLE_SOURCE);
  });

  it("names the addresses the emulator build connects to", () => {
    const firebase = [
      read("src/lib/firebase.ts"),
      read("src/lib/firebaseStorage.ts"),
      read("src/lib/firebaseFunctions.ts"),
    ].join("\n");
    const app = read("src/lib/firebaseApp.ts");
    expect(app).toContain(
      `connectAuthEmulator(auth, "${EMULATOR_ORIGINS.auth}")`
    );
    for (const service of ["firestore", "storage", "functions"] as const) {
      const { hostname, port } = new URL(EMULATOR_ORIGINS[service]);
      expect(firebase).toMatch(
        new RegExp(`connect\\w+Emulator\\(\\w+, "${hostname}", ${port}\\)`)
      );
    }
    const ports = JSON.parse(read("firebase.json")).emulators;
    expect(new URL(EMULATOR_ORIGINS.auth).port).toBe(String(ports.auth.port));
    expect(new URL(EMULATOR_ORIGINS.firestore).port).toBe(
      String(ports.firestore.port)
    );
    expect(new URL(EMULATOR_ORIGINS.storage).port).toBe(
      String(ports.storage.port)
    );
  });
});

/** Every word a flow matches: what it is, the file that draws it and the
 *  text there. Maestro's selectors are regular expressions matched
 *  against the whole of an element's text. */
const WORDS: Record<string, { file: string; drawn: string[] }> = {
  "Build my week": { file: "src/pages/Login.tsx", drawn: ["Build my week"] },
  "Get started": { file: "src/pages/Login.tsx", drawn: ["Get started"] },
  "Sign in": { file: "src/pages/Login.tsx", drawn: ["Sign in"] },
  "Welcome back": { file: "src/pages/Login.tsx", drawn: ["Welcome back"] },
  ".*Strength first.*": {
    file: "src/components/onboarding/setupChoices.ts",
    drawn: ['"Strength first"'],
  },
  ".*Build muscle.*": {
    file: "src/features/program/programLabels.ts",
    drawn: ['"Build muscle"'],
  },
  "Email( address)?": {
    file: "src/components/auth/AccountForm.tsx",
    drawn: ["Email address", 'placeholder="Email"'],
  },
  Password: {
    file: "src/components/auth/AccountForm.tsx",
    drawn: ['placeholder="Password"'],
  },
  Progress: {
    file: "src/components/Layout.tsx",
    drawn: ['label: "Progress"'],
  },
  "Progress|Try again": {
    file: "src/components/ProfileUnavailable.tsx",
    drawn: ["Try again"],
  },
  "Try again": {
    file: "src/components/ProfileUnavailable.tsx",
    drawn: ["Try again"],
  },
  Train: { file: "src/components/Layout.tsx", drawn: ['label: "Train"'] },
  Food: { file: "src/components/Layout.tsx", drawn: ['label: "Food"'] },
  "Social(, new activity)?": {
    file: "src/components/BottomNavigation.tsx",
    drawn: [
      'SOCIAL_NEW_ACTIVITY = "new activity"',
      "`${tab.label}, ${SOCIAL_NEW_ACTIVITY}`",
    ],
  },
  "Your plan": { file: "src/pages/Program.tsx", drawn: ["Your plan"] },
  Together: { file: "src/pages/Social.tsx", drawn: ['label: "Together"'] },
  "Got it": {
    file: "src/components/guide/GuideHint.tsx",
    drawn: ["Got it"],
  },
  "All sessions": { file: "src/pages/History.tsx", drawn: ["All sessions"] },
  "Lift(,? .*)?": {
    file: "src/pages/TrainingHistory.tsx",
    drawn: ['kind === "lift" ? "Lift" : "Run"', 'label: "Lifts"'],
  },
};

const flows = readdirSync(resolve(root, "e2e/ios"))
  .filter((f) => f.endsWith(".yaml"))
  .sort();
/** Flows the two run as steps (`runFlow: subflows/…`). */
const subflows = readdirSync(resolve(root, "e2e/ios/subflows"))
  .filter((f) => f.endsWith(".yaml"))
  .sort()
  .map((f) => `subflows/${f}`);

/** The strings a flow taps or waits on. */
function selectors(flow: string): string[] {
  const text = read(`e2e/ios/${flow}`);
  return [
    ...text.matchAll(
      /^\s*-?\s*(?:tapOn|visible|notVisible|text):\s*"([^"]+)"\s*$/gm
    ),
  ].map((m) => m[1]);
}

describe("the Maestro flows", () => {
  it("are the two the workflow runs", () => {
    expect(flows).toEqual(["signed-in.yaml", "signed-out.yaml"]);
    for (const flow of flows)
      expect(workflow).toContain(`scripts/ios/maestro-flow.sh e2e/ios/${flow}`);
  });

  it("runs only subflows that exist, and every one of them", () => {
    const used = new Set(
      flows.flatMap((flow) =>
        [...read(`e2e/ios/${flow}`).matchAll(/runFlow:\s*(subflows\/\S+\.yaml)/g)].map(
          (m) => m[1]
        )
      )
    );
    expect([...used].sort()).toEqual(subflows);
  });

  it("closes a guide hint before every signed-in frame", () => {
    /* On the Simulator the app does not know it is driven, so the
       first-use hints show and covered Train's hero and Food's log
       (run 46302372113). */
    const lines = read("e2e/ios/signed-in.yaml").split("\n");
    const shots = lines
      .map((line, i) => ({ line, i }))
      .filter(({ line }) => /takeScreenshot:/.test(line));
    expect(shots.length).toBeGreaterThanOrEqual(7);
    for (const { line, i } of shots) {
      const before = lines.slice(Math.max(0, i - 4), i).join("\n");
      expect(before, line.trim()).toContain(
        "runFlow: subflows/close-hint.yaml"
      );
    }
  });

  it.each([...flows, ...subflows])("%s matches only words the app draws", (flow) => {
    const found = selectors(flow);
    expect(found.length).toBeGreaterThan(flow.startsWith("subflows/") ? 0 : 2);
    for (const selector of found) {
      const word = WORDS[selector];
      expect(word, `${flow}: "${selector}" is not listed in WORDS`).toBeTruthy();
      const source = read(word.file);
      for (const drawn of word.drawn)
        expect(source, `${word.file} should draw ${drawn}`).toContain(drawn);
    }
  });

  it("tells a saved lift's row from the Lifts filter", () => {
    const row = new RegExp(`^(?:Lift(,? .*)?)$`);
    expect(row.test("Lift")).toBe(true);
    expect(row.test("Lift 27 November 2026 Upper A")).toBe(true);
    expect(row.test("Lift, 27 November 2026")).toBe(true);
    expect(row.test("Lifts")).toBe(false);
  });

  it("number their frames, once each, in the order the sheet shows", () => {
    const names = flows.flatMap((flow) =>
      [...read(`e2e/ios/${flow}`).matchAll(/takeScreenshot:\s*(\S+)/g)].map(
        (m) => m[1]
      )
    );
    expect(names.length).toBeGreaterThanOrEqual(10);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^\d\d-[a-z-]+$/);
    // The signed-out frames come first on the sheet.
    const out = names.filter((n) => n.startsWith("0"));
    expect(out).toEqual(["01-welcome", "02-sign-in", "03-setup-goal"]);
  });

  it("sign in as the account the seeds make", () => {
    const flow = read("e2e/ios/signed-in.yaml");
    const seed = read("scripts/seed-e2e-user.ts");
    const email = flow.match(/EMAIL: (\S+)/)?.[1];
    const password = flow.match(/PASSWORD: (\S+)/)?.[1];
    expect(seed).toContain(`email: "${email}"`);
    expect(seed).toContain(`password: "${password}"`);
  });
});

describe("the workflow", () => {
  /** The seeds run before a line's flow or specs, in order. */
  const chain = (text: string, marker: string) => {
    const lines = text
      .split("\n")
      .filter((l) => l.includes(marker) && l.includes("npm run seed:"));
    expect(lines).toHaveLength(1);
    return [...lines[0].matchAll(/npm run (seed:[\w:-]+)/g)].map((m) => m[1]);
  };

  it("seeds what the capture rig seeds", () => {
    const rig = chain(read(".github/workflows/emulator-tests.yml"), "capture.spec.ts");
    expect(rig).toContain("seed:e2e");
    expect(chain(workflow, "e2e/ios/signed-in.yaml")).toEqual(rig);
  });

  it("is run by hand, never by a push or a pull request", () => {
    const on = workflow.match(/^on:\n([\s\S]*?)\n(?=\S)/m)?.[1] ?? "";
    expect(on).toMatch(/^ {2}workflow_dispatch:/m);
    expect(on).not.toMatch(/^ {2}(push|pull_request\w*|schedule):/m);
  });

  it("fetches one version of Maestro and checks its digest", () => {
    expect(workflow).toMatch(/MAESTRO_VERSION: \d+\.\d+\.\d+\n/);
    expect(workflow).toMatch(/MAESTRO_SHA256: [0-9a-f]{64}\n/);
    expect(workflow).toContain(
      "releases/download/cli-${MAESTRO_VERSION}/maestro.zip"
    );
    expect(workflow).toContain('| shasum -a 256 -c -');
    expect(workflow).not.toMatch(/get\.maestro\.mobile\.dev/);
  });

  it("holds no secret and signs nothing", () => {
    expect(workflow).not.toContain("secrets.");
    expect(workflow).toContain("CODE_SIGNING_ALLOWED=NO");
  });

  it("keeps its token off the disk until it pushes a screens branch", () => {
    /* The token can write the repository. npm's install scripts, Maestro
       and the app's own build all run first, so no checkout may leave it
       in .git/config, and only the steps that push read it. */
    expect(workflow).toContain("permissions:\n  contents: write");
    const checkouts = workflow.match(/uses: actions\/checkout@/g) ?? [];
    const kept = workflow.match(
      /uses: actions\/checkout@\S+ # v\S+\n\s+with:\n\s+persist-credentials: false/g
    );
    expect(checkouts).toHaveLength(2);
    expect(kept).toHaveLength(checkouts.length);
    const uses = workflow.match(/\$\{\{ github\.token \}\}/g) ?? [];
    expect(uses).toHaveLength(2);
    for (const branch of ["ios-screens", "watch-screens"]) {
      const start = workflow.indexOf(`- name: Publish to the ${branch} branch`);
      expect(start, branch).toBeGreaterThan(-1);
      const step = workflow.slice(
        start,
        workflow.indexOf("- name: Summary", start)
      );
      expect(step).toContain("GH_TOKEN: ${{ github.token }}");
      expect(step).toContain(`HEAD:refs/heads/${branch}`);
      expect(step).toContain("git init");
    }
  });

  it("builds the native app only when something it reads changed", () => {
    expect(workflow).toContain(
      "hashFiles('ios/**', 'package-lock.json', 'capacitor.config.ts', 'patches/**')"
    );
    const restore = workflow.indexOf("- name: Restore the native build");
    for (const writer of [
      "npx cap sync ios",
      "GoogleService-Info.plist <<",
    ])
      expect(workflow.indexOf(writer)).toBeGreaterThan(restore);
  });
});

describe("the Watch screens", () => {
  /* The Watch simulator has no iPhone app beside it, so the `watch` job
     reaches each screen by launching the Watch app with a sample session
     that only a simulator build carries. A name changed on one side would
     leave the job taking nine pictures of the idle screen. */
  const script = read("scripts/ios/watch_screens.py");
  const router = read("ios/App/TroposWatch/WatchSessionRouter.swift");
  const samples = [
    ...script
      .slice(script.indexOf("SAMPLES = ["), script.indexOf("]", script.indexOf("SAMPLES = [")))
      .matchAll(/"([a-z-]+)"/g),
  ].map((m) => m[1]);
  /** A Swift file with everything compiled for the simulator alone cut out. */
  const onAWatch = (swift: string) =>
    swift.replace(/^ *#if targetEnvironment\(simulator\)\n[\s\S]*?^ *#endif\n/gm, "");

  it("launches the samples the simulator build plays, and all of them", () => {
    const played = [
      ...router
        .slice(router.indexOf("enum WatchSample"))
        .matchAll(/^ {8}case "([a-z-]+)":$/gm),
    ].map((m) => m[1]);
    expect(samples[0]).toBe("idle");
    expect(samples.slice(1)).toEqual(played);
    expect(played.length).toBeGreaterThanOrEqual(8);
  });

  it("passes the argument the Watch app reads, to the app the project builds", () => {
    const argument = router.match(/static let launchArgument = "(\w+)"/)?.[1];
    expect(script).toContain(`LAUNCH_ARGUMENT = "-${argument}"`);
    const bundle = script.match(/BUNDLE_ID = "([\w.]+)"/)?.[1];
    expect(read("ios/App/App.xcodeproj/project.pbxproj")).toContain(
      `PRODUCT_BUNDLE_IDENTIFIER = ${bundle};`
    );
  });

  it("leaves no sample in a build for a watch", () => {
    for (const file of readdirSync(resolve(root, "ios/App/TroposWatch")).filter(
      (f) => f.endsWith(".swift")
    )) {
      const swift = read(`ios/App/TroposWatch/${file}`);
      // HealthKit's own heart rate samples are not these.
      expect(onAWatch(swift), file).not.toMatch(
        /WatchSample|SampleHeartRate|playSample|sampleHeartbeat/
      );
    }
    // The cut is real: the router does hold samples, for the simulator.
    expect(router).toMatch(/enum WatchSample/);
    expect(onAWatch(router)).not.toBe(router);
  });

  it("sends a sample the shapes the phone sends", () => {
    /* The Watch reads a figure only as a Double and a count only as an
       Int, and drops a snapshot missing a field it needs, so a sample is
       held to the phone's own field names. */
    const lift = read("src/lib/watchLiftBridge.ts");
    const run = read("src/lib/watchRunBridge.ts");
    for (const field of [
      "workoutName",
      "exerciseName",
      "setNumber",
      "totalSets",
      "weightDisplay",
      "weightStep",
      "restEndsAtMs",
      "setsDone",
    ]) {
      expect(router, field).toContain(`"${field}"`);
      expect(lift, field).toContain(field);
    }
    for (const field of [
      "elapsedSeconds",
      "distanceMeters",
      "paceSecondsPerKm",
      "distanceLabel",
      "paceLabel",
    ]) {
      expect(router, field).toContain(`"${field}"`);
      expect(run, field).toContain(field);
    }
  });

  it("is its own job, built with the release gate on and published to its own branch", () => {
    const job = workflow.slice(workflow.indexOf("\n  watch:\n"));
    expect(job).toContain("if: ${{ inputs.flows == 'watch' }}");
    expect(workflow).toMatch(
      / {2}screens:\n {4}if: \$\{\{ inputs\.flows != 'watch' \}\}/
    );
    expect(job).toContain("-scheme TroposWatch");
    // The package file reaches two plugins through links only `cap` makes,
    // and `cap` stops before making them without a web page to copy.
    expect(job.indexOf("dist/index.html")).toBeGreaterThan(-1);
    expect(job.indexOf("dist/index.html")).toBeLessThan(
      job.indexOf("npx cap update ios")
    );
    expect(job.indexOf("npx cap update ios")).toBeGreaterThan(-1);
    expect(job.indexOf("npx cap update ios")).toBeLessThan(
      job.indexOf("-scheme TroposWatch")
    );
    // The scheme builds the iPhone app too, which copies in a Firebase
    // plist the repository does not hold.
    expect(job.indexOf("ios/App/App/GoogleService-Info.plist")).toBeGreaterThan(
      -1
    );
    expect(job.indexOf("ios/App/App/GoogleService-Info.plist")).toBeLessThan(
      job.indexOf("-scheme TroposWatch")
    );
    expect(job).toContain("WATCH_RUN_RELEASE_ENABLED=YES");
    expect(job).toContain("CODE_SIGNING_ALLOWED=NO");
    expect(job).toContain(
      'python3 scripts/ios/watch_screens.py --app "$WATCH_APP" --out "$OUT/frames"'
    );
    expect(job).toContain("HEAD:refs/heads/watch-screens");
    expect(job).not.toContain("refs/heads/ios-screens");
  });
});

describe("the contact sheet", () => {
  it("lays frames out in rows of four, each under its label", () => {
    const layout = sheetLayout(5, {
      columns: 4,
      cellWidth: 300,
      cellHeight: 650,
      label: 34,
      gap: 16,
    });
    expect(layout.width).toBe(16 + 4 * 316);
    expect(layout.height).toBe(16 + 2 * (34 + 650 + 16));
    expect(layout.cells[0]).toEqual({ left: 16, labelTop: 16, top: 50 });
    expect(layout.cells[3].left).toBe(16 + 3 * 316);
    expect(layout.cells[4]).toEqual({ left: 16, labelTop: 716, top: 750 });
  });

  it("is no wider than its frames when there are fewer than four", () => {
    const layout = sheetLayout(2, {
      columns: 4,
      cellWidth: 300,
      cellHeight: 650,
      label: 34,
      gap: 16,
    });
    expect(layout.width).toBe(16 + 2 * 316);
  });
});
