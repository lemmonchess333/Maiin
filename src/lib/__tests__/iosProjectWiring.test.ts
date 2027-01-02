/**
 * The iOS project as COMMITTED is what `deploy-ios.yml` builds, and nothing
 * in this repo can compile it — no macOS runner, no Xcode. So the only
 * check that can run here is a read of the files themselves, and that read
 * found five certain failures in a scaffold that had never executed
 * (2026-09-19): it archived a workspace that does not exist; it shipped no
 * `GoogleService-Info.plist`, which the Firebase plugins abort without at
 * launch; its build number was pinned at 1, so the second upload would be
 * refused; the privacy manifest sat beside the project with no reference,
 * so it never shipped; and the Home steps sheet reached HealthKit with no
 * usage string, which the OS terminates the app for.
 *
 * Each pin below is one of those, stated as the property that holds it
 * closed. They read `project.pbxproj` by its own structure (PBXBuildFile →
 * PBXFileReference → path) rather than grepping for a filename, because a
 * file can be NAMED in the project and still not be copied — that is
 * exactly how the privacy manifest was lost.
 *
 * What this cannot tell you: whether the archive succeeds. The first run
 * of the workflow is still a bring-up; these keep it from failing for a
 * reason a reader could have seen.
 *
 * A second read (2026-09-30), when the owner, who has no Mac, set out to
 * run it, found four more: a deprecated runner image; automatic signing,
 * which on a runner with no Apple account looks for a development profile
 * that will never exist; an export with no profile mapping; and none of the
 * entitlements the Sign in with Apple and HealthKit plugins need.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { appInfoPlistString, resolvedSetting } from "@/test/iosBuildSettings";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const read = (p: string) =>
  readFileSync(resolve(repoRoot, p), "utf8").replace(/\r\n/g, "\n");

const pbxproj = read("ios/App/App.xcodeproj/project.pbxproj");
const workflow = read(".github/workflows/deploy-ios.yml");
const infoPlist = read("ios/App/App/Info.plist");
const iosIgnore = read("ios/.gitignore");
const entitlements = read("ios/App/App/App.entitlements");
const pkg = JSON.parse(read("package.json")) as {
  dependencies: Record<string, string>;
};

const OBJECT_ID = /[0-9A-F]{24}/;

/** The body of one workflow step, from its `- name:` line to the next. */
function workflowStep(name: string): string {
  const start = workflow.indexOf(`- name: ${name}`);
  if (start < 0) throw new Error(`no step named "${name}" in deploy-ios.yml`);
  const next = workflow.indexOf("- name:", start + 1);
  return workflow.slice(start, next < 0 ? undefined : next);
}

/** Top-level keys of a plist dict, in the order they appear. */
function plistKeys(xml: string): string[] {
  return [...xml.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1]);
}

/** Paths the App target's Resources phase copies into the bundle. */
function bundledResourcePaths(): string[] {
  const target = pbxproj.match(
    /\/\* App \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?buildPhases = \(([\s\S]*?)\);/
  );
  if (!target) throw new Error("no App PBXNativeTarget in project.pbxproj");
  const resourcesId = target[1].match(
    new RegExp(`(${OBJECT_ID.source}) /\\* Resources \\*/`)
  )?.[1];
  if (!resourcesId) throw new Error("App target has no Resources phase");
  const phase = pbxproj.match(
    new RegExp(
      `${resourcesId} /\\* Resources \\*/ = \\{\\s*isa = PBXResourcesBuildPhase;[\\s\\S]*?files = \\(([\\s\\S]*?)\\);`
    )
  );
  if (!phase) throw new Error("no PBXResourcesBuildPhase in project.pbxproj");
  const buildFileIds = [
    ...phase[1].matchAll(new RegExp(`^\\s*(${OBJECT_ID.source}) /\\*`, "gm")),
  ].map((m) => m[1]);
  return buildFileIds.map((id) => {
    const buildFile = pbxproj.match(
      new RegExp(
        `^\\s*${id} /\\*[^\\n]*isa = PBXBuildFile; fileRef = (${OBJECT_ID.source})`,
        "m"
      )
    );
    if (!buildFile) throw new Error(`PBXBuildFile ${id} has no fileRef`);
    // A plain file is a one-line PBXFileReference with a path. A localised
    // storyboard is a multi-line PBXVariantGroup whose Base.lproj children
    // hold the paths; its own name is the bundle name.
    const fileRef = pbxproj.match(
      new RegExp(
        `^\\s*${buildFile[1]} /\\*[^\\n]*isa = PBXFileReference;[^\\n]*path = "?([^";]+)"?;`,
        "m"
      )
    );
    if (fileRef) return fileRef[1];
    const variantGroup = pbxproj.match(
      new RegExp(
        `^\\s*${buildFile[1]} /\\*[^\\n]*= \\{\\n\\s*isa = PBXVariantGroup;[\\s\\S]*?name = "?([^";]+)"?;`,
        "m"
      )
    );
    if (!variantGroup)
      throw new Error(`file reference ${buildFile[1]} missing`);
    return variantGroup[1];
  });
}

