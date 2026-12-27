import { Suspense, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m } from "framer-motion";
import {
  Check,
  ChevronRight,
  CloudAlert,
  CloudUpload,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useSyncState, type SyncState } from "@/hooks/useUnsynced";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { subscribeSyncSlot, syncSlot } from "@/lib/syncSlot";

/** What it names, and the way to send them, load with the first tap. */
const UnsyncedSheet = lazyRetry(() => import("@/components/UnsyncedSheet"));

const ON_PHONE = "saved on this phone";

/** The line's own words: the first part in bold, then where it is. */
function words(state: SyncState): [LucideIcon, string, string | null] {
  switch (state.is) {
    case "offline":
      return [
        WifiOff,
        "Offline",
        state.count > 0 ? `${state.count} ${ON_PHONE}` : null,
      ];
    case "syncing":
      return [
        CloudUpload,
        `Syncing ${state.count} ${state.count === 1 ? "change" : "changes"}`,
        ON_PHONE,
      ];
    case "failed":
      return [CloudAlert, `${state.count} couldn’t sync`, ON_PHONE];
    case "back":
      return [Check, "Back online", null];
  }
}

function Line({ state, onOpen }: { state: SyncState; onOpen: () => void }) {
  const [Icon, first, then] = words(state);
  // Only where there is something behind it to name.
  const opens = state.is !== "back" && state.count > 0;
  const pill = (
    <span className="sync-line" data-sync={state.is}>
      <Icon aria-hidden="true" className="size-[18px]" strokeWidth={2.3} />
      <span className="min-w-0">
        <b className="font-bold">
          <InlineNumerals>{first}</InlineNumerals>
        </b>
        {then && (
          <span className="sync-line-then">
            <InlineNumerals>{`\u00a0· ${then}`}</InlineNumerals>
          </span>
        )}
      </span>
      {opens && (
        <ChevronRight aria-hidden="true" className="size-4 opacity-70" />
      )}
    </span>
  );
  if (!opens) return <p className="flex min-h-[44px] items-center">{pill}</p>;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      className="flex min-h-[44px] items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {pill}
    </button>
  );
}

/**
 * One short line at the top of every page while something this person did is
 * not in their account yet, or there is no connection (owner, 26 December
 * 2026, §14bc). It says how much and where it is, "2 saved on this phone",
 * and a tap names each one. It took up to three lines of a banner across the
 * page, with Retry and Discard in it.
 *
 * On Home, whose photograph runs to the top, it lies on the picture under
 * the header (`syncSlot`); on every other page it makes its own room.
 */
export default function SyncLine({ uid }: { uid: string | null }) {
  const state = useSyncState(uid);
  const reduced = useReducedMotion();
  const slot = useSyncExternalStore(subscribeSyncSlot, syncSlot);
  /* Whose changes the sheet was opened on: another account's never show in
     it, and it does not open again by itself for the next person. */
  const [openFor, setOpenFor] = useState<string | null>(null);
  const shut = { height: 0, opacity: 0 };
  const host = (
    <div
      aria-live="polite"
      className="sync-line-host"
      data-on-photo={slot ? "" : undefined}
    >
      <AnimatePresence initial={false}>
        {state && (
          <m.div
            key={state.is === "back" ? "back" : "line"}
            className="sync-line-room flex justify-center overflow-hidden px-4"
            initial={reduced ? false : shut}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduced ? { opacity: 0 } : shut}
            transition={{
              duration: reduced ? 0 : DURATION_BASE,
              ease: EASE_OUT,
            }}
          >
            <Line
              state={state}
              onOpen={() => {
                haptic("light");
                setOpenFor(uid);
              }}
            />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
  return (
    <>
      {slot ? createPortal(host, slot) : host}
      {uid && openFor === uid && (
        <Suspense fallback={null}>
          <UnsyncedSheet key={uid} uid={uid} onClose={() => setOpenFor(null)} />
        </Suspense>
      )}
    </>
  );
}
