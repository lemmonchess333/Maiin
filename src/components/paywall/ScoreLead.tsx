import { usePerformanceWeeks } from "@/hooks/usePerformance";
import {
  averagePerformanceIndex,
  averageWeekCount,
} from "@/lib/performanceAverage";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { THEME, dataColour } from "@/lib/theme";
import HistoryLine from "./HistoryLine";
import ProLeadCard from "./ProLeadCard";
import { SAMPLE_SCORE } from "./proSamples";

/** The day of a sample's week, counted back from the last. */
const sampleDay = (i: number) =>
  localDateString(
    addLocalDays(
      parseLocalDate("2026-09-14"),
      (i - SAMPLE_SCORE.weeks.length + 1) * 7
    )
  );

const SAMPLE = {
  score: SAMPLE_SCORE.score,
  points: SAMPLE_SCORE.weeks.map((value, i) => ({ day: sampleDay(i), value })),
  parts: SAMPLE_SCORE.parts,
};

/**
 * The offer behind "Score details" on Progress: the person's score, which is
 * free, and the three things Pro puts under it, its last 12 weeks, the
 * average and what it is made of. The lock opened the charts offer, whose
 * picture is a lift's, and said nothing of the score that had been tapped.
 *
 * Read from the weekly documents Progress reads (`usePerformanceWeeks`).
 * One week has no line to draw, so it takes the sample.
 */
export default function ScoreLead() {
  const { weeks, currentWeek, loading } = usePerformanceWeeks();
  const own = currentWeek !== null && weeks.length >= 2;
  const { score, points, parts } = own
    ? {
        score: Math.round(currentWeek.performanceIndex ?? 0),
        points: weeks.map((week) => ({
          day: week.weekKey,
          value: week.performanceIndex ?? 0,
        })),
        parts: {
          lift: currentWeek.breakdown.liftLoadScore,
          run: currentWeek.breakdown.runLoadScore,
          recovery: currentWeek.breakdown.recoveryScore,
          adherence: currentWeek.breakdown.adherenceScore,
        },
      }
    : SAMPLE;
  const average = own ? averagePerformanceIndex(weeks) : null;
  return (
    <ProLeadCard
      name="score"
      kicker={
        own
          ? `Your score, last ${weeks.length} weeks`
          : "Twelve weeks of a score"
      }
      sample={!own && !loading}
      loading={loading}
    >
      <p className="text-3xl font-extrabold leading-none text-foreground font-figure">
        {score}{" "}
        <span className="text-sm font-medium text-muted-foreground">
          out of 100
        </span>
      </p>
      <div>
        <HistoryLine
          points={points}
          freeFrom={points[points.length - 1].day}
          width={300}
          height={72}
          color={THEME.chrome.text}
        />
        <div className="mt-1.5 flex justify-between gap-3 text-xs">
          <span className="font-medium text-foreground">With Pro</span>
          <span className="text-muted-foreground">Last 7 days</span>
        </div>
      </div>
      {/* Two across while each has room for its label and figure. */}
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-4 gap-y-3">
        {(
          [
            ["Lift load", parts.lift, dataColour("lifting")],
            ["Run load", parts.run, dataColour("running")],
            ["Recovery", parts.recovery, THEME.chrome.text],
            ["Adherence", parts.adherence, THEME.chrome.text],
          ] as const
        ).map(([label, value, color]) => (
          <li key={label} className="space-y-1">
            <p className="flex justify-between gap-2 text-xs text-muted-foreground">
              <span>{label}</span>
              <span className="font-mono font-bold text-foreground">
                {Math.round(value)}
              </span>
            </p>
            <span
              aria-hidden="true"
              className="block h-1.5 overflow-hidden rounded-full track-cut"
            >
              <span
                className="block h-full origin-left rounded-full"
                style={{
                  background: color,
                  transform: `scaleX(${Math.min(Math.max(value, 0), 100) / 100})`,
                }}
              />
            </span>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-snug text-muted-foreground text-pretty">
        {average === null
          ? "What each week is made of, beside your average."
          : `Your ${averageWeekCount(weeks)}-week average is ${average}.`}
      </p>
    </ProLeadCard>
  );
}
