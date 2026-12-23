# The coaches' recordings

Two voices say the run, circuit and workout cues: `bright` (shown as Lottie) and
`warm` (shown as Adam). `src/lib/coachVoice.ts` holds their names and what
is said about them, and a third choice is the phone's own voice.

Each coach is one sound file with every sentence end to end (`<id>.mp3`)
and an index of the clips in it, in order, by their length in bytes
(`<id>.json`). `src/lib/coachLines.ts` turns a cue into clips and
`src/lib/coachPlayer.ts` plays them: on the iPhone out of the file in the
app, so they play with the screen locked, and on the web out of one fetch.
A cue with any sentence missing is said whole by the phone's voice.

Guided runs (`src/lib/coachedRun.ts`) are a file of their own beside each
coach, `<id>-runs.mp3` and `<id>-runs.json`, with one clip a line however
many sentences it has. Both coaches have recorded all three. A new run is
read by the phone's voice until it is recorded, and the list says so.

## When a cue's words change

`scripts/voice/coachScript.test.ts` fails and names every cue with no
recording. The script is read out of the code
(`scripts/voice/coachScript.ts`), so there is no list to edit: record the
new sentences for both coaches and pack them. Clips not in `out/` are kept
from the pack already here.

```bash
npx tsx --tsconfig tsconfig.app.json scripts/voice/list.ts > list.json
python3 scripts/voice/record.py list.json out/bright ptxpFJLWmX9O3Ffk7bIj "The new sentence."
python3 scripts/voice/record.py list.json out/warm DEFpwxCUkrj3WAbTDRTZ "The new sentence."
python3 scripts/voice/pack.py list.json out/bright src/assets/coach/bright
python3 scripts/voice/pack.py list.json out/warm src/assets/coach/warm
```

A guided run is recorded by its id, and is packed with every other run
recorded so far, so name those too:

```bash
npx tsx --tsconfig tsconfig.app.json scripts/voice/list.ts gentle-start easy-half-hour steady-push new-run > runs.json
python3 scripts/voice/record.py runs.json out/bright-runs ptxpFJLWmX9O3Ffk7bIj
python3 scripts/voice/pack.py runs.json out/bright-runs src/assets/coach/bright-runs
```

Then add its id to the recorded ones in `coachedRun.test.ts`.

Listen to each one before it ships. A speech-to-text pass finds the bad ones
in a long list; give it no hint of the words, or it hears the hint ("eighteen"
came back as "eighty"). A bad take is recorded again with
another `SEED` after its file in `out/` is deleted. Figures are read out as
words (`scripts/voice/spokenForm.ts`): "5:04" is "five oh four".

## Where they come from

Made with ElevenLabs on 22 and 23 December 2026, model `eleven_v4_turbo`,
on a paid Starter plan. Both are voices from its library: "Lottie - Young
British Narrator" (`ptxpFJLWmX9O3Ffk7bIj`) and "Adam Stone - Warm, Upbeat &
Confident" (`DEFpwxCUkrj3WAbTDRTZ`). The owner chose them from a shortlist.

- **The licence.** What is generated on a paid plan may be used
  commercially, and still may be once the plan ends
  ([help centre](https://elevenlabs.io/docs/help-center/account/general/what-happens-to-my-content-after-my-subscription-ends)).
  A library voice withdrawn later does not take back what was made with it
  ([voice library addendum](https://elevenlabs.io/vla)). Read on 22 December 2026.
- **They are said to be AI voices**, in the question before a first session
  and in Settings. Keep that line with any new coach.
- **The app sends nothing to ElevenLabs.** The recordings ship inside it.

## Why this size

About 20 MB a coach, 80 minutes of speech each: 2,100 clips for runs and
circuits, 550 for workouts (the exercises, the weights a gym's plates and
stacks make, the reps, and the numbers to 30). At 32 kbps the voices score
3.8 out of 4.6 against their originals (PESQ, 32 clips); at 24 kbps they
drop to 3.1, and the saving is 4 MB.

A guided run adds about a quarter of a megabyte a coach. The three, under
three minutes of speech, are 0.66 MB for Lottie and 0.70 MB for Adam, so they
ship in the app, where they play offline. Twenty would be 10 MB, and worth
fetching instead.
