import { useState } from "react";
import ReviewOpening from "@/components/review/ReviewOpening";
import { HOME_PHOTOS } from "@/lib/homePhotos";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { runPoseUrl } from "@/lib/runPoses";
import type { ReviewSession } from "@/lib/reviewWeek";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { storedKmLabel } from "@/lib/runLabels";

function drawing(id: string) {
  const cutout = getFormArtCutout(id);
  return cutout ? formArtCutoutUrl(cutout) : null;
}

const sessions: ReviewSession[] = [
  {
    key: "first",
    day: "2026-12-28",
    title: "Full Body A",
    sport: "lift",
    photo: HOME_PHOTOS.full[0],
    art: drawing("squat"),
    total: 1620,
    to: ".",
  },
  {
    key: "second",
    day: "2026-12-29",
    title: "Easy run",
    sport: "run",
    photo: HOME_PHOTOS.easy[0],
    art: runPoseUrl("run-easy"),
    total: 5000,
    to: ".",
  },
  {
    key: "third",
    day: "2026-12-30",
    title: "Full Body B",
    sport: "lift",
    photo: HOME_PHOTOS.full[1],
    art: drawing("bench-press"),
    total: 2393,
    to: ".",
  },
];

export default function TourWeek() {
  const [session, setSession] = useState<ReviewSession>();
  const unit = useDistanceUnit();
  const lift = useLiftUnit();
  return (
    <>
      <ReviewOpening
        title="Week one"
        photo={sessions[0].photo}
        firstDays={null}
        sessions={sessions}
        onPreviewSession={setSession}
        training={{
          lifts: { done: 2, planned: 3, tonnageKg: 4013 },
          runs: { count: 1, km: 5, longestKm: 5, planned: 3 },
          prsHit: null,
          best: null,
          ofPlanned: 6,
          moreThanWeekBefore: null,
        }}
      />
      <p
        role="status"
        className="mt-4 text-center text-sm text-muted-foreground"
      >
        {session ? (
          <>
            {session.title} ·{" "}
            {session.sport === "lift"
              ? `${Math.round(liftVolumeIn(session.total, lift)).toLocaleString("en-GB")} ${liftUnitLabel(lift)} lifted`
              : storedKmLabel(session.total / 1000, unit)}
          </>
        ) : (
          "Tap a session for its total."
        )}
      </p>
    </>
  );
}
