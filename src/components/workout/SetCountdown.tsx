// The display register's wide italic cut, as FinishHero loads it.
import "@fontsource-variable/archivo/wdth-italic.css";

/**
 * The 3-2-1 before a session's first set (owner, 5 December 2026), as a
 * run starts with one (`StartCountdown`, Run27): over the first exercise,
 * its name above the second, each with a tick to feel and Go with a
 * knock. The whole of it is the tap that goes now. Nothing waits on it:
 * the session's clock is already running, and the set under it can be
 * logged the moment it goes.
 */
export default function SetCountdown({
  seconds,
  exerciseName,
  onSkip,
}: {
  seconds: number;
  exerciseName?: string;
  onSkip: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSkip}
      aria-label="Go now"
      className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-background px-8"
    >
      {exerciseName && (
        <span className="text-base font-semibold text-muted-foreground">
          {exerciseName}
        </span>
      )}
      <span
        key={seconds}
        aria-hidden="true"
        className="ds-display-figure ds-display-countdown ds-countdown-tick text-foreground"
      >
        {seconds}
      </span>
      <span className="text-sm text-muted-foreground">Tap to go now</span>
    </button>
  );
}
