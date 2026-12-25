import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { FlightPlayer } from "@/hooks/useFlightPlayer";
import { useWakeLock } from "@/hooks/useWakeLock";
import type { PlannedFlight } from "@/lib/flyover/flight";
import { canMakeFlyoverVideo } from "@/lib/flyoverVideoSupport";
import { haptic } from "@/lib/haptic";
import { logger } from "@/lib/logger";
import { shareFile } from "@/lib/shareFile";
import { toast } from "@/lib/toast";

interface FlightVideoOptions {
  flight: PlannedFlight;
  title: string;
  player: FlightPlayer;
  /** The screen says how it went in its own words: no toast over them. */
  quiet: boolean;
}

/** The clip as it stands: not offered here, there to be asked for, being
 *  made, or made and waiting for the tap that shares it. */
export type FlightVideo =
  | { state: "none" }
  | { state: "offered" }
  | { state: "making"; percent: number }
  | { state: "ready" };

/** The two buttons that stand in for each other: the one that asks for a
 *  video, and the one that stops it. */
export interface VideoButtons {
  shareRef: RefObject<HTMLButtonElement | null>;
  cancelRef: RefObject<HTMLButtonElement | null>;
}

/** Whether focus is on this button, which is about to go, or is nowhere: a
 *  tap on a phone puts it on no button. Anywhere else, it is left there. */
const focusGoesWith = (button: HTMLButtonElement | null) => {
  const { activeElement } = document;
  return (
    activeElement === button ||
    activeElement === document.body ||
    activeElement?.getAttribute("role") === "dialog"
  );
};

/**
 * Makes a video of the flight (`flyover/film.ts`) and shares it. Making one
 * has the map until it is done, cancelled, or left: a phone stops drawing
 * for an app nobody is looking at, and half a film is no film.
 */
export function useFlightVideo({
  flight,
  title,
  player,
  quiet,
}: FlightVideoOptions) {
  const supported = useMemo(() => canMakeFlyoverVideo(), []);
  const [percent, setPercent] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  /** The one being made. Aborted, it has given the map back already. */
  const making = useRef<AbortController | null>(null);
  const shareRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  /* Each button goes as the other comes, and focus went with it to the page
     behind: past the dialog's own keeping, for a keyboard and for a voice. */
  const refocus = useRef(false);
  const busy = percent !== null;
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    (busy ? cancelRef : shareRef).current?.focus({ preventScroll: true });
  }, [busy]);
  // A phone that locks itself halfway has left the app.
  const screenOn = useWakeLock({ onNative: true });

  const drop = useCallback(() => {
    making.current?.abort();
    making.current = null;
  }, []);
  useEffect(() => drop, [drop]);

  /** However it ended, the flight goes on from where it was. */
  const over = () => {
    refocus.current = focusGoesWith(cancelRef.current);
    drop();
    setPercent(null);
    void screenOn.release();
    player.takeBack();
  };
  const cancel = () => {
    if (making.current) over();
  };

  const give = async (video: File) => {
    const outcome = await shareFile(video);
    if (outcome === "failed")
      toast.error("Couldn’t share the flyover video. Try again.");
    else if (quiet) return;
    else if (outcome === "shared") toast.success("Flyover video shared");
    else if (outcome === "downloaded") toast.success("Flyover video saved");
    // On iOS the making outlasts the tap that asked for it, and a share
    // sheet needs one: the button that is now there gives it.
    else if (outcome === "blocked")
      toast.success("Video ready. Tap Share video.");
  };

  const make = async () => {
    const lent = making.current ? null : player.lend();
    if (!lent) return;
    const mine = new AbortController();
    const { signal } = mine;
    making.current = mine;
    haptic("select");
    refocus.current = focusGoesWith(shareRef.current);
    setFile(null);
    setPercent(0);
    void screenOn.request();

    const left = () => {
      if (signal.aborted) return;
      over();
      toast.error(
        "The video stopped when you left the app. Tap Share video to make it again."
      );
    };
    document.addEventListener(
      "visibilitychange",
      () => document.hidden && left(),
      { signal }
    );
    // Its graphics card taken away, which is the same thing seen later.
    const { map } = lent;
    map.on("webglcontextlost", left);
    signal.addEventListener("abort", () => map.off("webglcontextlost", left));

    let video: File | null = null;
    try {
      const { filmFlight } = await import("@/lib/flyover/film");
      video = await filmFlight({
        flight,
        title,
        lent,
        signal,
        // Started again at a smaller size, it does not count back.
        onShare: (share) =>
          setPercent((was) => Math.max(was ?? 0, Math.round(share * 100))),
      });
    } catch (error) {
      logger.warn("[RunFlyover] video not made", error);
    }
    if (signal.aborted) return;
    over();
    if (!video) {
      toast.error("Couldn’t create the flyover video. Try again.");
      return;
    }
    setFile(video);
    haptic("heavy");
    void give(video);
  };

  const video: FlightVideo =
    percent !== null
      ? { state: "making", percent }
      : file
        ? { state: "ready" }
        : supported
          ? { state: "offered" }
          : { state: "none" };
  return {
    video,
    shareRef,
    cancelRef,
    /** Makes one, or shares the one there is. */
    share: () => void (file ? give(file) : make()),
    cancel,
    /** Lets go of one being made, for a screen that is closing. */
    drop,
  };
}
