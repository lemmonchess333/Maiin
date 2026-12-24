/** The clips to record, each with what the voice reads: `record.py` reads
 *  this. `npx tsx --tsconfig tsconfig.app.json scripts/voice/list.ts`, or
 *  with guided runs' ids after it for their lines alone. */
import { coachClips, coachedRunClips } from "./coachScript";
import { spokenForm } from "./spokenForm";

process.stdout.write(
  JSON.stringify(
    (process.argv.length > 2
      ? coachedRunClips(process.argv.slice(2))
      : coachClips()
    ).map((clip) => ({ clip, said: spokenForm(clip) })),
    null,
    1
  )
);
