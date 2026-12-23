/** The clips to record, each with what the voice reads: `record.py` reads
 *  this. `npx tsx --tsconfig tsconfig.app.json scripts/voice/list.ts` */
import { coachClips } from "./coachScript";
import { spokenForm } from "./spokenForm";

process.stdout.write(
  JSON.stringify(
    coachClips().map((clip) => ({ clip, said: spokenForm(clip) })),
    null,
    1
  )
);
