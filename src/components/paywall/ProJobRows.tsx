import { keepHyphens } from "@/utils/formatters";
import { SkeletonText } from "@/components/LoadingSkeleton";
import { NO_EXAMPLES, type ProExamples } from "@/lib/proExamples";
import ProJobPicture from "./ProJobPicture";
import { PRO_JOB_WORDS, proJobLine } from "./proJobWords";
import type { ProJob } from "./proIncludesCopy";

/** The jobs under the one that leads, each with its picture and one line,
 *  in the order that suits the person (`proJobs.ts`). */
export default function ProJobRows({
  jobs,
  examples,
}: {
  jobs: readonly ProJob[];
  examples: ProExamples;
}) {
  return (
    <ul aria-label="Also in Pro" className="space-y-3">
      {jobs.map((job) => (
        <li key={job} className="flex items-center gap-3">
          <ProJobPicture job={job} examples={examples} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-snug text-foreground break-words">
              {PRO_JOB_WORDS[job].title}
            </p>
            <p className="mt-0.5 text-xs leading-snug text-muted-foreground text-pretty break-words">
              {examples.reading.has(job) ? (
                <SkeletonText>
                  {keepHyphens(proJobLine(job, NO_EXAMPLES))}
                </SkeletonText>
              ) : (
                keepHyphens(proJobLine(job, examples))
              )}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
