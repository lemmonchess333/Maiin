import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import TrainingGrid from "@/components/social/TrainingGrid";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import IconButton from "@/components/ui/IconButton";
import RollingNumber from "@/components/ui/RollingNumber";
import SportMark from "@/components/ui/SportMark";
import { activityToFeedItem } from "@/lib/activityFeedItem";
import { addLocalDays, parseLocalDate } from "@/lib/dateHelpers";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { distanceValue } from "@/lib/runLabels";
import { haptic } from "@/lib/haptic";
import {
  SHARED_WEEKS,
  sharedWeekLabel,
  sharedWeeks,
  sharedWeeksFrom,
} from "@/lib/sharedWeeks";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";

// Local noon keeps the sample on the same calendar days in every time zone.
// The same grouping as a real profile combines two sports on the same day.
const lastDay = new Date(2026, 11, 27, 12);
const firstDay = sharedWeeksFrom(lastDay);
const posts = Array.from({ length: SHARED_WEEKS }, (_, i) => {
  const post = (
    day: number,
    name: string,
    distance: number,
    totalVolume: number
  ) => {
    const createdAt = addLocalDays(firstDay, i * 7 + day);
    createdAt.setHours(distance ? 17 : 9);
    return activityToFeedItem(`sample-${i}-${name}`, {
      type: distance ? "run" : "workout",
      activityTitle: name,
      createdAt,
      distance,
      totalVolume,
    });
  };
  // Stepping back once matches the approved 14–20 December example.
  if (i === SHARED_WEEKS - 2)
    return [
      post(0, "Pull day", 0, 1820),
      post(2, "Intervals", 8000, 0),
      post(4, "Easy run", 5200, 0),
      post(5, "Leg day", 0, 7300),
      post(6, "Long run", 14200, 0),
    ];
  return [
    post(0, "Tempo run", 4800 + i * 200, 0),
    post(2, "Push day", 0, 3540 + i * 120),
    post(4, "Easy run", 4000 + i * 200, 0),
    ...(i % 2 === 0
      ? [
          post(1, "Pull day", 0, 1820),
          post(i % 4 === 0 ? 4 : 6, "Leg day", 0, 3100),
        ]
      : []),
  ];
}).flat();
const weeks = sharedWeeks(posts, lastDay);

export default function TourSocial({ onClose }: { onClose: () => void }) {
  const [selected, setSelected] = useState(weeks.length - 1);
  const week = weeks[selected];
  const distanceUnit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const weight = (kg: number) => Math.round(liftVolumeIn(kg, liftUnit));
  const distance = (m: number) => distanceValue(m, distanceUnit, 1);
  const step = (by: number) => {
    haptic("select");
    setSelected(selected + by);
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Slide across 12 weeks or use the arrows to explore each week.
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span className="flex items-center gap-2">
          <SportMark kind="run" />
          Run
        </span>
        <span className="flex items-center gap-2">
          <SportMark kind="lift" />
          Lift
        </span>
        <span className="flex items-center gap-2">
          <SportMark kind="both" />
          Both
        </span>
      </div>
      <Card
        tone="flat"
        padded={false}
        className="@container space-y-3 overflow-hidden px-3 py-3"
      >
        <TrainingGrid
          weeks={weeks}
          chosen={selected}
          onChoose={setSelected}
          label="Shared activity over 12 weeks"
        />
        <div className="flex items-center justify-between gap-1 border-t border-border pt-2 @max-[10rem]:flex-wrap">
          <IconButton
            aria-label="Week before"
            icon={<ChevronLeft className="size-5" />}
            variant="secondary"
            disabled={selected === 0}
            onClick={() => step(-1)}
          />
          <h3
            aria-live="polite"
            className="min-w-0 flex-1 text-center font-bold @max-[10rem]:order-first @max-[10rem]:basis-full"
          >
            {sharedWeekLabel(week.key)}
          </h3>
          <IconButton
            aria-label="Week after"
            icon={<ChevronRight className="size-5" />}
            variant="secondary"
            disabled={selected === weeks.length - 1}
            onClick={() => step(1)}
          />
        </div>
        <dl className="grid grid-cols-3 divide-x divide-border text-center @max-[15rem]:grid-cols-1 @max-[15rem]:gap-3 @max-[15rem]:divide-x-0">
          {(
            [
              ["sessions", week.sessions.length],
              [
                `${distanceUnitLabel(distanceUnit)} run`,
                week.distanceM,
                distance(week.distanceM),
              ],
              [`${liftUnitLabel(liftUnit)} lifted`, weight(week.volumeKg)],
            ] as const
          ).map(([unit, value, formatted]) => (
            <div key={unit} className="flex flex-col-reverse">
              <dt className="text-sm text-muted-foreground">{unit}</dt>
              <dd className="font-figure text-h3 font-bold tabular-nums">
                <RollingNumber value={value} formatted={formatted} />
              </dd>
            </div>
          ))}
        </dl>
        <ul key={week.key} aria-label="Sessions" className="part-in">
          {week.sessions.map((s) => (
            <li
              key={s.postId}
              className="flex flex-wrap items-center gap-3 border-t border-border py-3"
            >
              <SportMark kind={s.kind} />
              <div className="min-w-min flex-1">
                <p className="font-semibold">{s.title}</p>
                <p className="text-xs text-muted-foreground">
                  {formatShortWeekdayDayMonth(parseLocalDate(s.dateKey))}
                </p>
              </div>
              <span className="font-mono font-semibold tabular-nums">
                {s.distanceM
                  ? `${distance(s.distanceM)} ${distanceUnitLabel(distanceUnit)}`
                  : `${weight(s.volumeKg).toLocaleString()} ${liftUnitLabel(liftUnit)}`}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Button variant="secondary" fullWidth onClick={onClose}>
        Finish preview
      </Button>
    </div>
  );
}
