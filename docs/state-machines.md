# State machines in Tropos

An inventory, taken on 10 November 2026 at `66733e9`, of every place where the
app moves through a set of states: which ones are written down as a type or a
graph, and which exist only as a combination of flags, refs and effect order.
The second kind is where a screen gets stuck, a session saves twice or an
account lands on the wrong route, because nothing stops the combination that
should not exist.

Read it before changing one of these flows. Add a row when you add a flow with
more than two states. `stateMachinesDoc.test.ts` fails when a file named here
is gone.

How it was made: a scan of `src/` for state-shaped types, inline unions in
`useState`, reducers and clusters of boolean flags (1,228 files), a read of
the hot files by a second reader with a fresh context, and a read of each
cited line before it was written here. Line numbers are as of the commit
above and will drift; the file and the names are the durable part.

## Written down (explicit)

These have one type or one graph that names the states. Keep new work on them
inside that type.

| Flow                     | Where                                                                                                                                  | States                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GPS run phase            | `src/features/run/runSessionReducer.ts` (`RunPhase`), `src/lib/gpsStart.ts` (`isFixInHand`)                                            | waiting, countdown (3-2-1, Run27 (1)), acquiring ("Finding GPS": a fix within 20 m), active, paused, finished                                                                                                                                                                                                                                                                                                                                                          |
| Auto-pause               | `src/lib/runAutoPause.ts` (`AutoPauseState`, `stepAutoPause`)                                                                          | running, stopping (a stop window open), paused, setting off (GPS over a still phone: 2.5 m/s held 2 s)                                                                                                                                                                                                                                                                                                                                                                 |
| A guided run's script    | `src/lib/coachedRun.ts` (`nextCoachedLine`)                                                                                            | one number, the last line dealt with; the next is due, held (another cue is in the way), said, or passed over (too late to be true)                                                                                                                                                                                                                                                                                                                                    |
| Account deletion         | `functions/lib/accountDeletionLedger.js` (`STATUS`, `STATE_GRAPH`)                                                                     | a server graph with terminal states; the client reads it in a reducer (`src/components/settings/AccountSection.tsx`)                                                                                                                                                                                                                                                                                                                                                   |
| Push token claim         | `functions/lib/pushTokenOwnership.js` (`CLAIM_STATUS`)                                                                                 | server-owned                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Health export receipt    | `firestore.rules` (`healthWorkoutExports`), `src/lib/healthWorkoutExport.ts` (`ExportState`)                                           | attempted, exported, pending-delete; the rules refuse any other move                                                                                                                                                                                                                                                                                                                                                                                                   |
| Something a person added | `src/lib/accountList.ts`, `firestore.rules` (`isListItemWrite`)                                                                        | on this phone alone (from before 30 December 2026, until it is copied up), in the account, deleted (a mark in its place); the rules refuse an ordinary write over a mark                                                                                                                                                                                                                                                                                               |
| Run save                 | `src/lib/runGuards.ts` (`SaveStatus`)                                                                                                  | idle, saving, saved, error                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The finish's flight      | `src/hooks/useFinishFlight.ts` (`FinishFlightPhase`), `src/lib/finishFlight.ts` (`opensOnFlight`)                                      | waiting (the map loading, 4 s at most), flying (the last frame, with Share video and Save run, included), over (the finish screen, for good); decided once as the finish opens, and marked flown, so a reload does not fly it again                                                                                                                                                                                                                                    |
| The flyover              | `src/hooks/useFlightPlayer.ts` (`FlightPhase`)                                                                                         | loading, flying, paused, landed; the camera beside it is follow, overview or free. Position is the film's clock and nothing else. While a video is made the map is lent to it and the flight stands where it was                                                                                                                                                                                                                                                       |
| The flyover's video      | `src/hooks/useFlightVideo.ts` (`FlightVideo`)                                                                                          | none, offered, making, ready; an `AbortController` is the one being made, and aborting it (Cancel, a closed screen, a left app) gives the map back first                                                                                                                                                                                                                                                                                                               |
| Follow control           | `src/hooks/useFollowState.ts` (`FollowState`)                                                                                          | following, requested, not-following; asked again when a Follow button opens, and when a notice or a block says it changed (`forgetFollowState`)                                                                                                                                                                                                                                                                                                                        |
| Circle: remove someone   | `src/components/social/CircleRemoveMember.tsx` (`step`)                                                                                | closed, choosing (who is in it), or the one person being asked about                                                                                                                                                                                                                                                                                                                                                                                                   |
| AI consent               | `src/lib/aiConsent.ts` (`AiConsentStatus`)                                                                                             | unasked, allowed, off                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Sign-in screen           | `src/pages/Login.tsx` (`View`), `src/components/auth/AccountForm.tsx` (`AccountFormMode`)                                              | welcome or sign-in (Get started opens setup, A6); the form makes an account or signs in, one busy action at a time; Forgot password is over it (`src/components/auth/ForgotPassword.tsx`, `ForgotPasswordStep`): the address asked for, or the link sent                                                                                                                                                                                                               |
| A card that waits        | `src/components/ui/AttentionCard.tsx` (`AttentionState`)                                                                               | waiting, done (what was waiting came right on screen: a tick, then it folds), none; `done` with no card before it shows nothing                                                                                                                                                                                                                                                                                                                                        |
| Run files imported       | `src/lib/runFileImport.ts` (`RunFileOutcome`)                                                                                          | per file: not read yet, added, in the history already, left out (and whether another go can help)                                                                                                                                                                                                                                                                                                                                                                      |
| Setup before the account | `src/lib/setupSave.ts` (`SetupSave`), `src/lib/onboardingDraft.ts` (`OnboardingDraft`)                                                 | signed out at `/setup` (the answers on the phone), Save your plan, signing in (the mark set), then signed in: the answers taken and the plan built, or an existing plan kept (A6)                                                                                                                                                                                                                                                                                      |
| Runs from Apple Health   | `src/lib/healthRunFlow.ts` (`HealthRunsPhase`, `settledPhase`)                                                                         | unknown, unavailable, offer, looking, found (the question open), adding, waiting (allowed, nothing found yet), watching (on), off; settled from the account's `runImport` (absent, ask, on, off) and whether this phone has asked iOS, with one step at a time (`healthRunsBusy`), another account's state never shown (`setHealthRuns` refuses it) and an answer given while a step waits standing over what the step brings back (`standing` in `healthRunSteps.ts`) |
| Steps connection         | `src/hooks/useSteps.ts` (`StepsStatus`)                                                                                                | unavailable, unprompted, connected, ambiguous                                                                                                                                                                                                                                                                                                                                                                                                                          |
| A session document       | `src/hooks/useSessionDoc.ts` (`SessionDocStatus`)                                                                                      | loading, ready, missing, failed                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Someone's profile        | `src/hooks/useUserProfileData.ts` (`ProfileStatus`)                                                                                    | loading, missing, error, ready                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The tab bar              | `src/lib/nativeTabBar.ts` (`NativeTabBarStatus`)                                                                                       | web (the web's bar), pending (the iPhone's being set up: neither shows), native; pending ends in one of the others once per page, and a failed setup ends in web                                                                                                                                                                                                                                                                                                       |
| Your own profile at boot | `src/lib/auth.tsx` (`ProfileLoad`), since this pass                                                                                    | loading, ready, missing, failed                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| A training block         | `src/features/program/trainingBlock.ts` (`BlockStatus`)                                                                                | active, completed, abandoned                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| A scheduled run          | `src/features/program/programTypes.ts` (`ScheduledRunStatus`)                                                                          | planned (on the Monday after its Sunday with `carried`, moved by `carriedToMonday` and `carryUndone`, D4), skipped (with `skipReason: "crowded"`, "Not this week"), race_no_show                                                                                                                                                                                                                                                                                       |
| Runs eased, or off       | `src/lib/runPause.ts` (`RunPauseKind`), moved by `src/features/program/runPauseChange.ts` (`changedPause`) (D2)                        | none, sore, cold, stopped, ill, ladder; any answer to any other, Better to none and the return the same days off give anyone (`comingBackFromPause`), and the ladder ends itself after its last stage                                                                                                                                                                                                                                                                  |
| A near race, asked about | `src/components/program/NearRaceSheet.tsx` (`Step`), opened by `src/features/program/nearRace.ts` (D3)                                 | ill, symptoms, unwell, hurts, choices; each opening starts at the first question the plan has no answer to (a pause for illness starts at symptoms, one for something that hurts at hurts, which offers no easy race)                                                                                                                                                                                                                                                  |
| A lift day               | `src/features/program/liftDayStatus.ts` (`LiftDayStatus`)                                                                              | today, upcoming, completed, skipped, missed                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Coming back to running   | `src/features/program/programTypes.ts` (`ComingBack`), `src/features/program/returnWeek.ts` (`ReturnWeek`)                             | no return, still away (`isAway`), or back since a day that no longer moves: read by `comingBackOn` from the runs saved or marked by hand (`doneByHand`) and kept on the plan. Each week of it (`returnWeekOf`) is one of 1 to 6 (`returnWeeks`): a share of the plan's running, and no hard session or one. Runs that failed to load change nothing                                                                                                                    |
| A day on Home's week     | `src/lib/weekStripDays.ts` (`WeekDayState`)                                                                                            | seven named states                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Camera permission        | `src/components/FoodCameraModal.tsx` (`CameraState`)                                                                                   | idle, granted, denied, unavailable                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Heart rate sensor        | `src/lib/heartRateSensorBridge.ts` (`SensorConnection`, `SensorAuthorization`)                                                         | idle, connecting, connected; Bluetooth not asked, allowed, denied, restricted; native owns the moves. Settings' search (`HeartRateSensorSection.tsx`): off, waiting (iOS asking, or the radio still read), looking (allowed and on, 30 s), none found; refused or the radio off ends it                                                                                                                                                                                |
| A circuit session        | `src/features/circuit/circuitSession.ts` (`CircuitPhase`, `stepCircuitSession`)                                                        | picking, running, paused, ending (the 7-minute question), finish, discarding (the discard question), saving, saved, discarded                                                                                                                                                                                                                                                                                                                                          |
| A circuit's history      | `src/pages/Circuit.tsx` (`CircuitHistory`)                                                                                             | reading, unknown (failed or too slow), read; a late read stands in for unknown until one is chosen                                                                                                                                                                                                                                                                                                                                                                     |
| A reminder's delivery    | `src/lib/reminderChoices.ts` (`ReminderDelivery`), and the server's copy (App1 Q26)                                                    | off, local, push: the phone or the server sends it, never both                                                                                                                                                                                                                                                                                                                                                                                                         |
| A week-ahead offer       | `src/components/review/WeekAheadEnding.tsx` (`OfferStatus`)                                                                            | open, busy, done, undoing; one offer under way at a time                                                                                                                                                                                                                                                                                                                                                                                                               |
| Finishing a lift         | `src/lib/liftFinish.ts` (`LiftFinish`), since App1 Q20                                                                                 | logging, review, saving, queued (`sending` when the server has been asked and is slow, not when the phone is offline), synced, needs attention; `src/components/WorkoutSession.tsx` draws `liftFinishView`                                                                                                                                                                                                                                                             |
| Sharing a session        | `src/lib/shareComposer.ts` (`sending`, `sent`), drawn by `ShareSheetBody`                                                              | closed, asking, sending (one answer picked, the others stepped back), sent (ticked, then it closes); a post slow to land closes on "Sharing with …" and settles on the page                                                                                                                                                                                                                                                                                            |
| A shared post, held      | `functions/lib/heldPosts.js` (`heldAudience`, `settleHeldPost`), since the text screening of 29 December 2026                          | held (private, with the audience it asks for), then shown, flagged (the word filter or the size limit; private), withheld (its author may not share; private) or kept (past its author's thirty in 24 hours; private, and they are told); a post taken back while held is gone                                                                                                                                                                                         |
| Something hidden         | `functions/lib/moderationHold.js` (`takenDown`, `putBack`, `canBePutBack`)                                                             | up, held (by the word filter, never shown), hidden (by a moderator, or a hold they kept), then put back for good or, after 30 days or with its writer's account, gone; one record per report, and a hold has its own. For child safety it is `kept` instead (`keptReports.js`): being locked, locked, gone after 13 months                                                                                                                                             |
| Who may moderate         | `src/hooks/useModeratorAccess.ts` (`ModeratorAccess`)                                                                                  | checking, owner, moderator, none, removed (was one while the page was open), unread (no answer, or only the phone's own, that there is no record)                                                                                                                                                                                                                                                                                                                      |
| Checkout                 | `src/lib/checkoutFlow.ts` (`CheckoutState`, `PurchaseOutcome`), since App1 Q20                                                         | idle, sign-in needed, buying, waiting, failed; a purchase comes to bought, redirected, cancelled, pending or failed                                                                                                                                                                                                                                                                                                                                                    |
| Heat on a run            | `src/lib/heatAdjustment.ts` (`HeatLevel`), `src/hooks/useHotDay.ts` (`HotDay`)                                                         | none, hot, extreme; then offered, adjusted or swapped                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Making a segment         | `src/components/run/SegmentMaker.tsx` (`MakerState`)                                                                                   | picking, saving, refused; closed is RunDetail's (`segmentRange` null)                                                                                                                                                                                                                                                                                                                                                                                                  |
| A segment's page         | `src/hooks/useSegment.ts` (`SegmentStatus`, `BoardStatus`)                                                                             | loading, ready, missing, failed; its board loading, ready, failed                                                                                                                                                                                                                                                                                                                                                                                                      |
| An online food search    | `src/lib/offSearch.ts` (`OffSearchAnswer`), held with its words in `src/pages/Food.tsx`                                                | not asked (its row offers the search), searching, then found, none, busy (over the 8 a minute) or failed; other words typed bring back the offer, and an answer to old words is dropped                                                                                                                                                                                                                                                                                |
| A lift's board           | `src/hooks/useLiftBoard.ts` (`LiftBoardStatus`), drawn by `src/components/analytics/LiftBoardSection.tsx`                              | loading, ready, failed; ready with nobody you follow on it is your best and Invite a friend (Run30 call 3)                                                                                                                                                                                                                                                                                                                                                             |
| A sport added, removed   | `src/components/program/AddLiftingFlow.tsx` (`AddLiftingStep`), `src/lib/sportChange.ts`                                               | week, kit, limits, saving (after the saved workouts are read); a removal asked once, saved or refused (`SportRefusal`), the last sport's only once tried                                                                                                                                                                                                                                                                                                               |
| Health-details agreement | `src/components/healthConsent/HealthConsentGate.tsx` (`HealthConsentGateView`), `src/components/healthConsent/HealthConsentRoutes.tsx` | before it, checking (the account read again); then asking, saving (the write waits at most 8 s, then counts as made on the device; a re-read without it says so), declined (Not now: back, Delete my account, Sign out); the app once the account carries the agreement (Priv1)                                                                                                                                                                                        |
| Usage analytics          | `src/lib/analyticsProvider.ts` (`AnalyticsStatus`), `src/lib/usageAnalytics.ts`                                                        | uninitialised, pending, active, before-notice, off, unconfigured, unsupported, error; before-notice until the agreement's analytics line is shown this visit or the account carries the agreement, forgotten on sign-out; off is the device's kept answer at launch, then the account's (Priv1)                                                                                                                                                                        |
| Run kept on the phone    | `src/lib/runResumeStorage.ts` (`runStateAt`, `StoredRun`)                                                                              | under way, paused, finished and waiting for review; under way or paused with no one back within six hours reads as waiting for review (`cutOff`); nothing after seven days                                                                                                                                                                                                                                                                                             |
| The lighter-week offer   | `src/lib/lighterWeekOfferMemory.ts` (`lighterWeekOfferToDraw`, `lighterWeekOfferToKeep`)                                               | the week not read yet (this week's remembered offer drawn in place, or nothing), read with an offer, read with none (forgotten), dismissed (forgotten); a failed read counts as not read                                                                                                                                                                                                                                                                               |

`useSessionDoc` and `useUserProfileData` are the pattern to copy: a read has
four outcomes, and "missing" and "failed" are different ones.

## Not written down (implicit), by risk

Each row: where the state lives, the states it really has, a combination the
code can hold that it should not, and what would make it explicit.

### 1. What runs beside the run phase reducer. Risk: a wrong duration, GPS left on.

- **Where.** `src/pages/Run.tsx`: `autoPaused`, the timer's `isRunning`, GPS
  tracking and hold, `watchPhaseRef`, `finishedRef`, `resumedRef`, `arrival`
  (deciding, starting, done), 26 `useState` and 28 effects around one reducer.
- **Can hold.** The reducer in `active` with the timer stopped; the Watch's
  phase differing from the reducer's (synced by hand at six sites).
- **This pass.** `useRunTimer`'s `pause` and `resume` no longer act twice, so
  a second pause cannot bank the same seconds again whatever the caller does.
- **Since 14 November 2026.** Auto-pause is a pure step over its own state
  (`src/lib/runAutoPause.ts`), fed GPS and, on iOS, the phone's motion
  sensors (`src/lib/runMotionSource.ts`). `autoPaused` is now the rendered
  copy of `AutoPauseState.paused`, held in a ref the step reads; a Resume
  by hand resets both. What it can still hold: `paused` true while the
  reducer is in `paused` (Pause pressed during an auto-pause), which Resume
  clears.
- **Since 15 November 2026 (Run27 (1)).** Start's 3-2-1 is the reducer's
  `countdown`; its seconds and its one Go live in `useStartCountdown`
  (`src/hooks/useStartCountdown.ts`), and Go dispatches the start. What it
  can hold: the reducer in `countdown` with the hook not counting, were a
  Go's dispatch ever lost; the screen would sit on 1, and its tap would do
  nothing.
- **Since 15 November 2026 (Run28 call 1).** With auto-pause off, the
  page keeps what the finish replays auto-pause over (`movingEvidenceRef`:
  the fixes it would have read, the recoveries, and whether the reducer was
  ever `paused`), and the finish takes the moving time from the trace
  (`src/lib/runMovingTime.ts`, `movingTimeOf`); every other run keeps its
  timer. What it can hold: evidence from before a resume after the app
  closed is gone, which the restored trace's hold covers, as such a run
  keeps its timer.
- **Explicit form.** The reducer's own header says its side effects move
  behind it in a follow-up. Candidate A3.

### 2. A queued write. Risk: a record that never syncs.

- **Where.** `src/lib/offlineQueue.ts` (`QueuedWrite`): `durable`, `encoded`,
  `merge`, `failed`, `refused`, optional `workoutCompletion` and `docId`.
- **Can hold.** `refused` without `failed`; `workoutCompletion` without
  `durable`; `durable` without `docId`.
- **This pass.** The queues now also retry when the app comes back to the
  foreground. Before, a flush that failed while the phone stayed online waited
  for the next write, the next sign-in or a tap on the banner. The line at
  the top and its sheet (`SyncLine`, `UnsyncedSheet`) read the states as
  three groups through `unsyncedChanges`: waiting, failed and refused.
  `phoneHolds.ts` reads and sends them with the other four queues (the plan's
  changes, weigh-ins, drinks and posts), so the line counts all five.
- **Explicit form.** A union of entry kinds (best-effort, durable document,
  workout completion) in place of five optional flags.

### 3. Setup's steps. Risk: a stuck last step.

- **Where.** `src/pages/Onboarding.tsx`: `step` (sparse ids shared by five
  tables), `returnToReview`, `saving`, a `pending` ref, six `*Confirmed`
  flags, 49 `useState` in all.
- **Can hold.** A step that is not in the current flow after the activity
  changes; `saving` and the `pending` ref disagreeing.
- **Since 21 November 2026 (Priv1 call 1).** The agreement to store health
  details is step 8 (`HEALTH_CONSENT_STEP`, id `health`), before the first
  body question: after the kit for a lifter, after the run for a runner,
  opening About you, which the limitations (4) joined so no body question
  sits before it. Two more pieces: `healthConsentVersion` (the version
  agreed to, kept in the draft until the plan is saved) and
  `consentDeclined` (Not now's view, which hides the footer and is never
  saved). A draft saved past the step without the agreement opens on it
  and goes on through the steps after it. What it can hold:
  `consentDeclined` with the agreement already given, for a moment, since
  Not now clears the version in the same tap; the plan is saved only with
  the version present (`answersValid`, and `completeOnboarding` refuses
  without it).
- **Since 22 November 2026 (A6).** Setup runs signed out too, at `/setup`,
  its draft under the phone's own key until an account exists. Three more
  pieces: `saveView` (Save your plan in the review's place, never saved, so
  a setup opened again shows the review and asks the email question
  afresh), `setupSave` (the mark a sign-in from Save your plan leaves,
  `src/lib/setupSave.ts`, read once as setup is drawn under the new
  account) and `autoBuildRef` (the build that mark starts, once the name
  has been read). What it can hold: the mark with no answers waiting, when
  the draft could not be kept; setup then starts from its first question
  and the mark lapses within the hour. `handleFinish` reads the account
  from the server before it writes, so a plan made elsewhere is kept,
  unless this open of the app already asked for the plan
  (`setupSentThisVisitFor`), when Try again sends it again.
  `completeOnboarding` refuses an account with a plan (`already-exists`):
  after a call from this open of the app that is the plan that call built,
  its answer lost, and setup carries on; otherwise the plan is kept. Answers
  picked up cold, not in this open of the app, drop their agreement to
  store health details and ask for it again (`agreementAskedAgain`; at the
  review, I agree returns there), and so does setup left open two days
  after I agree or two hours in the background
  (`onSignedOutAgreementLapsed`), from the step it is on. They last two
  days, and go on sign-out and when any account appears without the mark
  (`accountAppeared`).
- **Since 24 December 2026.** The name is asked on the numbers step, first,
  and that step waits for it. `nameAsked` (the missing name has been said) and
  `nameWanted` (a ref: the review sent the person back, so the field takes
  focus once) belong to it. What it can hold: a draft at the review with no
  name, saved before then or left by an Apple account whose name has not
  landed; Start my plan and Continue go back to the field.
  The race or the ongoing plan is step 10 (`RUN_PLAN_STEP`, id `run_plan`),
  straight after the running step (3) and in the flow only while one of them
  is chosen (`runPlanAhead`), which cannot change on step 10 itself. An edit
  of the running answer from the review passes through both.
- **Explicit form.** One reducer over `OnboardingDraft` and a pure module for
  validity and the payload. Candidate A4.

### 4. A food scan. Risk: a stale verdict or a meal logged twice.

- **Where.** `src/components/FoodAnalyzer.tsx` (about 14 flags: `scanLocked`,
  `scanFailure`, `capturedBase64`, `barcodeLoading`, `barcodeError`,
  `saving`, `saved`, a pending-save confirmation) with
  `src/hooks/useFoodAnalysis.ts` and `src/components/FoodCameraModal.tsx`.
- **States.** Camera open, captured, analysing, result being edited,
  confirming a warning, saving, saved, failed (by kind), barcode looking up,
  barcode not found, or known with no nutrition listed (never offered to log).
- **Can hold.** `saving` and `saved` both true; a barcode error beside a
  barcode result.
- **Explicit form.** One `ScanStage` union held by a reducer; the flags become
  fields of the stage that needs them.

### 5. Email verification. Risk: low.

- **Where.** `src/hooks/useEmailVerificationGate.ts`: each caller holds its own
  `check`, beside `user.emailVerified` (changed in place by `reload`) and the
  token's claim.
- **Explicit form.** One shared store for the check, as `awaitingVerification`
  already is for the count.

### 6. The programme's readiness. Risk: a corrupted plan (it has happened).

- **Where.** `src/features/program/useProgram.ts`: `loading`, `mirrorReady`,
  `loadFailed` projected to `readiness`, and a `programState` that is
  normalised after a load and raw after a mirror tick with no type telling
  them apart.
- **Explicit form.** A read model exposing `stored` and `view` from one
  subscription. Candidate A6.

### 7. Crowded screens. Risk: low; they are slow to change safely.

`src/pages/Food.tsx` (40 `useState`, 15 of them booleans),
`src/components/social/CirclesSection.tsx` (30 and 15),
`src/pages/Program.tsx` (10 and 5, since its day's session moved to
`src/components/program/LiftSessionView.tsx`, 7 and 3, and
`src/features/program/useLiftSession.ts`, 5 and 1, in TrainWk1 step 3),
`src/components/social/ActivityCard.tsx` (13 and 7). Mostly independent open-or-closed flags for sheets, not one
machine. ADR-0001 holds: do not split a page for its length. Where two flags
can never both be true (two sheets over one screen), one union of "which sheet
is open" removes the combination.

### 8. Focus after a change of page. Risk: low.

- **Where.** `src/components/RouteFocus.tsx`: waiting for a heading, on the
  heading with the row still to come (a page gone back to), given, or done
  (the person has touched something, or 10 seconds have gone), held as
  `given`, `row` and `owed`.
- **What holds it.** Only a page's own effect moves it on, and any touch or
  key ends it; `RouteFocus.test.tsx` goes through each.

## What this pass changed

- **Your own profile at boot** was implicit and is now explicit. `profile ===
null` used to mean both "this account has no profile yet" and "the profile
  could not be read", and the second sent a signed-in person with weeks of
  training to setup, where finishing it replaces their programme
  (`completeOnboarding` sets `programState/current`). A failed read now keeps
  the copy the device already has, or shows a retry screen when it has none.
- **The run timer** refuses a second pause and a resume while running.
- **Queued writes** retry on return to the foreground.

## What Priv1 call 1 changed (21 November 2026)

- **A new gate between setup and the app.** `src/App.tsx` routes a signed-in
  account four ways: a pending deletion, `ProfileUnavailable` (`failed`),
  setup (no finished profile), and now, for a finished profile with no
  current `healthDataConsent` (`src/lib/healthConsent.ts`), the agreement's
  own routes before the app. Those read the account once more before
  asking, so a device holding a copy from before the person agreed on
  another device shows a spinner, not the question, and Account (with
  Delete account) is the one other page they reach. It is not a
  `ProfileLoad` state: the profile is `ready`, and the gate reads a field
  of it.

## What A6 changed (22 November 2026)

- **Setup before the account.** A signed-out person can now be in setup:
  `src/App.tsx`'s signed-out routes add `/setup`, which draws `Onboarding`
  with no account, its answers kept under the phone's own key
  (`saveSignedOutDraft`). The review's button opens Save your plan, where
  Apple, Google or email makes the account; a sign-in from there leaves a
  mark (`src/lib/setupSave.ts`), and the signed-in routes, unchanged in
  shape, draw setup again under the new account, which takes the answers
  (`adoptSignedOutDraft`) and builds the plan. A pending deletion,
  `ProfileUnavailable` and the agreement's gate stand as they were for a
  signed-in account.
- **An existing plan is never replaced.** Three places see it: the app
  (`AppRoutes`), when the account's profile already carries
  `onboardingComplete`; `handleFinish`, which reads the account from the
  server before writing, for a device whose copy is older; and
  `completeOnboarding`, which refuses in its transaction an account with
  `onboardingComplete`, for two phones at once. Each drops the answers and
  says so on Home (`KEPT_PLAN_NOTICE`). A programme stored without
  `onboardingComplete` is not a plan to keep: setup rebuilds it and sets
  the flag, so the account leaves setup. A refusal from the server is
  "kept" unless this open of the app sent setup and its answer is unknown
  (`setupSentThisVisitFor`); a refusal that wrote nothing
  (`refusedBeforeWriting`) does not count as sent.
- **The trial offer.** Once the plan is built, setup goes to
  `/trial-offer` (`src/pages/TrialOffer.tsx`) for an account that can take
  a trial, before Home; every way off it goes Home, a purchase through
  `CheckoutState` as before.

## What App1 Q20 changed (13 November 2026)

The grill's Q20 fixed the two riskiest flows first. Both were rows here, the
lift's finish first and checkout sixth, and both are now in the table above.

- **Finishing a lift.** `src/components/WorkoutSession.tsx` held six pieces:
  `sessionComplete`, `completing`, `saved`, `saveStatus`, `completionPending`
  as a ref and as state, and `savedWorkoutId`. They are one `LiftFinish`
  now, moved only by `liftFinishTransition`, and the screen reads what it
  draws from `liftFinishView`. The handlers read the same value through a
  ref that the one writer keeps level, so the two copies cannot disagree.
  The combination was reachable: a session reopened with its save pending
  reads the server while the person taps Retry sync; the read found the
  workout and marked it saved, while the retry still showed "Saving
  workout…" under Done; the retry then failed and marked it "needs
  attention" under Done, with no retry offered and an error toast. A
  server acknowledgement now wins over anything after it, and the toast is
  said only when the session does need attention
  (`WorkoutSessionCompletion.test.tsx`, "App1 Q20"). One more change: a
  save whose answer came back to another account (the account changed
  under it) now waits on Retry sync instead of on "Not saved yet" with
  editing locked; the screen is going as the account changes either way.
- **Checkout.** A purchase came back as four flags and the paywall held
  three more. `purchase()` (`src/lib/purchaseProvider.ts`) now returns one
  `PurchaseOutcome` and `rcPurchase` (`src/lib/revenuecat.ts`) one
  `RcPurchaseOutcome`, so a purchase the store has is `bought` or
  `pending` and cannot also be `failed`; `src/hooks/useProCheckout.ts`
  holds one `CheckoutState`, moved by `checkoutTransition`, which also
  makes it one purchase at a time however fast the taps, and the sign-in
  message can no longer stand beside a purchase's note. The identity check
  is in `rcPurchase`: before the sheet opens it reads RevenueCat's App User
  ID and logs it in as the account when it is anyone else, and when that
  fails the purchase comes back `failed` ("Couldn’t start checkout. Try
  again.") and the sheet never opens. RevenueCat's set-up is shared while
  under way, so the identity hook and a purchase never set it up twice.
  A purchase is `pending` for one of three reasons: an approval, an
  entitlement not on yet, or Pro that RevenueCat keeps with another Tropos
  account (its codes 7 and 13). The last comes after Apple's sheet, so the
  person may have paid: it is never `failed`, and it says which account
  has their Pro. A restore told the same (`heldElsewhere`) puts the sentence
  in the same place, not in a toast that goes before it can be copied.
- **Still flags.** A restore and Manage subscription keep their
  `PurchaseResult`; `src/hooks/useRevenueCatIdentity.ts` keeps its ref and
  timed retries, which a purchase no longer depends on.
