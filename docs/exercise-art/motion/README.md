# A lift in motion: Home's hero and the form guide

Home's session hero plays its picture as a flipbook: the runner running on
the spot, or the day's lead lift doing one rep. It plays about five seconds
when Home opens, then rests on its first frame (`HERO_MOTION_SECONDS`,
DESIGN_GUIDE §14h: Home's water glass is already the screen's one loop),
and never moves under Reduce Motion. Code: `src/components/home/HeroMotion.tsx`,
`src/lib/heroMotion.ts`; the registry `src/lib/heroMotion.data.ts` is
generated, never edited by hand.

**The form guide plays them too (23 December 2026).** A lift with a clip
does its rep there on a loop, about 3.5 seconds long, instead of stepping
through six drawings: `src/hooks/useFormClip.ts` in `ExerciseFormFrames.tsx`.
The six drawings stay what the steps' words are about, so the guide rests on
them: Previous, Next, the arrow keys and a tapped step end on the drawing,
and a drag moves through every frame between. Under Reduce Motion, or when
the clip does not load, the guide is as it was.

**As a video since 24 December 2026.** A lift made since then ships as a
small H.264 video, `public/form-art/clips/<id>.mp4`
(`src/hooks/useClipVideo.ts`): 71 frames a rep at 20 a second where a
flipbook has 34 at 10, in about 195 KB where one is 646 KB. The first 23
kept their flipbooks until 31 December (below), because the clips they were cut
from were not kept.
What a video needs that a flipbook does not:

- **It is drawn on the stage's own colour** (`FORM_CLIP_STAGE`), not on
  black, because iOS does not promise to blend a video into what is under
  it. Change `--stage` and every video has to be made again; a test says so.
- **No sound track,** or opening a guide would stop the person's music.
- **A key frame every 6,** so a drag lands on any frame at once.
- **A phone may refuse to play it.** An iPhone in Low Power Mode does. The
  guide then steps through its drawings, and moves again from the first tap.

`src/lib/formMotion.data.ts` says where a clip sits over its drawings and
which frame shows each step. It is generated, after a clip is made or a set
redrawn:

```
npx tsx scripts/art/form-motion.ts --review fit.png
```

Look at the review picture before committing: each row is a lift's six
drawings, the frame picked for each, and the two over each other. Where the
script cannot find a step's frame, a rope as thin as a hair or arms that take
another way between two drawings, the frames read by eye go in `BEATS_BY_EYE`
there. Five lifts have a video for the guide beside a flipbook that shows
something else: the deadlift's flipbook is from the front and its guide from
behind; the trap bar deadlift's shows the bar as it was before 24 December
2026; and the barbell row's, the Romanian deadlift's and the inverted row's
show the hands before they were
[redrawn](../releases/2026-12-25-six-hands/README.md). Home and the Lock
Screen's poses still use those flipbooks.

The script takes the round's first frame for the card's drawing. A clip that
starts at the other end (the goblet box squat stands up in its first drawing
and its card sits on the bench) goes in as `--up` instead of `--down`.

**When a set is redrawn, recoloured or put in another order,** its clip
still shows the old drawing. Take its clip out (the video, its `clip.json`,
and its line in the data the script writes) until one is made from the new
drawings.

On 24 December 2026 every drawing took the library's one look (see
[the checkpoint](../README.md)), and the flipbooks were recoloured to match,
frame by frame, rather than made again: same movement, same frames, new
purples.

## Which lifts Home needs

Every exercise `sessionLeadIndex` can pick for a generated plan. A sweep of
`freshLiftWeek` over every setup answer (1 to 6 lift days, five goals, three
levels, four session lengths, three kits, barbell at home, all 32 injury
combinations: 57,600 builds, 2026-11-10) finds 24, and every one has a
flipbook: the six compound primaries (bench press, overhead press, barbell
row, pull-ups, squat, deadlift) and 18 that kit and injury swaps put first
(bulgarian-split, incline-db-press, trap-bar-deadlift,
chest-supported-db-row, db-rdl, glute-bridge, db-bench,
chest-press-machine, inverted-row, landmine-press, db-shoulder-press,
goblet-squat, db-row, shoulder-press-machine, romanian-deadlift,
hip-thrust, arnold-press, kettlebell-swing). Re-run the sweep when
templates, swaps or the lead rule change. A lead with no flipbook shows its
still, as before.