describe("iOS project wiring — what the TestFlight workflow would build", () => {
  const resources = bundledResourcePaths();

  it("resolves the Resources phase (so an absence below is a real absence)", () => {
    // Anchor: a parse that returned nothing would make every not-present
    // assertion vacuous. The asset catalogue has been in the phase since the
    // template was generated.
    expect(resources).toContain("Assets.xcassets");
    expect(resources.length).toBeGreaterThanOrEqual(6);
  });

  it("bundles the privacy manifest", () => {
    // The file was in ios/App/App/ with no PBXFileReference and no Resources
    // entry, so every archive shipped without it. Being in the folder is not
    // being in the app.
    expect(
      existsSync(resolve(repoRoot, "ios/App/App/PrivacyInfo.xcprivacy"))
    ).toBe(true);
    expect(resources).toContain("PrivacyInfo.xcprivacy");
  });

  it("bundles GoogleService-Info.plist from the path the workflow writes it to", () => {
    // Three @capacitor-firebase plugins call FirebaseApp.configure() when the
    // bridge loads them, and configure() aborts without this file. The
    // reference makes a missing file a build error that names it.
    expect(resources).toContain("GoogleService-Info.plist");
    expect(workflow).toContain("PLIST=ios/App/App/GoogleService-Info.plist");
    // Not tracked: it arrives from the secret on CI and by hand locally.
    expect(iosIgnore).toMatch(/^App\/App\/GoogleService-Info\.plist$/m);
    // The workflow's file reference sits in the group whose path is App/.
    const groupChildren = pbxproj.match(
      /\/\* App \*\/ = \{[\s\S]*?children = \(([\s\S]*?)\);[\s\S]*?path = App;/
    );
    expect(groupChildren?.[1]).toContain("GoogleService-Info.plist");
  });

  it("archives the container that exists, with -project", () => {
    // There is no ios/App/App.xcworkspace. Capacitor 8 consumes its plugins
    // through the local Swift package CapApp-SPM, and `cap build ios`
    // archives an SPM project with -project. The scaffold named a workspace.
    expect(workflow).not.toMatch(/xcodebuild[^\n]*-workspace/);
    const container = workflow.match(/xcodebuild -project (\S+)/);
    expect(container).not.toBeNull();
    expect(existsSync(resolve(repoRoot, container![1]))).toBe(true);
  });

  it("gives every upload a higher build number than the last", () => {
    // project.pbxproj pins CURRENT_PROJECT_VERSION = 1. App Store Connect
    // refuses an upload whose build number is not higher than the previous
    // one, so with the pinned value the SECOND run fails at upload, after a
    // full archive. The run number only ever increases.
    expect(pbxproj).toMatch(/CURRENT_PROJECT_VERSION = 1;/);
    expect(workflow).toMatch(/CURRENT_PROJECT_VERSION="\$GITHUB_RUN_NUMBER"/);
    // And the version testers see is the one Settings → Support reports.
    expect(workflow).toMatch(
      /APP_VERSION=\$\(node -p "require\('\.\/package\.json'\)\.version"\)/
    );
    expect(workflow).toMatch(/MARKETING_VERSION="\$APP_VERSION"/);
  });

  it("uploads Crashlytics' symbol files from the archive, after TestFlight has the build", () => {
    // Without them every native crash report is unreadable. Uploaded after
    // the TestFlight upload, so a failure cannot hold the build back.
    const upload = workflow.indexOf("name: Upload to TestFlight");
    const symbols = workflow.indexOf("name: Upload Crashlytics symbol files");
    expect(upload).toBeGreaterThan(-1);
    expect(symbols).toBeGreaterThan(upload);
    expect(workflow).toContain(
      '-gsp ios/App/App/GoogleService-Info.plist -p ios \\\n            "$RUNNER_TEMP/App.xcarchive/dSYMs"'
    );
    expect(pbxproj).toContain('DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";');
  });

  it("places the Firebase plist before the archive it belongs to", () => {
    const place = workflow.indexOf("name: Place GoogleService-Info.plist");
    const archive = workflow.indexOf("name: Archive");
    expect(place).toBeGreaterThan(-1);
    expect(archive).toBeGreaterThan(place);
  });

  it("declares HealthKit usage strings for as long as the plugin is a dependency", () => {
    // useSteps().connect → requestAuthorization → HKHealthStore
    // .requestAuthorization, reached from Settings → Health and from the
    // Home steps priming sheet, which auto-opens. Without
    // NSHealthShareUsageDescription the OS terminates the app on that tap.
    // The strings come from build settings (see the pilot test below), so
    // both kinds of build are read as they resolve, not as typed.
    const usesHealthKit = "@capgo/capacitor-health" in pkg.dependencies;
    expect(usesHealthKit).toBe(true);
    for (const gate of ["NO", "YES"]) {
      for (const key of [
        "NSHealthShareUsageDescription",
        "NSHealthUpdateUsageDescription",
      ]) {
        expect(
          appInfoPlistString(key, gate).length,
          `${key} with the gate ${gate}`
        ).toBeGreaterThan(40);
      }
    }
  });

  it("asks Health for steps, readiness, running workouts and workout export in a standard build, and for Watch heart rate only in the pilot", () => {
    // A standard build reads steps, sleep and heart for readiness once a
    // Pro account adds them (whole-app grill Q39-Q43), running workouts
    // once the person says yes to adding them as runs (Run31), and writes
    // a completed run when export is on. The pilot's expanded text also
    // names the Watch's heart rate. WATCH_RUN_RELEASE_ENABLED still picks
    // the Watch app and the Watch heart-rate text.
    for (const configuration of ["Debug", "Release"]) {
      const standardShare = appInfoPlistString(
        "NSHealthShareUsageDescription",
        "NO",
        configuration
      );
      const standardUpdate = appInfoPlistString(
        "NSHealthUpdateUsageDescription",
        "NO",
        configuration
      );
      expect(standardShare).toBe(
        "Tropos reads your daily step count from Health to check the activity level your calorie target assumes, and, if you add them, your sleep, resting heart rate and heart rate variability to say how ready you are for today's session. If you say yes, it reads your running workouts to add them to Tropos as runs. It also reads workouts it saved, to avoid duplicates."
      );
      expect(standardUpdate).toBe(
        "Tropos saves completed runs as Apple Health workouts when you turn on export, and may correct or remove workouts it previously added."
      );
      expect(standardShare).not.toMatch(/Apple Watch runs/);
      expect(
        appInfoPlistString(
          "NSHealthShareUsageDescription",
          "YES",
          configuration
        )
      ).toMatch(/heart rate during Apple Watch runs if enabled/);
      expect(
        appInfoPlistString(
          "NSHealthUpdateUsageDescription",
          "YES",
          configuration
        )
      ).toMatch(/workouts when you turn on export/);
    }
    // The committed Release configuration is a standard build.
    expect(appInfoPlistString("NSHealthShareUsageDescription", "NO")).toBe(
      resolvedSetting("App", "Release", "TROPOS_HEALTH_SHARE_USAGE")
    );
    expect(infoPlist).toMatch(
      /<key>NSHealthShareUsageDescription<\/key>\s*<string>\$\(TROPOS_HEALTH_SHARE_USAGE\)<\/string>/
    );
  });

  it("embeds the Watch app in a pilot build and in no other", () => {
    // The App target always builds TroposWatch (so a pull request compiles
    // it) and copies it into App.app/Watch through one phase. Which builds
    // the copy runs in is decided by the gate: the file is excluded unless
    // WATCH_RUN_RELEASE_ENABLED is exactly YES, so a missing or misspelt
    // value fails closed, to a build with no Watch app.
    const embed = pbxproj.match(
      new RegExp(
        `(${OBJECT_ID.source}) /\\* Embed Watch Content \\*/ = \\{\\s*isa = PBXCopyFilesBuildPhase;[\\s\\S]*?dstPath = "([^"]+)";[\\s\\S]*?files = \\(([\\s\\S]*?)\\);`
      )
    );
    expect(embed).not.toBeNull();
    expect(embed![2]).toBe("$(CONTENTS_FOLDER_PATH)/Watch");
    expect(
      [...embed![3].matchAll(/\/\* (.+?) in Embed Watch Content \*\//g)].map(
        (m) => m[1]
      )
    ).toEqual(["TroposWatch.app"]);
    const appTarget = pbxproj.match(
      /\/\* App \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?productType/
    )![0];
    expect(appTarget).toContain(`${embed![1]} /* Embed Watch Content */`);
    // Two dependencies: the Watch app and the Live Activity widget.
    expect(appTarget).toMatch(
      /dependencies = \(\s*[0-9A-F]{24} \/\* PBXTargetDependency \*\/,\s*[0-9A-F]{24} \/\* PBXTargetDependency \*\/,\s*\);/
    );

    const glob = (pattern: string) =>
      new RegExp(
        "^" +
          pattern
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*/g, "[^/]*")
            .replace(/\?/g, "[^/]") +
          "$"
      );
    const listed = (configuration: string, name: string, gate?: string) =>
      resolvedSetting(
        "App",
        configuration,
        name,
        gate === undefined ? {} : { WATCH_RUN_RELEASE_ENABLED: gate }
      )
        .split(/\s+/)
        .filter(Boolean)
        .some((pattern) => glob(pattern).test("TroposWatch.app"));
    // Xcode skips a file in any phase when a pattern in
    // EXCLUDED_SOURCE_FILE_NAMES matches it and none in
    // INCLUDED_SOURCE_FILE_NAMES does.
    const embeds = (configuration: string, gate?: string) =>
      !(
        listed(configuration, "EXCLUDED_SOURCE_FILE_NAMES", gate) &&
        !listed(configuration, "INCLUDED_SOURCE_FILE_NAMES", gate)
      );
    for (const configuration of ["Debug", "Release"]) {
      expect(embeds(configuration, "YES"), `${configuration} pilot`).toBe(true);
      expect(embeds(configuration, "NO"), `${configuration} standard`).toBe(
        false
      );
      for (const odd of ["", "yes", "1", "TRUE"])
        expect(embeds(configuration, odd), `gate "${odd}"`).toBe(false);
    }
    // As committed: Release is a standard build, Debug keeps the Watch for
    // local work in Xcode.
    expect(embeds("Release")).toBe(false);
    expect(embeds("Debug")).toBe(true);
  });

  it("installs the Watch app only inside the iPhone app, never beside it in an archive", () => {
    // Without SKIP_INSTALL an archive installs TroposWatch.app next to
    // App.app in Products/Applications, and the export no longer sees one
    // iOS app. Xcode's own Watch app template sets it.
    const list = pbxproj.match(
      /\/\* Build configuration list for PBXNativeTarget "TroposWatch" \*\/ = \{[\s\S]*?buildConfigurations = \(([\s\S]*?)\);/
    );
    const ids = [
      ...list![1].matchAll(new RegExp(`(${OBJECT_ID.source}) /\\*`, "g")),
    ].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      const config = pbxproj.match(
        new RegExp(`^\\s*${id} /\\*[^\\n]*\\*/ = \\{([\\s\\S]*?)^\\s*\\};`, "m")
      );
      expect(config?.[1]).toContain("SKIP_INSTALL = YES;");
    }
    expect(workflowStep("Verify archived iPhone and Watch signing")).toContain(
      'if [ "$ARCHIVED_APPS" != "App.app" ]; then'
    );
  });

  it("builds an iPhone-only app", () => {
    // Tropos is designed for the phone. A universal build ("1,2") is
    // reviewed and listed as an iPad app too: iPad screenshots, iPad
    // layouts, iPad purchases. Built for the iPhone family alone, an iPad
    // runs it as an iPhone app (and App Review still tries it there, so
    // purchases on an iPad stay a native-iOS path, see purchaseProvider).
    // Read from the App target's own configuration list, so a config added
    // later is covered without editing this.
    const list = pbxproj.match(
      /\/\* Build configuration list for PBXNativeTarget "App" \*\/ = \{[\s\S]*?buildConfigurations = \(([\s\S]*?)\);/
    );
    expect(list).not.toBeNull();
    const configIds = [
      ...list![1].matchAll(new RegExp(`(${OBJECT_ID.source}) /\\*`, "g")),
    ].map((m) => m[1]);
    // Anchor: Debug and Release, so the loop below is not vacuous.
    expect(configIds).toHaveLength(2);
    for (const id of configIds) {
      const config = pbxproj.match(
        new RegExp(
          `^\\s*${id} /\\*[^\\n]*\\*/ = \\{\\n\\s*isa = XCBuildConfiguration;[\\s\\S]*?\\n\\s*name = ([^;]+);`,
          "m"
        )
      );
      expect(config, `XCBuildConfiguration ${id}`).not.toBeNull();
      expect(
        config![0].match(/TARGETED_DEVICE_FAMILY = "?([^";]+)"?;/)?.[1],
        `App target ${config![1]}`
      ).toBe("1");
    }
    // No configuration anywhere in the project brings the iPad back.
    expect(pbxproj).not.toMatch(/TARGETED_DEVICE_FAMILY = "?[^;]*2/);
    // And the iPad-only orientation list went with it.
    expect(plistKeys(infoPlist)).toContain("UISupportedInterfaceOrientations");
    expect(plistKeys(infoPlist)).not.toContain(
      "UISupportedInterfaceOrientations~ipad"
    );
  });

  it("turns with the phone only to portrait", () => {
    // Every screen is laid out for a phone held upright, and the large-text
    // capture spec checks them at portrait widths only. A landscape phone
    // is a 393-point-tall window none of them was drawn for.
    const list = infoPlist.match(
      /<key>UISupportedInterfaceOrientations<\/key>\s*<array>([\s\S]*?)<\/array>/
    );
    expect(list).not.toBeNull();
    expect(
      [...list![1].matchAll(/<string>([^<]+)<\/string>/g)].map((m) => m[1])
    ).toEqual(["UIInterfaceOrientationPortrait"]);
  });

  it("answers the export-compliance question in the bundle", () => {
    // Tropos uses only HTTPS (exempt). Without this key every CI upload sits
    // in "Missing Compliance" until someone answers the question in App
    // Store Connect by hand, and testers cannot install it. If the app ever
    // ships its own cryptography, this pin is the reminder to revisit it.
    expect(infoPlist).toMatch(
      /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/
    );
  });

  it("builds with Xcode 27.1, before anything else touches the project", () => {
    // Owner decision A (18 November 2026, the iPhone Duo notes, #3420): only
    // an iOS 27.1 SDK build uses the iPhone Duo's whole display, and the iOS
    // 27 SDK is required for every upload from April 2027. macos-26 tops
    // out at Xcode 26.6 (macos-14, the first image, is deprecated:
    // actions/runner-images#13518); the xcode-27 image carries several
    // Xcodes, so both workflows select 27.1 by name, and the pull
    // requests' compile builds what the release does.
    const compile = read(".github/workflows/ios-native-compile.yml");
    for (const [name, file] of [
      ["deploy-ios.yml", workflow],
      ["ios-native-compile.yml", compile],
    ] as const) {
      expect(file.match(/^\s*runs-on:\s*(\S+)/m)?.[1], name).toBe("xcode-27");
      const select = file.indexOf("- name: Select Xcode 27.1");
      expect(select, name).toBeGreaterThan(-1);
      expect(file.slice(select, select + 1200), name).toContain(
        "verify_ios_xcode.py --want 27.1"
      );
      // First after the checkout: no step runs Xcode or syncs the
      // project with whatever the image's default is.
      const steps = file.slice(file.indexOf("\n    steps:\n"));
      const before = [...steps.matchAll(/^ {6}- (?:name|uses|run):.*$/gm)]
        .map((m) => m[0].trim())
        .slice(0, 2);
      expect(before[0], name).toMatch(/^- uses: actions\/checkout@/);
      expect(before[1], name).toBe("- name: Select Xcode 27.1");
      expect(select, name).toBeLessThan(file.indexOf("xcodebuild -project"));
      expect(select, name).toBeLessThan(file.indexOf("npm run build:ios"));
    }
  });

  it("launches the pull requests' build on the iPhone Duo simulator, each display shot", () => {
    // Objective 4 of the Duo track: where the runner's Xcode has an iPhone
    // Duo simulator, a CI job builds and screenshots on it. Xcode 27.1 has
    // one, with both displays in one device; the iPhone the other launch
    // picks is never the Duo.
    const compile = read(".github/workflows/ios-native-compile.yml");
    const at = (name: string) => compile.indexOf(`- name: ${name}\n`);
    const phone = at("Launch the standard build on a simulator");
    const duo = at("Launch the standard build on the iPhone Duo simulator");
    expect(phone).toBeGreaterThan(-1);
    expect(duo).toBeGreaterThan(phone);
    expect(compile.slice(phone, duo)).toContain(
      'not d["name"].startswith("iPhone Duo")'
    );
    const step = compile.slice(duo, compile.indexOf("\n      - ", duo + 1));
    expect(step).toContain('t["name"] == "iPhone Duo"');
    expect(step).toContain('screenshot --display="$1"');
    // The display showing the home screen before the launch has to show
    // the app after it, so a black scene beside a lit system screen fails.
    expect(step).toMatch(
      /before the launch:[\s\S]*simctl launch[\s\S]*MISSING=/
    );
    expect(step).toContain("python3 scripts/verify_ios_launch.py");
    expect(step).toContain('kill -0 "$PID"');
    expect(compile).toMatch(
      /name: ios-simulator-duo\n\s*path: \$\{\{ runner\.temp \}\}\/duo-\*\.png/
    );
    // Before the pilot's build replaces the standard one it installs.
    expect(duo).toBeLessThan(
      at("Compile the connected training pilot for simulator")
    );
  });

  it("signs every app target with its imported profile, never from the xcodebuild command line", () => {
    // The committed project signs automatically. On a runner with no Apple
    // account that looks for a development profile that never exists, so
    // the workflow switches every app target, in every configuration, to
    // manual signing first; package targets stay untouched. Which targets
    // is read from the project (scripts/ios_signed_targets.py, tested in
    // scripts/test_verify_ios_signed_targets.py), so a widget extension
    // added later is signed without editing the workflow.
    // Two configurations each for the app, the Watch app and the widget.
    expect(pbxproj.match(/CODE_SIGN_STYLE = Automatic;/g)?.length).toBe(6);
    const list = workflowStep("List the targets to sign");
    expect(list).toContain("python3 scripts/ios_signed_targets.py list");
    expect(list).toContain(
      'echo "SIGNED_BUNDLE_IDS=$SIGNED_BUNDLE_IDS" >> "$GITHUB_ENV"'
    );
    expect(
      workflowStep("Sign every app target with its App Store profile")
    ).toContain("python3 scripts/ios_signed_targets.py sign");
    const at = (name: string) => workflow.indexOf(`- name: ${name}`);
    expect(at("List the targets to sign")).toBeGreaterThan(-1);
    expect(at("List the targets to sign")).toBeLessThan(
      at("Make the signing certificate and profiles from the API key")
    );
    expect(
      at("Sign every app target with its App Store profile")
    ).toBeGreaterThan(at("Import signing certificate + provisioning profiles"));
    expect(at("Archive")).toBeGreaterThan(
      at("Sign every app target with its App Store profile")
    );
    // No step names a fixed pair of targets or a count of configurations.
    expect(workflow).not.toMatch(/WATCH_PROFILE_UUID|count != 2/);
    // Passed to xcodebuild, a profile setting reaches every Swift package
    // target too, and xcodebuild refuses a profile on a package target.
    expect(workflowStep("Archive")).not.toMatch(
      /PROVISIONING_PROFILE|CODE_SIGN_STYLE|CODE_SIGN_IDENTITY/
    );
  });

  it("keeps the committed release gate off and ties both pilot gates to one manual choice", () => {
    expect(infoPlist).toMatch(
      /<key>TroposConnectedTrainingEnabled<\/key>\s*<string>\$\(WATCH_RUN_RELEASE_ENABLED\)<\/string>/
    );
    const appConfigList = pbxproj.match(
      /\/\* Build configuration list for PBXNativeTarget "App" \*\/ = \{[\s\S]*?buildConfigurations = \(([\s\S]*?)\);/
    );
    const releaseId = appConfigList?.[1].match(
      new RegExp(`(${OBJECT_ID.source}) /\\* Release \\*/`)
    )?.[1];
    expect(releaseId).toBeDefined();
    const appRelease = pbxproj.match(
      new RegExp(
        `^\\s*${releaseId} /\\* Release \\*/ = \\{([\\s\\S]*?)^\\s*\\};`,
        "m"
      )
    );
    expect(appRelease?.[1]).toContain(
      "PRODUCT_BUNDLE_IDENTIFIER = com.tropos.app;"
    );
    expect(appRelease?.[1]).toContain("WATCH_RUN_RELEASE_ENABLED = NO;");
    expect(workflow).toMatch(
      /connected_training_pilot:\s*description:[^\n]*\n\s*type: boolean\s*required: false\s*default: false/
    );
    const mode = workflowStep("Select connected training build mode");
    expect(mode).toMatch(
      /true\)\s*if \[ "\$EVENT_NAME" != workflow_dispatch \][\s\S]*?fi\s*echo "web=true"[\s\S]*?echo "native=YES"/
    );
    expect(mode).toMatch(
      /false\|""\)\s*echo "web=false"[\s\S]*?echo "native=NO"/
    );
    expect(
      workflowStep("Build web bundle and sync into the iOS project")
    ).toContain(
      "VITE_CONNECTED_TRAINING_ENABLED: ${{ steps.training-mode.outputs.web }}"
    );
    expect(workflowStep("Archive")).toContain(
      "WATCH_RUN_RELEASE_ENABLED: ${{ steps.training-mode.outputs.native }}"
    );
    expect(workflowStep("Archive")).toContain(
      'WATCH_RUN_RELEASE_ENABLED="$WATCH_RUN_RELEASE_ENABLED"'
    );
    for (const name of [
      "Verify archived iPhone and Watch signing",
      "Verify exported iPhone and Watch signing",
    ]) {
      expect(workflowStep(name)).toContain(
        '--expected-connected-training "${{ steps.training-mode.outputs.native }}"'
      );
    }
  });

  it("tells the manual export which profile signs each bundle in the archive", () => {
    // Without the mapping a manual export stops at "no profiles for
    // com.tropos.app", after the archive has already taken its 20 minutes.
    // The map is made from the archive itself, so it covers whatever the
    // build embeds and nothing it does not.
    const exportStep = workflowStep("Export .ipa");
    expect(exportStep).toContain(
      "python3 scripts/ios_signed_targets.py export-options"
    );
    expect(exportStep).toContain(
      '"$RUNNER_TEMP/App.xcarchive/Products/Applications/App.app"'
    );
    expect(exportStep).toContain('"$RUNNER_TEMP/profile-uuids.json"');
    const importStep = workflowStep(
      "Import signing certificate + provisioning profiles"
    );
    // Every signed target's profile is decoded, checked and installed.
    expect(importStep).toMatch(/for bundle in \$SIGNED_BUNDLE_IDS; do/);
    expect(importStep).toContain('"signed-targets.json"');
    expect(importStep).toContain('"profile-uuids.json"');
  });

  it("lets the Live Activity widget link LiveActivitiesKit through Swift Package Manager", () => {
    // The project has no CocoaPods: plugins arrive through CapApp-SPM. The
    // plugin ships LiveActivitiesKit as a pod only, so the patch makes it a
    // library product the widget extension can add, and the runbook says
    // to add it that way rather than through a Podfile.
    const manifest = read(
      "node_modules/capacitor-live-activities/Package.swift"
    );
    expect(manifest).toMatch(
      /\.library\(\s*name: "LiveActivitiesKit",\s*targets: \["LiveActivitiesKit"\]\)/
    );
    expect(existsSync(resolve(repoRoot, "ios/App/Podfile"))).toBe(false);
    const runbook = read("docs/run-live-activity.md");
    expect(runbook).toMatch(/\*\*LiveActivitiesKit\*\* product/);
    expect(runbook).not.toMatch(/^\s*(target '|pod ')/m);
    expect(runbook).not.toMatch(/`pod install`(?! step)/);
  });

  it("declares the entitlement each native plugin needs, and only while it is used", () => {
    const keys = plistKeys(entitlements);
    // Anchor: a parse that found nothing would make the checks below vacuous.
    expect(keys).toContain(
      "com.apple.developer.devicecheck.appattest-environment"
    );
    // FirebaseAuthentication.signInWithApple() fails on the phone without it.
    const nativeAppleSignIn =
      "@capacitor-firebase/authentication" in pkg.dependencies &&
      read("src/lib/nativeAuth.ts").includes("signInWithApple(");
    expect(keys.includes("com.apple.developer.applesignin")).toBe(
      nativeAppleSignIn
    );
    // HKHealthStore refuses an app that does not carry the entitlement.
    expect(keys.includes("com.apple.developer.healthkit")).toBe(
      "@capgo/capacitor-health" in pkg.dependencies
    );
    // The native App Check provider attests with App Attest.
    expect(
      keys.includes("com.apple.developer.devicecheck.appattest-environment")
    ).toBe("@capacitor-firebase/app-check" in pkg.dependencies);
    // The Live Activity plugin and its widget share an App Group.
    expect(keys.includes("com.apple.security.application-groups")).toBe(
      "capacitor-live-activities" in pkg.dependencies
    );
  });

  it("embeds the Live Activity widget in every build, inside the app", () => {
    // The run and a lift's rest show on the Lock Screen and in the Dynamic
    // Island only once this extension ships (docs/run-live-activity.md);
    // without it the plugin's startActivity rejects and nothing shows.
    const embed = pbxproj.match(
      new RegExp(
        `(${OBJECT_ID.source}) /\\* Embed Foundation Extensions \\*/ = \\{\\s*isa = PBXCopyFilesBuildPhase;[\\s\\S]*?dstSubfolderSpec = (\\d+);[\\s\\S]*?files = \\(([\\s\\S]*?)\\);`
      )
    );
    expect(embed).not.toBeNull();
    // 13 is the app's PlugIns folder.
    expect(embed![2]).toBe("13");
    expect(
      [
        ...embed![3].matchAll(
          /\/\* (.+?) in Embed Foundation Extensions \*\//g
        ),
      ].map((m) => m[1])
    ).toEqual(["LiveActivitiesExtension.appex"]);
    const appTarget = pbxproj.match(
      /\/\* App \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?productType/
    )![0];
    expect(appTarget).toContain(
      `${embed![1]} /* Embed Foundation Extensions */`
    );
    // Not behind the Watch's gate: every build carries it.
    expect(pbxproj).not.toMatch(
      /(EXCLUDED|INCLUDED)_SOURCE_FILE_NAMES = [^;]*appex/
    );

    const target = pbxproj.match(
      /\/\* LiveActivitiesExtension \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?productType = "([^"]+)";/
    );
    expect(target?.[1]).toBe("com.apple.product-type.app-extension");
    expect(target![0]).toMatch(/LiveActivitiesKit \*\//);
    const list = pbxproj.match(
      /\/\* Build configuration list for PBXNativeTarget "LiveActivitiesExtension" \*\/ = \{[\s\S]*?buildConfigurations = \(([\s\S]*?)\);/
    );
    const ids = [
      ...list![1].matchAll(new RegExp(`(${OBJECT_ID.source}) /\\*`, "g")),
    ].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      const config = pbxproj.match(
        new RegExp(`^\\s*${id} /\\*[^\\n]*\\*/ = \\{([\\s\\S]*?)^\\s*\\};`, "m")
      )![1];
      // Inside the app only: an archive refuses an extension beside it.
      expect(config).toContain("SKIP_INSTALL = YES;");
      expect(config).toContain("TARGETED_DEVICE_FAMILY = 1;");
      // The plugin's widget needs iOS 16.2; the app still opens on 15.4,
      // where the extension is never loaded.
      expect(config).toContain("IPHONEOS_DEPLOYMENT_TARGET = 16.2;");
      expect(config).toContain(
        "PRODUCT_BUNDLE_IDENTIFIER = com.tropos.app.LiveActivities;"
      );
      expect(config).toContain(
        "CODE_SIGN_ENTITLEMENTS = LiveActivities/LiveActivities.entitlements;"
      );
    }
    // LiveActivitiesKit comes from the plugin's own package, the patched one.
    expect(pbxproj).toMatch(
      /relativePath = "\.\.\/\.\.\/node_modules\/capacitor-live-activities";/
    );
    expect(pbxproj).toMatch(/productName = LiveActivitiesKit;/);

    // The app says it shows Live Activities; the extension is a widget.
    expect(infoPlist).toMatch(
      /<key>NSSupportsLiveActivities<\/key>\s*<true\/>/
    );
    const widgetPlist = read("ios/App/LiveActivities/Info.plist");
    expect(widgetPlist).toMatch(
      /<key>NSExtensionPointIdentifier<\/key>\s*<string>com\.apple\.widgetkit-extension<\/string>/
    );
    expect(read("ios/App/LiveActivities/LiveActivitiesBundle.swift")).toMatch(
      /DynamicActivityWidget\(\)/
    );

    // Both targets carry the one App Group the two App IDs hold on Apple's
    // site, group.com.tropos.app, so the profiles the run makes from the API
    // key match. The plugin's own group (group.<bundle id>.liveactivities)
    // only serves its "appGroup" images, which no Tropos layout uses: the
    // cards draw SF Symbols and the extension's own asset catalog.
    const group = "<string>group.com.tropos.app</string>";
    expect(entitlements).toContain(group);
    expect(
      read("ios/App/LiveActivities/LiveActivities.entitlements")
    ).toContain(group);
    for (const layout of [
      "src/lib/runLiveActivity.ts",
      "src/lib/liftLiveActivity.ts",
    ]) {
      expect(read(layout)).not.toMatch(/\bappGroup\b/);
    }
    // The Home Screen widgets keep their snapshot and queued drinks in the
    // same group (Wid1), named once on each side.
    expect(read("ios/App/LiveActivities/HomeWidgetStore.swift")).toContain(
      'static let appGroup = "group.com.tropos.app"'
    );
    expect(read("src/lib/homeWidgetContract.ts")).toContain(
      'HOME_WIDGET_APP_GROUP = "group.com.tropos.app"'
    );
  });

  it("builds the Home Screen widgets into the Live Activity extension, with its privacy manifest", () => {
    // Wid1 call 3: the widgets live in the extension the Live Activities
    // already ship in, so no new App ID, capability or profile is needed.
    const target = pbxproj.match(
      /\/\* LiveActivitiesExtension \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?buildPhases = \(([\s\S]*?)\);/
    );
    expect(target).not.toBeNull();
    const phaseFiles = (name: string) => {
      const id = target![1].match(
        new RegExp(`(${OBJECT_ID.source}) /\\* ${name} \\*/`)
      )![1];
      const phase = pbxproj.match(
        new RegExp(
          `${id} /\\* ${name} \\*/ = \\{[\\s\\S]*?files = \\(([\\s\\S]*?)\\);`
        )
      )![1];
      return [...phase.matchAll(/\/\* (.+?) in \w+ \*\//g)].map((m) => m[1]);
    };
    const swift = readdirSync(resolve(repoRoot, "ios/App/LiveActivities"))
      .filter((name) => name.endsWith(".swift"))
      .sort();
    expect(swift).toEqual(
      expect.arrayContaining([
        "FoodWidget.swift",
        "LogDrinkIntent.swift",
        "StreakWidget.swift",
        "TodayWidget.swift",
      ])
    );
    expect(phaseFiles("Sources").sort()).toEqual(swift);
    expect(phaseFiles("Resources").sort()).toEqual([
      "Assets.xcassets",
      "PrivacyInfo.xcprivacy",
    ]);
    const bundle = read("ios/App/LiveActivities/LiveActivitiesBundle.swift");
    for (const widget of ["TodayWidget()", "StreakWidget()", "FoodWidget()"])
      expect(bundle).toContain(widget);
  });

  it("compiles every Swift file in TroposWatch into the watchOS target and wires lift companion methods", () => {
    const target = pbxproj.match(
      /\/\* TroposWatch \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?buildPhases = \(([\s\S]*?)\);/
    );
    expect(target).not.toBeNull();
    const sourcesId = target![1].match(
      new RegExp(`(${OBJECT_ID.source}) /\\* Sources \\*/`)
    )![1];
    const phase = pbxproj.match(
      new RegExp(
        `${sourcesId} /\\* Sources \\*/ = \\{[\\s\\S]*?files = \\(([\\s\\S]*?)\\);`
      )
    )![1];
    const compiled = [...phase.matchAll(/\/\* (.+?) in Sources \*\//g)]
      .map((m) => m[1])
      .sort();
    const swift = readdirSync(resolve(repoRoot, "ios/App/TroposWatch"))
      .filter((name) => name.endsWith(".swift"))
      .sort();
    expect(swift).toEqual(
      expect.arrayContaining([
        "TroposWatchApp.swift",
        "WatchLiftModel.swift",
        "WatchLiftView.swift",
        "WatchRunModel.swift",
        "WatchRunView.swift",
        "WatchSessionRouter.swift",
      ])
    );
    expect(compiled).toEqual(swift);
    const plugin = read("ios/App/App/WatchRunPlugin.swift");
    for (const method of [
      "publishLiftSnapshot",
      "acknowledgeLiftCommand",
      "clearLiftSession",
      "getPendingLiftCommands",
    ]) {
      expect(plugin).toContain(`CAPPluginMethod(name: "${method}"`);
      expect(plugin).toContain(`@objc func ${method}(`);
    }
  });

  it("names in the guide every secret the run checks for, and checks every secret it reads", () => {
    const preflight = workflowStep("Check the signing secrets are set");
    const checked = [
      ...preflight.matchAll(/^\s+([A-Z0-9_]+): \$\{\{ secrets\.\1 \}\}/gm),
    ].map((m) => m[1]);
    expect(checked.length).toBe(9);
    // The VITE_* client config has its own check (scripts/check-web-env.mjs).
    const read_ = new Set(
      [...workflow.matchAll(/secrets\.([A-Z0-9_]+)/g)]
        .map((m) => m[1])
        .filter((name) => !name.startsWith("VITE_"))
    );
    expect([...read_].sort()).toEqual([...checked].sort());
    const guide = read("docs/ios-release.md");
    for (const name of checked) expect(guide).toContain(`\`${name}\``);
    // The keychain's password is made in the job, so nobody should be sent
    // to create a secret for it.
    expect(guide).not.toContain("KEYCHAIN_PASSWORD");
    expect(workflow).not.toContain("secrets.KEYCHAIN_PASSWORD");
  });
});

/* ── The app's own native plugins ─────────────────────────────────── */

/** Paths the App target's Sources phase compiles. */
function compiledSourcePaths(): string[] {
  const target = pbxproj.match(
    /\/\* App \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?buildPhases = \(([\s\S]*?)\);/
  );
  if (!target) throw new Error("no App PBXNativeTarget in project.pbxproj");
  const sourcesId = target[1].match(
    new RegExp(`(${OBJECT_ID.source}) /\\* Sources \\*/`)
  )?.[1];
  if (!sourcesId) throw new Error("App target has no Sources phase");
  const phase = pbxproj.match(
    new RegExp(
      `${sourcesId} /\\* Sources \\*/ = \\{\\s*isa = PBXSourcesBuildPhase;[\\s\\S]*?files = \\(([\\s\\S]*?)\\);`
    )
  );
  if (!phase) throw new Error("no PBXSourcesBuildPhase for the App target");
  return [
    ...phase[1].matchAll(new RegExp(`^\\s*(${OBJECT_ID.source}) /\\*`, "gm")),
  ].map(([, id]) => {
    const fileRefId = pbxproj.match(
      new RegExp(
        `^\\s*${id} /\\*[^\\n]*isa = PBXBuildFile; fileRef = (${OBJECT_ID.source})`,
        "m"
      )
    )?.[1];
    const path = pbxproj.match(
      new RegExp(
        `^\\s*${fileRefId} /\\*[^\\n]*isa = PBXFileReference;[^\\n]*path = "?([^";]+)"?;`,
        "m"
      )
    )?.[1];
    if (!path) throw new Error(`build file ${id} has no source path`);
    return path;
  });
}

describe("iOS project wiring — the app's own plugins", () => {
  const appSwift = readdirSync(resolve(repoRoot, "ios/App/App")).filter((f) =>
    f.endsWith(".swift")
  );

  it("compiles every Swift file in the app's folder into the app", () => {
    // A file left out builds green and ships nothing: its plugin is then
    // missing at run time, which the web side reads as an older shell.
    // The one file from elsewhere is the widgets' App Group store, which
    // the app and the widget extension compile from the extension's folder
    // so the two read and write the very same keys (Wid1).
    expect(appSwift).toContain("MotionActivityPlugin.swift");
    expect([...compiledSourcePaths()].sort()).toEqual(
      [...appSwift, "HomeWidgetStore.swift"].sort()
    );
    const storeRefs = new Set(
      [
        ...pbxproj.matchAll(
          /\/\* HomeWidgetStore\.swift in Sources \*\/ = \{isa = PBXBuildFile; fileRef = ([0-9A-F]{24})/g
        ),
      ].map((m) => m[1])
    );
    expect(storeRefs.size).toBe(1);
    expect(
      existsSync(
        resolve(repoRoot, "ios/App/LiveActivities/HomeWidgetStore.swift")
      )
    ).toBe(true);
  });

  it("registers every app plugin with the bridge, under the name the web side asks for", () => {
    // Capacitor's package scanner finds package plugins only; an app
    // target's plugin exists only once TroposBridgeViewController adds it.
    const bridge = read("ios/App/App/TroposBridgeViewController.swift");
    const plugins = appSwift
      .map((file) => read(`ios/App/App/${file}`))
      .flatMap((source) => [
        ...source.matchAll(
          /final class (\w+): CAPPlugin, CAPBridgedPlugin[\s\S]*?let jsName = "(\w+)"/g
        ),
      ])
      .map(([, cls, jsName]) => ({ cls, jsName }));
    // HeartRateSensor: a Bluetooth heart rate sensor (Run24 (12)).
    // HomeWidgets: the Home Screen widgets' snapshot and queued drinks (Wid1).
    // AccessibilityPrefs: Reduce Transparency, which WebKit cannot see (DS6).
    // TroposHaptics: haptic shapes on one warm Core Haptics engine.
    // TroposBarcodeScanner: native VisionKit live barcode scanner + Vision photo decoder.
    // TroposRunAudio: run cues, recorded or spoken, with background audio + music ducking.
    // TroposTabBar: the system's own tab bar over the page (NativeTabBar).
    expect(plugins.map((p) => p.jsName).sort()).toEqual([
      "AccessibilityPrefs",
      "HeartRateSensor",
      "HomeWidgets",
      "MotionActivity",
      "TroposBarcodeScanner",
      "TroposDistribution",
      "TroposHaptics",
      "TroposRunAudio",
      "TroposTabBar",
      "WatchRun",
    ]);
    for (const { cls, jsName } of plugins) {
      expect(bridge).toContain(`bridge?.registerPluginInstance(${cls}())`);
      const callers = [
        "src/features/designTour/TourEntry.tsx",
        "src/lib/heartRateSensorBridge.ts",
        "src/lib/homeWidgets.ts",
        "src/lib/nativeBarcodeScanner.ts",
        "src/lib/nativeTabBar.ts",
        "src/lib/reducedTransparency.ts",
        "src/lib/runMotionSource.ts",
        "src/lib/troposHapticsPlugin.ts",
        "src/lib/troposRunAudioPlugin.ts",
        "src/lib/watchRunBridge.ts",
      ].filter((file) =>
        new RegExp(`registerPlugin<\\w+>\\(\\s*"${jsName}"\\s*\\)`).test(
          read(file)
        )
      );
      expect(callers).toHaveLength(1);
    }
  });

  it("wires every TroposRunAudio TS method to Swift with AVAudioSession ducking and unducking", () => {
    const plugin = read("ios/App/App/TroposRunAudioPlugin.swift");
    const bridge = read("src/lib/troposRunAudioPlugin.ts");
    const iface = bridge.match(
      /interface TroposRunAudioPlugin \{([\s\S]*?)\n\}/
    );
    expect(iface).not.toBeNull();
    const called = [...iface![1].matchAll(/^\s{2}(\w+)\(/gm)].map((m) => m[1]);
    expect(called.sort()).toEqual([
      "playClips",
      "prime",
      "saveClips",
      "speak",
      "stop",
    ]);
    for (const name of called) {
      expect(plugin).toContain(`CAPPluginMethod(name: "${name}"`);
      expect(plugin).toMatch(
        new RegExp(`@objc func ${name}\\(_ call: CAPPluginCall\\)`)
      );
    }
    // Each argument the web sends is one the phone reads.
    for (const key of ["file", "clips", "interrupt", "text", "rate", "lang"])
      expect(plugin).toMatch(
        new RegExp(`call\\.get(String|Array|Bool|Double)\\("${key}"\\)`)
      );
    expect(plugin).toContain(".duckOthers");
    expect(plugin).toContain(".notifyOthersOnDeactivation");
    expect(read("ios/App/App/TroposBridgeViewController.swift")).toContain(
      "tropos:keyboardinset"
    );
  });

  it("wires every TroposTabBar TS method to Swift, with the iOS 26 edge effect behind its availability guard", () => {
    const plugin = read("ios/App/App/TroposTabBarPlugin.swift");
    const bridge = read("src/lib/nativeTabBar.ts");
    const iface = bridge.match(/interface TroposTabBarPlugin \{([\s\S]*?)\n\}/);
    expect(iface).not.toBeNull();
    const called = [...iface![1].matchAll(/^\s{2}(\w+)\(/gm)]
      .map((m) => m[1])
      .filter((name) => name !== "addListener");
    expect(called.sort()).toEqual(["configure", "setState"]);
    for (const name of called) {
      expect(plugin).toContain(`CAPPluginMethod(name: "${name}"`);
      expect(plugin).toMatch(
        new RegExp(`@objc func ${name}\\(_ call: CAPPluginCall\\)`)
      );
    }
    // The events the page listens for are the ones the bar sends.
    for (const event of ["tabTap", "sizeChange"]) {
      expect(bridge).toContain(`event: "${event}"`);
      expect(plugin).toContain(`notifyListeners("${event}"`);
    }
    // The app runs from iOS 15.4: the scroll edge interaction is iOS 26's.
    expect(plugin).toMatch(
      /if #available\(iOS 26\.0, \*\)[^\n]*\{\s*[\s\S]*?UIScrollEdgeElementContainerInteraction\(\)/
    );
  });

  it("wires every TroposBarcodeScanner TS method to a Swift CAPPluginMethod with iOS 16 availability guards", () => {
    const plugin = read("ios/App/App/TroposBarcodeScannerPlugin.swift");
    const bridge = read("src/lib/nativeBarcodeScanner.ts");
    const iface = bridge.match(
      /interface TroposBarcodeScannerPlugin \{([\s\S]*?)\n\}/
    );
    expect(iface).not.toBeNull();
    const called = [...iface![1].matchAll(/^\s{2}(\w+)\(/gm)].map((m) => m[1]);
    expect(called.sort()).toEqual(["detectInImage", "isSupported", "scan"]);
    for (const name of called) {
      expect(plugin).toContain(`CAPPluginMethod(name: "${name}"`);
      expect(plugin).toMatch(
        new RegExp(`@objc func ${name}\\(_ call: CAPPluginCall\\)`)
      );
    }
    // App deployment target is iOS 15.4: DataScannerViewController must stay
    // guarded by `#available(iOS 16.0, *)` and `@available(iOS 16.0, *)`.
    expect(plugin).toContain("#if canImport(VisionKit)");
    expect(plugin).toContain("@available(iOS 16.0, *)");
    expect(plugin).toContain("if #available(iOS 16.0, *)");
  });
});

describe("iOS project wiring — the Bluetooth heart rate sensor", () => {
  const plugin = read("ios/App/App/HeartRateSensorPlugin.swift");
  const bridge = read("src/lib/heartRateSensorBridge.ts");

  it("compiles the plugin into the app", () => {
    const sources = compiledSourcePaths();
    // Anchor: the parse found the files that were already there.
    expect(sources).toContain("WatchRunPlugin.swift");
    expect(sources).toContain("HeartRateSensorPlugin.swift");
    expect(sources).toContain("TroposRunAudioPlugin.swift");
  });

  it("registers it before the web view loads, under the name the web asks for", () => {
    // An app-target plugin is not found by Capacitor's package scan.
    expect(read("ios/App/App/TroposBridgeViewController.swift")).toMatch(
      /registerPluginInstance\(HeartRateSensorPlugin\(\)\)/
    );
    const jsName = plugin.match(/let jsName = "([^"]+)"/)?.[1];
    expect(jsName).toBe("HeartRateSensor");
    expect(bridge).toContain(
      `registerPlugin<HeartRateSensorPlugin>("${jsName}")`
    );
  });

  it("implements every method the web calls", () => {
    const iface = bridge.match(
      /interface HeartRateSensorPlugin \{([\s\S]*?)\n\}/
    );
    expect(iface).not.toBeNull();
    const called = [...iface![1].matchAll(/^\s{2}(\w+)\(/gm)]
      .map((m) => m[1])
      .filter((name) => name !== "addListener");
    expect(called.length).toBeGreaterThanOrEqual(10);
    for (const name of called) {
      expect(plugin).toContain(`CAPPluginMethod(name: "${name}"`);
      expect(plugin).toMatch(
        new RegExp(`@objc func ${name}\\(_ call: CAPPluginCall\\)`)
      );
    }
  });

  it("emits only the events the web listens for", () => {
    const emitted = new Set(
      [...plugin.matchAll(/notifyListeners\("(\w+)"/g)].map((m) => m[1])
    );
    expect([...emitted].sort()).toEqual([
      "reading",
      "sensorFound",
      "statusChanged",
    ]);
    for (const event of emitted) expect(bridge).toContain(`"${event}"`);
  });

  it("asks for Bluetooth with a purpose string and keeps a run's sensor and audio cues in the background", () => {
    // Apple: the key "is required if your app uses the device's Bluetooth
    // interface", the bluetooth-central mode wakes the app for a connected
    // peripheral's updated values, and audio keeps spoken run cues alive while
    // the screen is locked.
    expect(infoPlist).toMatch(
      /<key>NSBluetoothAlwaysUsageDescription<\/key>\s*<string>[^<]*heart rate sensor[^<]*<\/string>/
    );
    expect(infoPlist).toMatch(
      /<key>UIBackgroundModes<\/key>\s*<array>\s*<string>location<\/string>\s*<string>bluetooth-central<\/string>\s*<string>audio<\/string>\s*<\/array>/
    );
  });
});

/**
 * The UIScene life cycle (Duo track, 2026-11-18). "Apps built with the
 * latest SDK must adopt the scene-based life cycle or they fail to launch"
 * (iOS & iPadOS 27 Release Notes), and on the iPhone Duo a fold resizes
 * the scene (the iPhone Duo notes under docs/ios, #3420). Nothing here can
 * launch the app; a wrong class name or a delegate left out of the target
 * is a black screen at launch that a compile does not see, so these read
 * the wiring instead.
 */
describe("iOS project wiring — the scene life cycle", () => {
  const sceneDelegate = read("ios/App/App/SceneDelegate.swift");
  const appDelegate = read("ios/App/App/AppDelegate.swift");
  const storyboard = read("ios/App/App/Base.lproj/Main.storyboard");

  /** Paths the App target's Sources phase compiles. */
  function compiledSourcePaths(): string[] {
    const target = pbxproj.match(
      /\/\* App \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?buildPhases = \(([\s\S]*?)\);/
    );
    if (!target) throw new Error("no App PBXNativeTarget in project.pbxproj");
    const sourcesId = target[1].match(
      new RegExp(`(${OBJECT_ID.source}) /\\* Sources \\*/`)
    )?.[1];
    if (!sourcesId) throw new Error("App target has no Sources phase");
    const phase = pbxproj.match(
      new RegExp(
        `${sourcesId} /\\* Sources \\*/ = \\{\\s*isa = PBXSourcesBuildPhase;[\\s\\S]*?files = \\(([\\s\\S]*?)\\);`
      )
    );
    if (!phase) throw new Error("no PBXSourcesBuildPhase for the App target");
    return [
      ...phase[1].matchAll(new RegExp(`^\\s*(${OBJECT_ID.source}) /\\*`, "gm")),
    ].map(([, id]) => {
      const ref = pbxproj.match(
        new RegExp(
          `^\\s*${id} /\\*[^\\n]*isa = PBXBuildFile; fileRef = (${OBJECT_ID.source})`,
          "m"
        )
      )?.[1];
      const path = ref
        ? pbxproj.match(
            new RegExp(
              `^\\s*${ref} /\\*[^\\n]*isa = PBXFileReference;[^\\n]*path = "?([^";]+)"?;`,
              "m"
            )
          )?.[1]
        : undefined;
      if (!path) throw new Error(`build file ${id} has no path`);
      return path;
    });
  }

  it("declares one scene, its delegate and its storyboard", () => {
    const manifest = infoPlist.match(
      /<key>UIApplicationSceneManifest<\/key>\s*<dict>([\s\S]*?)<\/dict>\s*<key>UILaunchStoryboardName/
    );
    expect(manifest).not.toBeNull();
    const body = manifest![1];
    expect(body).toMatch(
      /<key>UIApplicationSupportsMultipleScenes<\/key>\s*<false\/>/
    );
    expect(body).toMatch(
      /<key>UIWindowSceneSessionRoleApplication<\/key>\s*<array>\s*<dict>/
    );
    expect(body).toMatch(
      /<key>UISceneConfigurationName<\/key>\s*<string>Default Configuration<\/string>/
    );
    expect(body).toMatch(
      /<key>UISceneDelegateClassName<\/key>\s*<string>\$\(PRODUCT_MODULE_NAME\)\.SceneDelegate<\/string>/
    );
    expect(body).toMatch(
      /<key>UISceneStoryboardFile<\/key>\s*<string>Main<\/string>/
    );
    // A launch screen is required of 27.0 SDK builds too.
    expect(plistKeys(infoPlist)).toContain("UILaunchStoryboardName");
  });

  it("compiles the delegate it names into the app", () => {
    expect(compiledSourcePaths()).toContain("SceneDelegate.swift");
    expect(sceneDelegate).toMatch(
      /^class SceneDelegate: UIResponder, UIWindowSceneDelegate \{/m
    );
    expect(sceneDelegate).toMatch(/^\s*var window: UIWindow\?$/m);
  });

  it("starts the window on the storyboard's bridge, as before scenes", () => {
    // The storyboard makes the window; the delegate makes none of its own.
    expect(storyboard).toMatch(
      /initialViewController="(\S+)"[\s\S]*<viewController id="\1" customClass="TroposBridgeViewController"/
    );
    expect(sceneDelegate).not.toMatch(/UIWindow\(/);
  });

  it("hands the app delegate's configuration the same name and delegate", () => {
    expect(appDelegate).toMatch(
      /configurationForConnecting connectingSceneSession: UISceneSession[\s\S]*?UISceneConfiguration\(\s*name: "Default Configuration"[\s\S]*?config\.delegateClass = SceneDelegate\.self/
    );
  });

  it("moves opened URLs and universal links to the scene, Firebase Auth's first", () => {
    // Under scenes these app delegate methods are never called.
    expect(appDelegate).not.toMatch(/open url: URL/);
    expect(appDelegate).not.toMatch(/continue userActivity: NSUserActivity/);
    expect(sceneDelegate).toMatch(
      /SceneDelegateProxy\.shared\.scene\(scene, willConnectTo: session, options: connectionOptions\)/
    );
    expect(sceneDelegate).toMatch(
      /openURLContexts URLContexts[\s\S]*?Auth\.auth\(\)\.canHandle\(\$0\.url\)[\s\S]*?SceneDelegateProxy\.shared\.scene\(scene, openURLContexts:/
    );
    expect(sceneDelegate).toMatch(
      /SceneDelegateProxy\.shared\.scene\(scene, continue: userActivity\)/
    );
    // Push still reaches the app delegate under scenes.
    expect(appDelegate).toMatch(
      /didRegisterForRemoteNotificationsWithDeviceToken/
    );
  });

  it("runs on a Capacitor with the scene proxy (8.5 and later)", () => {
    const [major, minor] = (pkg.dependencies["@capacitor/ios"] ?? "")
      .replace(/^[^\d]*/, "")
      .split(".")
      .map(Number);
    expect(major > 8 || (major === 8 && minor >= 5)).toBe(true);
  });
});
