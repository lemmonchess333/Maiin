import { useEffect } from "react";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { usePulse } from "@/hooks/usePulse";
import { useUid } from "@/lib/auth";
import { showsPulse } from "@/lib/pulse";
import { keepPulse, keptPulse } from "./pulseKept";

/**
 * The live pulse (Soc15): one line near the top of Social's Feed saying
 * other people are training today, "Today: 14 sessions on Tropos", by a
 * small dot that pulses gently. Social may be loud (DESIGN_GUIDE §14l,
 * call 1); Home stays calm, so this is drawn on Social only.
 *
 * Nothing is drawn below PULSE_MIN_SESSIONS (a new Tropos's "Today: 1
 * session" reads as an empty room), while the day's first answer is
 * coming, or when it cannot be read. The figure moves live; it is not a
 * live region, so a screen reader is not told of every session saved.
 *
 * The dot's ring is transform and opacity only (§14h), and under Reduce
 * Motion it is not drawn: the dot stays still.
 *
 * The line is taken down with the Feed whenever the person leaves it, and
 * each return starts a new listener, whose first answer comes a moment
 * after the feed's kept posts are drawn: a line that waited for it would
 * land over them and push them down. So the last count read today for
 * this account is kept (`pulseKept`), and a return draws the line with it
 * from the first frame, the live figure taking over when the listener
 * answers. A day's first read has nothing kept and still waits for its
 * answer. A listener that fails after an earlier one answered leaves the
 * kept count up: the hook says the same of a read that failed and of one
 * still on its way.
 */
export default function PulseLine() {
  const uid = useUid();
  const day = useLocalDateKey();
  const live = usePulse();
  const reduce = useReducedMotion();
  const key = `${uid}/${day}`;
  useEffect(() => {
    if (live !== null) keepPulse(key, live);
  }, [key, live]);
  const sessions = live ?? keptPulse(key);
  if (!showsPulse(sessions)) return null;
  return (
    <p className="my-2 flex items-center gap-2 text-small text-muted-foreground">
      <span aria-hidden="true" className="relative inline-flex size-2 shrink-0">
        {!reduce && (
          <span
            data-testid="pulse-ring"
            className="ds-live-pulse absolute inset-0 rounded-full bg-primary"
          />
        )}
        <span className="relative inline-flex size-2 rounded-full bg-primary" />
      </span>
      <span>
        Today:{" "}
        <span className="font-mono tabular-nums font-semibold text-foreground">
          {sessions.toLocaleString()}
        </span>{" "}
        sessions on Tropos
      </span>
    </p>
  );
}