**The deadlift's flipbook is drawn from the front (2026-11-12).** Its card
was redrawn from the front that day at the owner's request (the form guide
keeps its frames from behind), so its flipbook was made again from the
front drawings instead of form frames: the card's drawing to the front
lockout and back, 9:16, 3 s each, as in "How one is made":
`docs/exercise-art/pilots/redraw-20261112/deadlift-front/start.png` and
`lockout.png` (`docs/exercise-art/sources/deadlift/2026-11-12/build.py`).
For a few hours it had none: the first video call answered 402 until the
Gemini project's prepaid credits were topped up.

A day with no compound primary is pictured by its first compound movement
before an isolation (owner, 2026-11-10: a primary mover leads). The
straight-arm pulldown led 640 of the builds that way, a beginner's home
pull day, and the chest-supported row beside it leads them now; the
pulldown leads none.

## How one is made

1. **Two halves between reviewed form frames.** Never let the model choose
   where a rep ends: the first attempt's deadlift did not lock out, its row
   never straightened the arms and its bench bar stopped above the chest.
   Pair the card frame (`source` in `formArtCutouts.data.ts`) with the frame
   at the other end of the rep (the form set frame least like the card;
   check it is the lockout or full stretch), then make card → other end and
   other end → card, 3 s each:

   ```
   GEMINI_API_KEY=… python3 scripts/art/gemini-video.py --out down.mp4 \
     --frame <card>.webp --last <other>.webp --aspect 9:16 --duration 3 --prompt "…"
   ```

   **One half is enough for a rep that goes there and back the same way**
   (25 December 2026). `form-clip.ts` given only `--down` or only `--up`
   plays it backwards for the other half: the ends meet exactly, and it is
   half the price. Batch 3's best halves were used this way wherever the
   other half was wrong. Check that the half starts on its drawing as well as
   ending on it: a clip tends to miss its first picture, not its last, and
   the sentence about it in `style` is what fixes that.

   Use 9:16 for anything that rises (squats, deadlifts, presses from the
   shoulders, pull-ups), so the figure has headroom; 16:9 otherwise.

2. **Pack it.** For a form guide, as a video:

   ```
   npx tsx scripts/art/form-clip.ts --id <exercise-id> --down down.mp4 --up up.mp4
   npx tsx scripts/art/form-motion.ts --review fit.png
   ```

   For a lift that can lead a day (above), also as a flipbook, which the
   sign-in screen plays and the Lock Screen's poses are cut from:

   ```
   npx tsx scripts/art/hero-motion.ts --clip down.mp4 --then up.mp4 \
     --id <exercise-id> --still form-art/<exercise-id>.webp \
     --fps 6 --play-fps 12 --from 0 --to=-1 --preview preview.mp4
   ```

   That keys every frame like the stills (`keying.ts`), sets them in one box,
   writes `public/form-art/motion/<id>.webp` and this folder's
   `<id>/frames.json`, and regenerates the registry. `--highlight running`
   recolours a runner to coral. `--to` needs `=` for a negative value.

3. **Check each rep by eye** at both ends before committing: lockout, full
   extension, the bar to the chest. Send the owner the preview.

## The rest of the form guides

**In batches (owner, 24 December 2026).** The drawings were agreed and
redrawn in one style first. Since then clips are made a batch at a time:
the owner looks at each batch moving before the next one is paid for.

