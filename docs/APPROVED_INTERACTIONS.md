# Tropos interaction decisions

The sections below record approved designs. They are acceptance criteria for the relevant features. A design entry alone does not establish that a feature has shipped.

## Implementation status

The review branch includes the interactions below. The original Food layout stays in place. Direct run starts still take one tap. The cue preview is on the setup and launch screens. The return sheet offers a choice when today has a different eligible planned run.

Feed bookmarks store activity IDs per account on this device. Reply drafts last for the current app visit. Release the updated comment callable alongside the client for parent validation, retry protection and links to individual comments. Older notifications without comment IDs still use the post.

In Progress → Bests → Running bests, verified outdoor 1K, 5K and 10K records can be saved as a local photo or stats print. The image has no embedded source photo metadata. It does not create a public post.

Before release, verify Live Activities, spoken rest and interval cues, photo selection, the share sheet, camera permissions and haptics on a physical iPhone. Check the timer again after locking the phone, pausing and reopening from an expired rest.

## Welcome and first week

- **Build my week** opens setup before account creation. A saved draft offers Continue setup. Sign in, invitations and legal links stay available.
- Ask the sport and any lifting goal on one screen. Keep explicit preferences through edits and reloads. A draft saved on the former lifting goal step reopens on the combined question.
- Show a suggested hybrid week with the real scheduler. Changing the lift count, duration or runs updates the draft. A suggested run count still needs a running level and plan choice. Keep race preparation, starter, ongoing and log-only options.
- Ask for health data agreement before limitations or body details. Respect expiry, refusal and draft deletion. The review opens the first scheduled session. Edit week takes the person back to their schedule. Save my plan opens the account step, with no account created by previewing.
- During setup, Next moves through the visible body fields in the chosen units. Done dismisses the keyboard. Only Continue advances the step. Keep the focused field and action visible as the keyboard changes height.

## Returning to a page

- When someone presses a Settings link or focuses it with the keyboard, start loading that section. Opening the page still takes a tap or Enter.
- Keep each account’s place on each tab. If the list is still loading on return, follow its height for up to two seconds. A tap, swipe, wheel or key takes over immediately. Training history keeps its own row-based position.

## Home photography and launch

The rounded mark lands beside the Home date as soon as the training card is ready. Diary loading can finish separately. Keep the short fade when Reduce Motion is on.

Use the 19 [daylight partners](../src/assets/home/daylight/sources.json) on light Home. A single session chooses one photo slot. That same slot determines its dark and light treatments. Leave dark Home, Train, and recap photography intact. If a light photo fails, return the photo, text, header and clock to their dark-photo treatment together.

A corrected or deleted session loses any highlight that no longer applies. A run saved without counting leaves the offer to recover a streak available. A counted session today clears the offer.

## Lifting

| Study              | Agreed behaviour                                                                                                                                         | Check                                                                                                                            |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 26 · Between sets  | Keep the compact timer with Skip rest and Undo set. Expand to the segmented dial with pause, ±15 seconds, the saved set, next exercise, weight and reps. | Closing the dial preserves the deadline. Skip ends rest and keeps the set. Undo reverses that set.                               |
| 28 · Correct a set | Edit weight and reps on the original logged set while rest continues.                                                                                    | Preserve the set count and next exercise. A failed save keeps the draft. If rest ends, show Ready without dismissing the editor. |
| 29 · Supersets     | Keep both exercises and loads visible. Advance through the pair and rest according to the plan.                                                          | A failed second log leaves the first checked. Undo returns to the correct movement and round.                                    |
| 30 · Lock Screen   | Use the same rest deadline and pause state in the app and Live Activity. Respect private display settings.                                               | Verify on iPhone that opening an expired timer returns to the right set and ending a session clears its activity.                |

## Running and plan changes

| Study                  | Agreed behaviour                                                                                                                        | Check                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 31 · Cue preview       | Play the recovery cue and show its transcript with a Stop action before the run.                                                        | Preview leaves the voice choice, GPS permission and tracking state unchanged.                          |
| 32 · Intervals         | Use one clock for the spoken cue, curved track marker, phase and remaining time. Keep elapsed time, pace, distance and controls steady. | Respect mute, prevent duplicate cues on resume and avoid inventing pace while samples catch up.        |
| 33 · Effort review     | A chosen effort stays selected after release. Show its times, distance and pace.                                                        | Keep missing splits in order. Compare only reliable efforts of equal length.                           |
| 34 · Shorter lift      | Preview available durations and the resulting working sets before committing to today.                                                  | Keep logged work, warm-up, rest and the next occurrence intact.                                        |
| 35 · Move once         | Show the original date, destination and every other session on that date. Recheck the schedule before saving or undoing.                | Preserve the original on failure. Undo moves only the selected item. Weekly recurrence stays separate. |
| 36 · Return to running | After history confirms eligibility, offer the planned run and an easier timed option.                                                   | Closing makes no change. A selection affects today only. Keep the usual outdoor start and GPS checks.  |

