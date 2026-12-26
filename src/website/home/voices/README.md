# The two clips on Tuesday

`lottie.mp3` and `adam.mp3` are cut from the app's own recordings
(`src/assets/coach/bright.mp3` and `warm.mp3`, whose README holds the
licence): "Rep 1 of 3." and "Settle in, don't over-cook it.", the cue the
app says as the first 2 km repetition starts. The two sentences are the
bytes `<id>.json` gives for them, joined with a short silence. `peaks.json`
is each clip's loudness in 44 steps, for the line drawn under its words.

`homeWeek.test.tsx` holds the words on the page to the cue the plan prints
(`data/week.ts`), so a changed cue asks for new clips here. They are drawn
only once `voices` is proven on a phone (`src/website/claims.ts`).