| Batch                | Lifts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Takes                             | Cost   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | ------ |
| 1, 24 December 2026  | Barbell Curl, Lateral Raise, Leg Press, Seated Cable Row, Front Squat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 10, none redone                   | $2.10  |
| 2, 24 December 2026  | EZ Bar Curl, Preacher Curl, Concentration Curl, Cross-Body Hammer Curl, Overhead Extension, Skull Crushers, Close-Grip Bench, Incline Bench, Smith Shoulder Press, Barbell Upright Row                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 27, seven redone                  | $5.67  |
| 3, 25 December 2026  | Cable Lateral Raise, Smith Machine Squat, Barbell Floor Press, Dumbbell Flyes, Cable Crossover, Machine Chest Fly, Spider Curl, Tricep Kickback, Reverse Flyes, Sumo Deadlift, Zercher Squat, Landmine Squat, Seated Leg Curl                                                                                                                                                                                                                                                                                                                                                                                                                                | 40, twelve redone or refused      | $8.40  |
| 4, 26 December 2026  | Barbell Row, Romanian Deadlift, Inverted Row, Skull Crushers, Decline Dumbbell Press, Pendlay Row, Lat Pulldown, Single-Arm Lat Pulldown, Meadows Row, Rack Pull, Face Pulls, Cable Fly, Smith Machine Bench, Decline Bench, JM Press, Dumbbell Curl, Hammer Curl, Incline Dumbbell Curl, Cable Curl, Bayesian Cable Curl, Reverse Barbell Curl, Rope Pushdown, Single-Arm Pushdown, Overhead Cable Extension, Front Raise, Dumbbell Shrugs, Barbell Shrug, Rear Delt Machine Fly (also Reverse Pec Deck), Goblet Box Squat, Hack Squat, Leg Extension, Hip Abduction, Hip Adduction, Standing Calf Raise (also Calf Raise), Seated Calf Raise, Pallof Press | 40, two redone, two refused       | $8.40  |
| 5, 27 December 2026  | Push-Ups, Bodyweight Squat, Chin-Ups, Dips, Tricep Dips, Lunges, Leg Raise, Crunches, Ab Wheel, Bench Dips, Diamond Push-Ups, Weighted Push-Ups, Cable Crunch, Thrusters                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 16, two redone                    | $3.36  |
| 6, 27 December 2026  | Weighted Chest Dip, Decline Sit-Up, Bodyweight Lunge, Pike Push-Up, Handstand Push-Ups, Barbell Step-Ups, Rowing Machine, Cable Woodchopper, Pistol Squat, Single-Leg Calf Raise, Russian Twist, Ski Erg, Toe Touches, Sissy Squat, Nordic Hamstring Curl, Glute-Ham Raise, Lu Raise, Dragon Flag, Cable Glute Kickback                                                                                                                                                                                                                                                                                                                                      | 20, one redone                    | $4.20  |
| 7, 28 December 2026  | Mountain Climbers, Treadmill, Incline Treadmill Walk, Bike, StairMaster, Battle Ropes, Farmer's Carry, Dead Bug, Cuban Press, Clean and Press                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 24, two redone                    | $5.04  |
| 8, 29 December 2026  | Deadlift, Trap Bar Deadlift, Burpees, Walking Dumbbell Lunges, Box Jumps, Jump Rope, Spin Bike, Turkish Get-Up, Man Maker, Swimming                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 60, for these and three held back | $12.60 |
| 9, 30 December 2026  | Muscle-Ups, Bicycle Crunch, Zottman Curl, Elliptical, Assault Bike, Pec Deck, Reverse-Grip Cable Pushdown                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 29, and three refused             | $6.09  |
| 10, 30 December 2026 | Straight-Arm Pulldown, T-Bar Row, Donkey Calf Raise                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 5, two redone, and one in code    | $1.05  |
| 11, 30 December 2026 | Sled Push/Pull                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 5, none redone, joined in code    | $1.05  |
| 12, 31 December 2026 | Plank, Side Plank, Weighted Plank, L-Sit, Superman Hold                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | none, drawn in code               | $0     |
| 13, 31 December 2026 | Plank, L-Sit, Superman Hold: getting into the hold                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 3, none redone, joined in code    | $0.63  |

What batch 2's redone takes had wrong, none of it caught by the script's
own check: two came back zoomed in a little, a skull crusher dipped before
it rose, a close-grip bench paused half way, one had a smear on the elbow,
and one a shadow that was not in the drawing. The incline bench darkens the
light purple as the arm folds in every take, so its two clips were evened
out before packing: the two shades mean main and helping, and nothing else.

What batch 3's had wrong: a cable crossover went past the open position
and dropped back, a kickback let the elbow fall, a chest fly shaded the blank
face almost into features, and the dumbbell and reverse flies threw a grey
shadow across the hips and the calf. The shadows were lifted back to the
body's white and a stray yellow knob on the leg curl turned grey before
packing. The Pendlay row's arm was purple in one drawing and white in the
other, so its colour washed in and out: that was the drawing, and it is
[corrected](../releases/2026-12-25-row-arm/README.md). The decline
dumbbell press and the Pendlay row were made and then taken out: one hand was
wrong in the drawings of each ([press](../releases/2026-12-25-decline-hand/README.md),
[row](../releases/2026-12-25-pendlay-hand/README.md)). The skull crushers of
batch 2 came out for the same reason
([drawings](../releases/2026-12-25-six-hands/README.md)); batch 4 has all
three from the new drawings. The donkey calf raise stayed on its drawings then:
the safety filter refused it four times, in two wordings.

