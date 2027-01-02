# iOS release — getting changes onto the phone

## The core fact

A push to `main` updates the **web** build (GitHub Pages) automatically.
It does **not** update the **native iOS app**. The native app bundles its
web assets at build time (`capacitor webDir: dist` → `cap sync ios`), so it
only changes when an Xcode/TestFlight build runs. If the app on your phone
looks stale after a merge, this is why — the merge updated the web, not the
native bundle.

## Two ways to update the phone

### A. Manual (any Mac with Xcode) — works today, no setup

```bash
git pull origin main
npm install
npm run build:ios      # builds from the native asset root and runs cap sync ios
open ios/App/App.xcodeproj   # SPM project — there is no .xcworkspace
# Xcode → select your device → Run, or Product → Archive → Distribute → TestFlight
```

`npm run build:ios` uses the native asset root and copies the web bundle into
the iOS project; only the Xcode step needs a Mac. Select the `App` scheme. A
Release archive made this way is a standard build: it embeds no Watch app
(see "Apple Watch release gate" below). Debug builds keep the gate on, so a
build run from Xcode onto a phone carries the `TroposWatch` companion. The
Watch app's bundle ID is `com.tropos.app.watchkitapp`; its minimum is
watchOS 9. The ordinary iPhone run path remains available on iOS 15.4
without a Watch.

### B. Automated (`deploy-ios.yml`) — push-button after one-time setup, no Mac needed

`.github/workflows/deploy-ios.yml` builds the web bundle, runs
`cap sync ios`, archives a signed Release build, and uploads it to
TestFlight, on one of GitHub's macOS runners (`xcode-27`, a preview image,
with Xcode 27.1 selected by name, which may be its release candidate; the
job summary names the one used. Standard runners are free for a public
repo). The build links the iOS 27.1 SDK:
the iPhone Duo shows an app on its whole display only from that SDK, and
App Store Connect takes uploads only from the iOS 27 SDK from April 2027
(`docs/ios/iphone-duo.md`, owner decision A, 18 November 2026). An app
built with the 27.1 SDK also needs iPhone Duo screenshots for App Store
submissions from April 2027; TestFlight builds do not. It is **manual-trigger only** (`workflow_dispatch`) so it never fires
unexpectedly on a push — you run it from the **Actions** tab when you want a
new TestFlight build, then install the build with Apple's TestFlight app.
Nothing in this route needs a Mac: every value below comes from Apple's or
Firebase's website.