## Food and water

Keep the original Food page, including its dial, date strip, three macros, inline composer, joint meal and training log, water shortcuts and tabs.

- **37 · Barcode portion.** Keep the label reference separate from the serving. If the serving is unknown, wait for a valid amount. Support direct entry as well as presets and the ruler. Scale from unrounded values.
- **38 · Copy meal.** Start with no items selected. Show both dates and preview only the chosen items. Create new entries at the destination. Undo removes just those copies.
- **39 · Drink history.** Link each layer of the glass to its own row and entry ID. Keep every drink available in the list. Four-second Undo restores the original entry on the correct date, even if another drink has the same time and amount.

## Social

- **40 · Together and Feed.** A race can use the documented destination. A member post uses photos the author attached. With no photo, show figures or a permitted, privacy-filtered route. Never infer where someone ran from a goal or insert a Home image into their post.
- **41 · Replies.** Open the specific comment when available. Preserve the reply target and draft through a failed send and reopening the sheet. Respect photo withdrawals, deleted comments and access changes.
- **42 · Share your best.** Use the same 4:5 framing for preview and export. Offer a participant-selected photo and a stats-only option. Keep source location metadata out of the export. Explain that a saved image is outside the post's audience controls.
- **44 · Monthly mileage.** Show the server-confirmed total and tier independently of position in the standings. Before the first award, show the bronze target. Tapping the medal opens all three tiers. Viewing a locked award leaves the earned one unchanged. Show Run history because the board has no verified count of qualifying runs. When a result crosses a threshold, turn the face on the live board once. Opening a trophy or another profile never replays the upgrade.
- **A Circle’s week.** One hand cheers one member, once a day, for training that day or for asking for a push; given, it fills with a tick, as props do. A cheer carries the giver’s name, in the Circle’s Recent and in the notice (“Maya cheered you on”), which opens Together. (Was the weekly focus, with an anonymous cheer, until 1 January 2027.)
- **Shared activities.** Give props uses the open hand. Count each giver once per post. Keep the named giver and accessible post context in the inbox. Reserve Back for navigation.

Keep all actions usable with larger text, at least 44-pixel touch targets and reduced motion. Announce changes without relying on colour or animation.

## Restoration after build 39

For the detailed decisions on the 23 original screens, use [the design log](DESIGN_DECISIONS.md#14be-home-has-a-word-for-the-person-and-the-week-is-told-full-screen-owner-26-december-2026) and the preceding sections. The following additions restore the selected interactions on top of those decisions.

- **Between sets** follows the middle 26 v2 study. Tap the compact clock to expand. Pause at 1:08 of 1:30, return to Sets, then reopen. The number and all 68 lit marks must still agree. At zero the ring empties, the middle button restarts and View next set preserves the log. The compact button becomes Reset rest. Tap the digits for presets or Undo, and the saved row to correct the set. The Lock Screen uses the system countdown in a static rim. Check the paused and expired states, hidden details and return on a real phone.
- **Shorter lift** keeps the same drawings and rows when switching from the full duration. The working set marks shrink in place. Confirming a shorter duration applies only to the current workout.
- **Rest day** opens Take a minute. The four scenes live in the breathing guide. Changing scenery pauses it. Ending or completing a breath cycle never records training.
- **Measurements** are separate from weight readings. Progress → Body lets someone compare two dates, edit a reading or delete it. The illustration marks the measurement sites without estimating the person's proportions. A write needs the signed-in owner, current health consent, agreement to save measurements and an online transaction. A stale revision cannot overwrite a newer reading. Existing owner-only progress check-in rules cover these records.
- **First week** keeps the earned medal and review covers tied to the saved sessions. The streak explanation, the easier option under the session and the single compact Home message follow the later Home decision. A second coaching observation stays deferred.
- **Race ticket** uses the event place on Social. The countdown follows the selected day. The Discussion tab preserves existing posts, links and access rules. No event photograph substitutes for a member's own image.
- **Food** retains its original layout. The portion ruler, copy preview and water glass use the revised timing. A meal image in the copy sheet comes from the device if available.
- **Setup** keeps the chapter rail and shows where the person is in their current path. When the schedule changes, the week preview announces the affected days.

### Bundle review

The extra code in TrendWeight keeps the cursor on a calendar date, including across gaps. The race ticket and its controls share useRaceCohort. WeeklyReview aligns covers to each saved session as the reader moves. BodyMeasurements and FirstLiftMedal have separate entries in the size baseline. The total limit, growth tolerance and startup preloads are unchanged.