Batch 4 is one half a lift, played both ways. The hack squat began half way
up and the rear delt machine's weights stayed in the air, so each was made
again from the other end of the rep, where the clip starts on its drawing.
The Romanian deadlift dipped below its first drawing before it rose: it is
one dip now, its round cut to start part way up. The Smith machine's bar
threw a grey band across the blank face, and the front raise's dumbbells
threw shadows on the hips and legs; both are the body's white again. The
T-bar row was refused twice, once each way.

Batch 5 is one half a lift too. The lunge stepped with both feet and the
cable crunch began off its drawing, so each was made again from the other
end. The crunch began higher than its drawing: only the part from there down
is kept, each frame of it written twice.

Batch 6's step-up lifted the front foot off the box near the top, so it was
made again from the other end. The handstand's wall had chips along its edge,
in the video because they were in three drawings: both are
[whole](../releases/2026-12-27-handstand-wall/README.md) now. The Russian
twist's card showed the middle of the twist, which the video passes with the
hands lower, so its card is the drawing the video starts from.

Batch 7 is the lifts with more than two positions and the cardio, so its
videos are joined from parts (`form-clip.ts` has the switches). A walk, a
climb and the pedals do not go there and back: their round is one stretch of
a clip whose first and last frames match, played two or three times. The
Cuban press and the clean go up in three clips and come down the same way.
Each part is cut to where it moves, or the figure stops dead at every join.
The battle ropes' first takes began flat, and one rope broke. The
dead bug's near hand was the other hand in one drawing, and is
[right](../releases/2026-12-28-dead-bug-hand/README.md) now.

Batch 8 is the two deadlifts, two lifts whose first takes were wrong, and
the six hardest. The last eight are joined from two to seven parts, but for the
spin bike, which is one turn of its pedals, and the rope. The video model lost
the skipping rope, so it is drawn in code, one turn a hop, over a clip of the
figure hopping without one. Swimming's six short parts jumped at their joins,
so it is two long halves of one stroke. The walking lunge kept swapping its
legs until each hop said which leg is nearer to us. The get-up and the man
maker are a chain of movements rather than a rep, so they may run past four
seconds (`LONG_REPS` in `formMotion.test.ts`). Three more were made and
held back when the owner saw them. The Zottman curl's weights turned without
the hands, the muscle-up was not smooth, and the bicycle crunch twists to one
side only, as its drawings do.

Batch 9 is those three again and the last four machines. The muscle-up is one
clip up and one down: six short ones jolted at every join, which a few stills
do not show, so follow the head from frame to frame. The Zottman's hands turn
with the weights once each clip waits, then rolls the wrists "like turning a
door handle". The crunch's two sides differ since its
[drawings](../releases/2026-12-30-crunch-arms/README.md) do. The elliptical and
the assault bike are one whole stride and one turn of the pedals, played twice
at 34 and 36 frames a second. The far foot blurred as it passed the near one in
the elliptical's best take, so its second half was asked for again from the last
good frame. The pushdown's machine was
[redrawn](../releases/2026-12-30-pushdown-stack/README.md) first: its weights
stood behind a cover and never moved. The filter refused the T-bar row, the
donkey calf raise and the straight-arm pulldown once more.

Batch 10 is those three. The T-bar row and the pulldown went through once they
were [drawn from another side](../releases/2026-12-30-last-three/README.md),
under their own names. The donkey calf raise still did not, so it is drawn in
code from its three drawings: the heels, the calves, the pad and the weights
move, and nothing else. The row's first take turned the arm from purple to
white half way up, because its two drawings coloured different sides of the
arm. So look at each purple muscle in every frame, not only at the ends, and
say in the prompt which parts keep their colour. The pulldown was made again
when its new drawings had left out the helping purple at the waist: set a
redrawn exercise's colours against its list of muscles before paying for it.

Batch 11 is the sled, one exercise with a push and a pull in it. Both stay on
the spot: the push is four strides with the sled still in the picture, and the
mat has faint lines that slide back under the planted foot, or the man looks
like he is running into a wall. The figure fades out and in between the two
halves while the sled and the mat stay. It runs six seconds at 60 frames a
second, every one a frame that was drawn: frames made up in between smeared
where the feet cross. The six
[drawings](../releases/2026-12-30-sled/README.md) have the lines too, each
where the video has them at that step.