The [launch list](qa/launch-list.md) records a successful standard build
at `20f06b3`. For a new build, check the commit, signing checks and intended
tester group again. See [the first week on TestFlight](#the-first-week-on-testflight)
for the phone checks and a note to give testers.

#### Signing: the API key, or your own certificate

A TestFlight archive needs one Apple Distribution certificate and an App
Store provisioning profile for each app and extension target: today the
iPhone app, the Watch app and the Live Activity widget extension
([run-live-activity.md](run-live-activity.md)), which also holds the Home
Screen and Lock Screen widgets (Wid1) and shares the App Group
`group.com.tropos.app` with the app. The workflow reads that list from the
project (`scripts/ios_signed_targets.py`, its first step), so a target added
later is signed, checked and exported with no change to the workflow. It gets the certificate and
profiles one of two ways:

- **From the API key (the default).** With none of the four
  `IOS_DIST_CERT_*` / iPhone and Watch provisioning profile secrets set, each
  run makes a private key on the runner, asks App Store Connect's API for one
  distribution certificate and a separate profile for each signed bundle ID
  (`scripts/ios/asc-signing.mjs`), and signs with those. The key never leaves
  the runner. Each run makes a new certificate and revokes the previous
  run's certificate. Apple Developer → Certificates shows one Apple
  Distribution certificate from these runs, and Profiles shows one profile
  per target: `Tropos CI <serial>` for the iPhone app and
  `Tropos CI <serial> watchkitapp` for the Watch app (the last part of each
  other bundle ID). Revoking an
  old certificate does not affect builds already uploaded, which Apple
  signs itself. This needs the API key to have the **Admin** role.
- **Your own certificate.** Set all four secrets, including the Watch profile,
  and the run signs with them instead: the openssl steps under "Your own
  certificate" below. The API key then only uploads and marks the build,
  which the **App Manager** role allows. These secrets hold the iPhone and
  Watch profiles only, so once the project signs another target the run
  stops and names it: sign from the API key then.

Either way the run checks the certificate and every profile against the
team, its bundle ID and its target's entitlements before it archives. It
requires production APNs in the iPhone profile, then verifies the signed
apps in the archive and exported IPA before uploading the verified artifact.
The export's profile map is made from the bundles the archive holds.

#### First: the App ID's capabilities

A provisioning profile carries the capabilities its App ID had when the
profile was made, and the archive refuses an app whose entitlements
(`ios/App/App/App.entitlements`) the profile lacks. So before the first
run, open Apple Developer → Identifiers → `com.tropos.app` and turn on:

- **App Attest**: the native App Check provider.
- **HealthKit** for steps, imported runs and optional readiness data. The
  connected training pilot adds Watch heart rate and completed-run export.
- **Associated Domains** for `applinks:troposfit.com`.
- **App Groups** with `group.com.tropos.app`. Check the extension ID
  `com.tropos.app.LiveActivities` has the same group assigned.
- **Sign in with Apple**: native Apple sign-in. On since 2026-07.
- **Push Notifications**: native remote notifications. The TestFlight profile
  must permit production APNs; see [iPhone push setup](ios-push-notifications.md)
  for the separate Firebase APNs key setup and device acceptance check.

Also register `com.tropos.app.watchkitapp` as a separate Watch App ID under
Identifiers. Turn on **HealthKit** there before making its App Store Connect
profile. The Watch profile must use the same Apple Distribution certificate
as the iPhone profile. The Watch target has its own entitlements file at
`ios/App/TroposWatch/TroposWatch.entitlements`.

Turning a capability on later means making the profile again. A run that
signs from the API key makes a new profile each time, so for that, run the
workflow again.

#### Secrets (Settings → Secrets and variables → Actions)

| Secret                                  | What it is                                                                                | Where it comes from                                                                                                                                                    |
| --------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APPLE_TEAM_ID`                         | 10-character Apple Developer Team ID                                                      | Apple Developer → Membership details                                                                                                                                   |
| `ASC_API_KEY_ID`                        | App Store Connect API key ID                                                              | App Store Connect → Users and Access → Integrations → App Store Connect API → Team Keys → generate one with the **Admin** role (App Manager with your own certificate) |
| `ASC_API_ISSUER_ID`                     | the Issuer ID shown on the same page                                                      | same page                                                                                                                                                              |
| `ASC_API_KEY_P8_BASE64`                 | the key's `.p8` file (Apple lets you download it once)                                    | same page. Paste the file's text as it is, or its base64                                                                                                               |
| `IOS_GOOGLE_SERVICE_INFO_PLIST_BASE64`  | the iOS app's `GoogleService-Info.plist`                                                  | Firebase Console → Project settings → Your apps → **iOS app** → download. Paste the file's text as it is, or its base64                                                |
| `IOS_DIST_CERT_P12_BASE64`              | optional: your Apple Distribution certificate and its private key, as a `.p12`, base64    | the openssl steps below. Leave unset to sign from the API key                                                                                                          |
| `IOS_DIST_CERT_PASSWORD`                | optional: the password on that `.p12`                                                     | made by the same steps                                                                                                                                                 |
| `IOS_PROVISIONING_PROFILE_BASE64`       | optional: App Store Connect distribution profile for `com.tropos.app`, base64             | Apple Developer → Profiles → + → **App Store Connect** → `com.tropos.app` → the certificate above → download                                                           |
| `IOS_WATCH_PROVISIONING_PROFILE_BASE64` | optional: App Store Connect distribution profile for `com.tropos.app.watchkitapp`, base64 | Apple Developer → Profiles → + → **App Store Connect** → `com.tropos.app.watchkitapp` → the same certificate → download                                                |

The four optional ones go together: all four, or none. The signing
keychain's password is generated inside the job, so it has no secret.
Values are trimmed of surrounding whitespace, so a secret pasted with a
trailing newline still works. To paste a file's text, open it in any text
editor (the `.p8` starts with `-----BEGIN PRIVATE KEY-----`, the plist with
`<?xml`), select all and copy.

#### Your own certificate (optional) without a Mac

The two profiles below cover only the iPhone and Watch. This project also
signs the Live Activities extension, so use the API key route above. The
workflow stops if it cannot find a profile for every target.

For an older project with just the iPhone and Watch targets, Keychain
Access makes the certificate request on a Mac. In a Codespace, use OpenSSL.

1. In the Codespace terminal:

   ```bash
   cd /workspaces/Maiin && mkdir -p ios-signing
   echo "/ios-signing/" >> .git/info/exclude   # keeps the private key out of git
   cd ios-signing
   openssl genrsa -out dist.key 2048
   openssl req -new -key dist.key -out dist.certSigningRequest -subj "/CN=Tropos Distribution/C=GB"
   ```

2. In the Explorer, right-click `ios-signing/dist.certSigningRequest` →
   **Download**.
3. Apple Developer → Certificates → **+** → **Apple Distribution** → upload
   that file → download `distribution.cer`.
4. Drag `distribution.cer` into the `ios-signing` folder, then:

   ```bash
   cd /workspaces/Maiin/ios-signing
   openssl x509 -inform DER -in distribution.cer -out dist.pem
   openssl rand -hex 16 | tr -d '\n' > IOS_DIST_CERT_PASSWORD.txt
   openssl pkcs12 -export -inkey dist.key -in dist.pem -name "Tropos Distribution" \
     -out dist.p12 -passout file:IOS_DIST_CERT_PASSWORD.txt \
     -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1
   base64 -w0 dist.p12 > IOS_DIST_CERT_P12_BASE64.txt
   ```

   The `-keypbe`, `-certpbe` and `-macalg` options pick the older `.p12`
   encryption that macOS's `security` tool imports. OpenSSL 3's default can
   fail there with "MAC verification failed". The run that signs from the
   API key makes its `.p12` the same way.

5. Open each `.txt` file, select all, copy, and paste it into the secret
   of the same name.

Make separate App Store Connect profiles for `com.tropos.app` and
`com.tropos.app.watchkitapp`, selecting the same distribution certificate
for both. Download each file, drag it into `ios-signing`, run
`base64 -w0 <file> > <SECRET>.txt`, and paste the resulting text into
`IOS_PROVISIONING_PROFILE_BASE64` or
`IOS_WATCH_PROVISIONING_PROFILE_BASE64` respectively. When every secret is
set, delete the folder with `rm -rf /workspaces/Maiin/ios-signing`.
If the private key is ever lost, revoke the certificate on Apple's site and
make a new one.

`IOS_GOOGLE_SERVICE_INFO_PLIST_BASE64` is not signing material, but it is
the one secret without which the build is useless: every
`@capacitor-firebase/*` plugin calls `FirebaseApp.configure()` when the
bridge loads it at launch, and `configure()` aborts the process if the
bundle has no `GoogleService-Info.plist`. The file is gitignored
(`ios/.gitignore`) and referenced by the Xcode project, so on CI the
workflow writes it from this secret before `cap sync`, checks its
`BUNDLE_ID` is `com.tropos.app`, and — because the GoogleSignIn SDK
raises without it — registers the plist's `REVERSED_CLIENT_ID` as a URL
scheme in `Info.plist` for that build. Locally, drop the same file into
`ios/App/App/` and add the URL scheme by hand: a `CFBundleURLTypes` entry in
`ios/App/App/Info.plist` whose URL scheme is that plist's `REVERSED_CLIENT_ID`.

The build step also reads the six `VITE_FIREBASE_*` client settings. Check
these along with the signing secrets. A blank config broke sign-in with
`auth/internal-error` on earlier builds. `scripts/check-web-env.mjs` checks
the required settings before the build.

The workflow passes `VITE_REVENUECAT_IOS_KEY` to the build when set.
Without it the app cannot sell Pro. Check the build before testing
purchases and follow [the activation order](iap/revenuecat-setup.md).

#### First-run checklist

1. Check the three IDs and their capabilities, the five required secrets
   for signing and Firebase setup, and the client config above. For this
   project use API key signing.
2. Make sure App Store Connect → Apps has an app for `com.tropos.app`. The
   upload has nowhere to go without one.
3. Actions tab → **Deploy iOS to TestFlight** → Run workflow. Leave
   **Connected training pilot** unchecked for an ordinary build. Check it
   only for a private pilot with a paired iPhone and Watch ready for the
   acceptance matrix below, after setting `TESTFLIGHT_PILOT_GROUP_ID`
   ("Pilot builds on TestFlight" below). Anything typed in **What to Test
   note** becomes the build's "What to Test" in TestFlight.
4. The run lists the targets to sign, checks the secrets, makes the
   certificate and a profile per target from the API key unless you gave
   your own, then checks every profile (team, bundle ID, App Store type,
   expiry, target entitlements) and the certificate (a valid Apple
   Distribution identity that every profile names),
   before archiving. Its error names the piece to fix: an API key without
   the Admin role, an App ID that is missing or lacks a capability, or an
   account already holding as many distribution certificates as Apple
   allows.
5. Signing: the project as committed signs automatically, which cannot
   work on a runner with no Apple account, so the workflow switches every
   signed target, in every configuration, to manual signing with its
   imported profile.
   It does this in the project file, not on the `xcodebuild` command line, where a
   profile setting would reach every Swift package target and be refused.
   The scheme is `App` and the project is `ios/App/App.xcodeproj`. There is
   no `.xcworkspace`: Capacitor 8 consumes its plugins through the local
   Swift package `ios/App/CapApp-SPM`, and the workflow archives with
   `-project`, the way `cap build ios` does.
6. Build numbers come from the workflow, not the project. `project.pbxproj`
   pins `MARKETING_VERSION = 1.0` and `CURRENT_PROJECT_VERSION = 1`; the
   archive step overrides them with `package.json`'s version and
   `$GITHUB_RUN_NUMBER`, because App Store Connect refuses any upload
   whose build number is not higher than the last one. Bump
   `package.json` to move the version testers and the App Store see; the
   build number takes care of itself.
7. The iPhone target remains iPhone-only: `TARGETED_DEVICE_FAMILY = 1` on
   both of its configurations, pinned by `iosProjectWiring.test.ts`. An
   iPad still installs the iPhone app and runs it as an iPhone app. App
   Review tries it there too, so
   purchases on an iPad go through the App Store like any iPhone's
   (`isNativeIOS()` reads the native shell, not the user agent). Apple
   does not let an app drop iPad support once a version with it is on the
   App Store, so this has to be settled before the first release, not
   after.

#### The first week on TestFlight

Use a **standard** build. Before uploading, check which groups receive
every build and where `TESTFLIGHT_STANDARD_GROUP_ID` points. The workflow
can send a build straight to that group. Keep the Watch pilot separate.
Record the commit, version, build number and tester group. Check the
[launch list](qa/launch-list.md) for the full App Store checks.

Fill in Test Information (what Tropos is, what to test, a feedback email)
and send the build to Beta App Review as soon as it exists, because that
takes its own time. Invite nobody yet.

**First, the owner,** through the phone checks that could lock someone out,
lose data or take money (launch list, step 6), and this table. Try a clean
install on a small iPhone and an upgrade with a saved plan on a phone with
a Dynamic Island. Swap light and dark. Repeat with larger text and Reduce
Motion.

| Try this                                                                                                                                                                        | What to look for                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Open from a force quit, then reopen from the background.                                                                                                                        | Time five of each on the same phone against the previous build. Record the median and slowest tap to a usable Home. One mark settles at top left. No flash or flight with Reduce Motion.                           |
| Start signed out. Tap Build my week. Edit the draft and reopen setup.                                                                                                           | The draft keeps the edits. Save my plan opens sign-up. Signing back into the older account keeps its plan and history.                                                                                             |
| Try every tab. Log a meal in Food.                                                                                                                                              | The sheet clears the bar. The dial, macros and log all reflect the same meal, once.                                                                                                                                |
| Log a set. Lock through a rest. Finish offline and reopen online.                                                                                                               | With Live Activities enabled on iOS 16.2+, one card counts down and stops at zero. Turn on Hide lifting details and check the card and alert omit the exercise and load. Finish clears the card. Retry saves once. |
| Refuse location, then try outdoors with access on.                                                                                                                              | Tracking without GPS remains available. A slow search offers it after 15 seconds. Do phone check 13 in the launch list for the locked run. Compare the route, paused time and saved totals.                        |
| Decline Health access. On a test device with a known run, allow imports and reopen twice. Turn on Save workouts, allow write access, finish an outdoor run, then save it again. | A blank step count never claims access was refused. The imported run appears once. The export switch is there with the Watch off. Fitness shows one workout for that run, not two.                                 |
| Open Monthly mileage. Preview a locked medal, then reopen the board.                                                                                                            | The earned tier stays put. Its distance and unit match the threshold. An upgrade turns once on the live board and stays still with Reduce Motion.                                                                  |

**Then about ten outside people, for a week,** on the build that will be
submitted. Include lifters, runners and people who do both, none of whom
built it. Invite each by name, not with a public link: a sandbox purchase
turns Pro on for anyone holding the build. It is not charged, renews daily
up to six times and then lapses, so someone who stays the week sees Pro end.
Ask where they paused in setup and what they think happens next. Check in
after the first save, the next morning and the following Monday. Compare
the review with History. On a fresh test account with training planned
Monday to Friday, log Monday through Wednesday. Skip Thursday and check
Friday offers a way to keep the streak. Logging a meal on Friday should
take it to five.

**Stop only for** a crash, a blocked sign-in or save, lost or duplicate
data, a privacy leak or a safety issue. Everything else waits for an
update. Record the build, model, iOS, steps, expected and actual result.
Retest the fix on the affected phone. Mark anything untried as untested.

**On release day** remove the outside testers or expire their builds, and
email them the store link (launch list, "Release day").

**What to Test**

> Set up your week and try your usual workout or run. Lock your phone
> during a rest or part of the run. Check what saved, then come back
> tomorrow and next Monday. Where did you hesitate? Send feedback through
> TestFlight with the last thing you tapped and what you expected. Leave
> out names, routes, health details and account information.

#### Apple Watch release gate

One build setting, `WATCH_RUN_RELEASE_ENABLED`, decides what kind of build
the project makes, and the committed Release configuration sets it to `NO`:

|                                  | Standard build (`NO`, the default)                          | Connected training pilot (`YES`)               |
| -------------------------------- | ----------------------------------------------------------- | ---------------------------------------------- |
| `App.app/Watch`                  | absent: no Watch app                                        | `TroposWatch.app`, signed with its own profile |
| `TroposConnectedTrainingEnabled` | `NO` in the iPhone app                                      | `YES` in the iPhone and Watch apps             |
| Health usage text                | steps, runs, optional readiness data, workout export        | also Watch heart rate                          |
| Settings → Apple Health          | steps, run imports, sleep and heart for Pro, workout export | also Watch runs                                |

The App target always builds `TroposWatch`, so every compile checks it, but
its "Embed Watch Content" phase copies the Watch app only when the setting is
exactly `YES`: `EXCLUDED_SOURCE_FILE_NAMES` names `TroposWatch.app`, and
`INCLUDED_SOURCE_FILE_NAMES` names it back only through
`TROPOS_WATCH_EMBED_YES`, so a missing or misspelt value fails closed to a
build with no Watch app. The two Health usage strings in `Info.plist` read
`$(TROPOS_HEALTH_SHARE_USAGE)` and `$(TROPOS_HEALTH_UPDATE_USAGE)`, which the
same setting picks from a `_NO` and a `_YES` text in the App target's build
settings. `iosProjectWiring.test.ts` resolves both kinds of build from the
project file, and the web gate `VITE_CONNECTED_TRAINING_ENABLED` hides the
Watch Settings rows the same way. Workout export is independent
(`healthWorkoutExportRelease.ts`) and stays on in a standard build. Because the Watch target is always built, a
standard archive still signs it, so its App ID and profile are needed for
every run.

Pull requests to `main` that touch the workflow's listed paths run
`.github/workflows/ios-native-compile.yml` on macOS. It also runs daily
on the default branch and can be started by hand. It
compiles a standard Release build for Simulator, then the pilot, with
signing disabled, and runs `scripts/verify_ios_watch.py --unsigned` on each:
the standard build must carry no Watch app, the gate off and the short Health
text; the pilot one embedded Watch app, both gates on and the expanded text.
It uses a synthetic Firebase plist and placeholder web Firebase settings
(without an API key the web app never mounts), and signs neither app. It
launches the standard build once on a simulator (iPhone, the image's newest
iOS) and fails if the app is not running and drawing
(`scripts/verify_ios_launch.py`). It looks 25 seconds after the launch,
and while the screen is blank it looks again until four minutes have
passed, since a busy Mac can still be loading the page. The app uses the
UIScene life cycle (`ios/App/App/SceneDelegate.swift`, required of iOS
27 SDK builds, see `docs/ios/iphone-duo.md`), and a scene wired wrongly
launches to a black screen that a compile cannot see. A dark launch is
named by its colour (black is no window; the page's colour is a web app
that did not mount) and the app's log is printed. The screenshot is kept
as the run's `ios-simulator-launch` artifact. That phone is never the
iPhone Duo, whose two displays make a screenshot name one. The Duo gets
a launch of its own (Xcode 27.1 carries its simulator): each display is
shot before the launch and after it, with the same wait, the app has to
be running, and the display that showed the home screen has to show the
app (a folded-away display stays dark). The job summary has the table,
and the screenshots are the `ios-simulator-duo` artifact. The step fails
by name if a later image's Xcode has no Duo. Both launches run under
`scripts/verify_simulator_step.py`: 20 minutes each, the simulator
cleared away afterwards (by force if it will not switch off), and one
more try for a launch that hung, never for one that failed. Nothing else
is exercised. A green compile is required before this gate is considered
ready for the signed TestFlight and paired-device checks below.

The TestFlight workflow runs the same checks on the archive and on the
exported IPA, and for a pilot also checks that the Watch app is signed
separately with the expected bundle ID, iPhone companion ID, HealthKit
entitlement and App Store profile. It also fails an archive that holds
anything beside `App.app` (every embedded target sets `SKIP_INSTALL = YES`).
This is a packaging check. It does not prove live Watch-to-phone behavior.

The default TestFlight dispatch makes a standard build. A manual **connected
training pilot** dispatch enables the Vite bundle and overrides
`WATCH_RUN_RELEASE_ENABLED=YES` for that archive only. The workflow does not
change the committed Release setting or the default web deploy. Use the pilot
build for paired-device proof with internal TestFlight testers, then enable a
regular release only after the matrix passes. A web deploy or an unsigned
simulator build does not validate the TestFlight path.

The pilot's Watch app carries its own two Health usage texts and the
Workout Processing and Audio background modes, and the verifier refuses a
pilot without them: Apple's "Running workout sessions" asks the app that runs
a workout session to request sharing workouts as well as reading heart rate
(the Watch saves no workout), and asks for the Audio mode of an app that
plays haptics during one, as the Watch does at each step of a structured run.

Before expanding beyond the pilot, run the device acceptance kit in
[`docs/qa/pre-launch-backlog.md`](qa/pre-launch-backlog.md) ("Apple Watch
companion: device acceptance kit"), which covers the native feasibility gate
and the acceptance matrix of
[`docs/proposals/connected-training.md`](proposals/connected-training.md):
the session's steps on the wrist; start and control an outdoor run with the
iPhone locked; interrupt the Watch connection and recover without replaying
stale controls; finish on Watch and review on iPhone after an app restart;
save once through the offline queue; and Apple Health showing no workout when
export is off and exactly one when it is on. It tests an account switch and
revoked Health permissions too, starts with export off, and turns it on only
on a test account for the duplicate, reinstall and cross-device deletion
checks. Its first rows record the iPhone and Watch models and OS versions.

This Linux checkout has no Xcode or paired Apple devices. The watchOS target,
signing and live behavior remain unverified until the macOS workflow and this
device gate complete.

#### Pilot builds on TestFlight

A pilot build is marked as one and kept away from release
(`scripts/ios/testflight-build.mjs`, run by `deploy-ios.yml`):

- **Marked.** Its TestFlight "What to Test" starts "Connected training pilot.
  Not for App Store release.", followed by the dispatch's note. It is set as
  soon as App Store Connect lists the build, before processing ends.
- **Its own testers.** It goes to the internal group named by
  `TESTFLIGHT_PILOT_GROUP_ID` and to no other. Before archiving, the run
  stops if that group is missing or external (an external group needs Beta
  App Review, and a pilot is never submitted), or if any other internal
  group gets every build automatically, since that group would receive the
  pilot too.
- **Never submitted.** Every App Store Connect call made for a pilot passes
  through a guard that refuses anything that would submit a build for App
  Review or release it, and a test fails if any workflow calls App Review
  another way. A pilot can be made only from Run workflow: a trigger added
  later makes standard builds alone. Nothing in CI can stop a person
  choosing the build by hand in App Store Connect, which is why the "What to
  Test" line says it; check it before submitting a build there.

A standard build carries the dispatch's note as its "What to Test", when
there is one, and goes to `TESTFLIGHT_STANDARD_GROUP_ID` when that is set.
With neither, the run does not wait for App Store Connect to process it.

Repository variables (Settings → Secrets and variables → Actions →
Variables; ids, not secrets):

| Variable                       | What it is                                                       | Needed for                                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `TESTFLIGHT_PILOT_GROUP_ID`    | the id of an **internal** TestFlight group for the pilot testers | every pilot run. App Store Connect → Apps → Tropos → TestFlight → the group: the id is the last part of the page's address |
| `TESTFLIGHT_STANDARD_GROUP_ID` | optional: the id of the group standard builds go to              | standard builds to reach testers on their own once automatic distribution is off on the other internal groups              |

Turning off automatic distribution on an internal group means each standard
build is added to it by hand, or through `TESTFLIGHT_STANDARD_GROUP_ID`.
The API key's App Manager role is enough for both; the Admin role, which
signing from the key needs, includes it.

#### Optional: auto-build on release

Once verified, you can add a `push: { tags: ['v*'] }` trigger so cutting a
version tag ships a TestFlight build. Keep it off `push: main` — every merge
becoming a TestFlight build spams testers and burns build numbers. Such a
trigger makes standard builds only: the mode step refuses a pilot from
anything but Run workflow.

## Why not just auto-deploy native like the web?

iOS uploads need Apple code-signing secrets + a macOS runner, and every
upload consumes a build number / notifies testers. Manual-trigger (or
tag-triggered) is the sane default; the web can deploy on every push
because it has none of those constraints.
