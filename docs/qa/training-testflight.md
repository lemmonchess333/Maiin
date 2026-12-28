# Training candidate for TestFlight

The 1.3.0 candidate combines the adaptive plan, running sessions and recovery work from #3945, #3946 and #3953 with the redesigned app. The standard iPhone release leaves Watch and Health export disabled.

The release workflow reads the marketing version from `package.json`. A distinct version makes this candidate distinguishable from 1.2.0 in diagnostics and the minimum-version check. No minimum has been set by this change. Test `config/client.minSupportedVersion` in isolation with a signed-in 1.2.0 and 1.3.0 client. Wait until an update is available to everyone concerned before considering an upgrade requirement. The check runs at startup and can fail open on a network error. It cannot protect against an offline device syncing older changes.

## Release order

1. Run the unit, emulator and unsigned iOS simulator checks against the final commit. The simulator job builds the iPhone and Watch targets. Record the commit, job links and any outstanding findings.
2. Use an isolated Firebase test environment for consent and rollover tests before connecting a new client to production. Test a new account, an existing v1 account, a v2 account, declining the agreement and a second device. Check the web app and iPhone together.
3. Deploy the compatible rules and Functions before the website and the iPhone update. Build 38 can still finish setup with its own v1 answer. Only explicit agreement to v2 unlocks storage of recovery data. Never convert old answers into v2 consent. Once v2 writes begin, keep these compatibility checks in place during any rollback. Reverting the backend to v1 would block new clients.
4. Roll out all badge writers together. An old writer can publish a private streak milestone again. Check `onWorkoutCreated`, `onRunCreated`, `onMealWritten`, `onWaterLogWritten`, `onDailyNutritionWritten`, `onStreakWritten` and `onProgramStateWritten` against the same private streak and public profile. Verify `hourlyStreakNudge` and the push senders using the evening reminder check use the private count.
5. Update every device before using a pause. Old builds can still show the wrong session locally. In the test environment, pause on Sunday on 1.3.0, open the same account on 1.2.0 on Monday, and let it try to save. The rules must reject a plan update that drops the pause and a stale streak batch. Reconnect an offline device too. Verify the pause remains on 1.3.0 and that choosing Better there resumes training. Confirm the private streak survives, the public streak ignores the hold, and a meal on either device still saves.
6. The standard iOS distribution workflow signs and uploads to TestFlight, and uses production credentials. Run it only for a reviewed revision after the compatible backend is available. Leave the connected training pilot disabled. Record the actual build number when Apple finishes processing it.

## What to Test in TestFlight

> Try a week with both lifting and running. Check what Train suggests when a hard run and a leg workout are close together. If you choose a lighter workout, check what saves and what you see next time.
>
> On a planned rest day, check your streak before and after logging food. The day should count once. If you take a break, check your plan when you return. Send feedback through TestFlight with what you tapped and what you expected. Leave out health details, routes and account information.

## What the simulation checks

The 34-week marathon scenario compares the number of heavy leg sessions on the day of a key run or one day either side. The integrated drafts had 23 conflicts. The new layout has 16, including zero on fast Wednesdays, down from eight. Eight of the remaining conflicts fall on Tuesdays and eight on Mondays after long runs. Check that Train offers a lighter session when both sports cannot be separated. The simulation is a scheduling check. Its modelled marathon time changed from 4:46:49 to 4:47:53 and does not predict a real person's race time.

## Agreement compatibility

The emulator check kept one account across a rules update from `639dfb73` to the compatible release. It used two clients and tested each version of the setup validator.

| Setup or new agreement | Previous backend | Compatible backend |
| --- | --- | --- |
| Version 1 client | Accepted | Accepted as v1 |
| Version 2 client | Refused | Accepted as v2 |

The account kept its v1 answer through an ordinary profile edit. After explicit v2 acceptance, both readers recognised the new answer and the candidate rules rejected a stale v1 write. These checks used the emulator and local setup validators. A signed iPhone and the deployed callable still need checking together.

## What the database tests cover

The emulator tests in `firestore.rules.test.ts` and `firestore.profile.rules.test.ts` replay the older writes. The plan callable protects active pauses on rebuild and retains the days already held. A plan editor sends `supportsTrainingPause` only when editing a paused plan. This does not grant consent. A client that ends a pause must include the server timestamp for that transition in `planTransitionAt`. A stale copy of an earlier timestamp fails. Once a private streak exists, a batch that changes its figures must refresh `privateStreak.writtenAt` with the server timestamp. Both checks prevent accidental writes by old clients. Neither proves which application a person is using. Test actual offline sync and version prompts on the devices too.

## What to test on a phone

- **Hybrid week** — Put intervals on Wednesday and heavy legs on Thursday. Check the next lift on Home and Train. Repeat with the run skipped, a manually selected lift, a long Sunday run and a missed lift. Check which sessions actually move and that completed sessions stay put.
- **Recovery** — On a mixed lifting day, report pain when running. Compare lower-body sets and loads in the preview and workout. Check a shorter workout, the saved log and the next session after recovery. A reduced session should leave the usual progression intact. Skip any painful movement.
- **Race change** — After a completed marathon, book the next race immediately and again ten days later. Check both recovery weeks and the next two long runs. Moving a race should move the light leg sessions too.
- **Streak** — Log a meal on a rest day, then leave a planned rest day blank. Check that each day counts once. Try a week with fewer planned runs. A run taken out of the plan should leave a rest day unless a lift remains. A session skipped without changing the plan follows the usual grace rule.
- **Illness** — Pause training and cross a Monday. An unlogged day on hold protects the streak without growing it. A meal with food counts. Check the private calendar, Home, the widget and reminders. View the account from a second profile and check that no private reason or achievement from a private hold appears.
- **Food** — Check a manual target, an existing weight-loss goal, a recovery week, recent hard training and a quiet step week. No reduction should apply automatically. Check this again with Health disconnected.
- **Run and lift choices** — Return after a break on a starter plan. Try a gentler stage and confirm Start opens the right session. Make the same exercise swap three sessions running, then try keeping each option. Closing the question must still save the session.

Use the existing release checklist in [iOS release](../ios-release.md) for signing, device entitlements and distribution.