Batch 12 is the holds, and with it every exercise with drawings moves. A clip
would make a hold look like reps, so the figure only breathes, 1.7 seconds in
and 2.5 out, twice in a round: the belly, ribs and back move a few pixels and
the hands, feet, bars and floor do not move at all. Each held drawing is bent
in code to do it. Pack a hold with `--hold`: at the usual settings its small moves were lost between key frames,
and the body stood still for five frames and jumped on the sixth. An even
breath is worth measuring, since a few stills do not show that.

Batch 13 is the way into three of them, which until then changed from one
drawing to the next: the plank's knees leave the floor, the L-sit's legs rise
and the Superman lifts off the mat. One clip each. Going round and round made
reps of getting up, so the guide plays up into the hold once and then repeats
one breath there, kept at the clip's end (`form-clip.ts --breath 126`); the way
down is only seen by stepping to it, and Replay starts again. The figure rests on
its own drawings and eases out of and into them, so some frames are made up
between two of Google's. That smeared the sled where its feet cross. Here the
limbs move side by side, and an L-sit frame left out and made again from the two
beside it came out as it was drawn. Google's purple is a shade less blue than the
drawings', so it is corrected, and the first and last frames of a move are blended
with the drawing they leave or reach.

A lift whose drawing must change first carries `blocked` with the reason,
and `form-clips.py` refuses it. None does now. Every machine and cable lift's
stack was looked at on 24 December 2026, and rises as it should.

`form-clips.json` lists the other 128, the most certain first, each with
its first and last drawing, the clip's shape and a prompt each way. The
pairs were picked by looking at the drawings (23 December 2026). Three are
drawn in code and not made from prompts, with the reason beside each.
`formClips.test.ts` keeps the list whole when an exercise is added.

```
GEMINI_API_KEY=… python3 scripts/art/form-clips.py --out clips \
  --max-dollars 5 --tier 1 --limit 5 --dry-run
```

It never passes `--max-dollars` or the 40 calls a day over all its runs,
carries on where it stopped, and marks a clip that zooms, dips or runs past
its end. Look at every clip all the same: it cannot see a face or a third
arm. One take of the 73 lifts that are not blocked is 175 clips, about
9 minutes of video and $36.75; of all 118, 282 clips, 14 minutes and $59.22.

**Sharper, 31 December 2026.** The owner saw grain on a phone. The first 23
flipbooks are 480 pixels on their longer side, and a 3x phone draws them about
twice that; 27 of the videos are drawn at 1.6 times their size or more. The
clips the flipbooks were cut from were not kept, so each of these was drawn
again at twice its size from its own frames
([form-sharpen.py](../../../scripts/art/form-sharpen.py)), which costs nothing
and moves nothing, and packed as a video at `--scale` 0.8 to 1. Every form guide
with a rep plays a video now. A flipbook is still what Home and the sign-in
screen play and what the Lock Screen's poses are cut from. The nineteen made
from flipbooks keep their 34 pictures a rep, ten a second.

To see how far a video is stretched, multiply its `box.width` in
`formMotion.data.ts` by 1008 (the stage of a 402 pt phone, in pixels) and divide
by its width. Under 1.5 it looks sharp.

**Sizes.** A video is 78 to 653 KB, 258 KB on average over the 153 there are:
39 MB in all. A flipbook is 646 KB on average, and one
as smooth as the video would be 1.2 to 2 MB and 60 MB in memory.

The runner (`run-easy`) was made from one clip with its drawing as both the
first and last frame, looped on one stride where two frames match.

## Limits learned the hard way

- **Gemini Omni Flash** (`gemini-omni-1.2-flash`) replaced Veo, shut down
  on the Gemini API on 2026-10-22. About $0.07 a second at 720p. Tier 1
  allows 8 requests a minute and **40 a day**; the account is prepaid, and
  a 402 means the credit ran out. Run at most two at a time.
- **The safety filter refuses some views**: the straight-arm pulldown from
  behind and the T-bar row's first drawings, as our figures wear nothing.
  Another view of the same exercise, described as what it is, went through
  (batch 10). What it still refuses stays a drawing or is drawn in code; never
  word a prompt to hide what a picture shows.
- **OpenAI is no alternative**: ChatGPT Images 2.0 makes stills only, and
  Sora's API shut down on 2026-09-24.
- **Size**: a lift's flipbook is 0.5 to 1 MB; the 24 are about 18 MB of
  the native bundle, loaded on the web only when one is shown.
- **The key** comes from the environment, never argv or a file in the repo.
  If the owner pastes one in chat, ask them to rotate it after.
