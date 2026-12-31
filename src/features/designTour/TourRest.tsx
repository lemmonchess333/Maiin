import { useEffect, useState } from "react";
import BetweenSets from "@/components/workout/BetweenSets";
import {
  adjustRest,
  restartRestClock,
  toggleRest,
} from "@/features/program/liftRestActions";
import { restEnd, restLeft, type LiftRest } from "@/lib/liftRest";

/** Use the actual dial and its clock, without mounting the workout's
 * notification scheduler, watch bridge or session persistence. */
export default function TourRest({ onClose }: { onClose: () => void }) {
  const [clock, setClock] = useState<LiftRest>(() => ({
    startedAt: Date.now() - 22_000,
    target: 90,
  }));
  const [now, setNow] = useState(Date.now);
  const remaining = restLeft(clock, now);
  const running = remaining > 0 && clock.pausedAt === undefined;
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running]);
  function change(next: (time: number) => LiftRest) {
    const time = Date.now();
    setNow(time);
    setClock(next(time));
  }
  return (
    <BetweenSets
      open
      title="Lower body"
      remaining={remaining}
      target={clock.target}
      paused={clock.pausedAt !== undefined}
      endsAt={restEnd(clock)}
      onRestart={(duration) =>
        change((time) =>
          restartRestClock(clock, duration ?? clock.target, time)
        )
      }
      onToggle={() => change((time) => toggleRest(clock, time))}
      onExtend={(by) => change((time) => adjustRest(clock, by, time))}
      onStop={onClose}
      onClose={onClose}
      saved={{ name: "Set 2", exercise: "Barbell squat", load: "80 kg × 8" }}
      next={{
        name: "Set 3",
        round: "Set 3 of 4",
        exerciseId: "squat",
        exerciseName: "Barbell squat",
        load: "80 kg × 8",
        sameExercise: true,
      }}
    />
  );
}
