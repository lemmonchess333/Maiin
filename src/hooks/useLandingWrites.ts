import { useEffect, useMemo, useState } from "react";
import type { PendingWrite } from "@/lib/offlineQueue";

/** A list that never hears of a write lets it go after this. */
const GIVE_UP_MS = 3000;

interface Landing {
  write: PendingWrite;
  /** The live read's rows when the write left the queue. */
  read: object;
}

const NONE: Landing[] = [];

type Row = { id: string };

/** The row already holds what the change set. */
function holds(row: Row | undefined, change: Record<string, unknown>) {
  if (!row) return false;
  const now = row as unknown as Record<string, unknown>;
  return Object.entries(change).every(
    ([field, value]) => JSON.stringify(now[field]) === JSON.stringify(value)
  );
}

/**
 * Writes the server has taken that the live read has not told of yet.
 *
 * A write leaves the queue as its save is answered, and the read hears of it
 * a moment later. In between it was in neither: a meal just logged showed,
 * went, and came back, and the day's calories went up and down with it. So a
 * write is kept until the rows have it: a new document until its id is
 * among them, a change until its row holds it or they are read again. The
 * read can also hear first, and then there is nothing to keep.
 *
 * One the server refused is not kept: it leaves the queue because it was
 * discarded.
 */
export function useLandingWrites(
  pending: PendingWrite[],
  rows: readonly Row[],
  scope: string | null
): PendingWrite[] {
  const [seen, setSeen] = useState({ pending, scope, landing: NONE });
  const [rowsSeen, setRowsSeen] = useState(rows);
  let landing = seen.scope === scope ? seen.landing : NONE;
  if (
    seen.pending !== pending ||
    seen.scope !== scope ||
    (rowsSeen !== rows && landing.length > 0)
  ) {
    const waiting = new Set(pending.map((write) => write.key));
    const left =
      seen.scope === scope
        ? seen.pending.filter(
            (write) => !write.refused && !waiting.has(write.key)
          )
        : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    landing = [
      ...landing,
      ...left.map((write) => ({ write, read: rowsSeen as object })),
    ].filter(({ write, read }) =>
      write.merge
        ? read === rows && !holds(byId.get(write.id), write.data)
        : !byId.has(write.id)
    );
    if (landing.length === 0) landing = NONE;
    setSeen({ pending, scope, landing });
  }
  if (rowsSeen !== rows) setRowsSeen(rows);

  const held = landing.length > 0;
  useEffect(() => {
    if (!held) return;
    const id = window.setTimeout(
      () => setSeen((now) => ({ ...now, landing: NONE })),
      GIVE_UP_MS
    );
    return () => window.clearTimeout(id);
  }, [held]);

  return useMemo(() => landing.map(({ write }) => write), [landing]);
}
