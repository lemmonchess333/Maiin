import { useState } from "react";

/** No fix for this long, in an active run, is GPS lost. */
const LOST_AFTER_S = 8;

/**
 * GPS lost in the middle of a run: a pill over the map counting the
 * seconds since the last fix.
 *
 * It asks about reception, so it reads the time a fix last ARRIVED, not the
 * last one recorded: a fix within 1 m of the one before is not recorded,
 * and standing still would read as lost.
 *
 * The count is on the pill only. In a live region it gave VoiceOver a new
 * sentence every second for as long as the signal was gone, over the coach
 * and anything else being read. The region says the signal is lost once and
 * found once; it is there before either, since one that arrives with its
 * words in it can go unread.
 */
export default function GpsLossNotice({
  lastFixAt,
  now,
}: {
  /** When a fix last arrived; null while there is nothing to go by: no fix
   *  yet, a paused run, or the first seconds after a resume. */
  lastFixAt: number | null;
  now: number;
}) {
  const [said, setSaid] = useState<"" | "GPS signal lost" | "GPS signal found">(
    ""
  );
  const gapSeconds = lastFixAt === null ? null : (now - lastFixAt) / 1000;
  const lost = gapSeconds !== null && gapSeconds >= LOST_AFTER_S;
  // Not knowing (a pause) is neither: what was said last still stands.
  if (lost && said !== "GPS signal lost") setSaid("GPS signal lost");
  else if (gapSeconds !== null && !lost && said === "GPS signal lost")
    setSaid("GPS signal found");

  return (
    <>
      <p role="status" className="sr-only">
        {said}
      </p>
      {lost && (
        <div className="max-w-full rounded-2xl border border-white/15 bg-stage-raised/90 px-4 py-2 text-center backdrop-blur-md transparency-reduce:backdrop-blur-none transparency-reduce:bg-stage-raised">
          <p className="text-xs font-medium text-balance text-stage-foreground">
            GPS recovering · last fix{" "}
            <span className="font-mono tabular-nums">
              {Math.round(gapSeconds)} s
            </span>{" "}
            ago
          </p>
        </div>
      )}
    </>
  );
}
