import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FlightPlayer } from "@/hooks/useFlightPlayer";
import { basemapCreditText } from "@/lib/basemap";
import type {
  FlyoverHudFrame,
  FlyoverVideoRecorder,
} from "@/lib/flyoverVideoExport";
import { canRecordFlyoverVideo } from "@/lib/flyoverVideoSupport";
import { haptic } from "@/lib/haptic";
import { shareFile } from "@/lib/shareFile";
import { toast } from "@/lib/toast";

/** The video rests on the whole route for this long before it ends, ms, with
 *  its sway: time to read what it says. */
const REST_MS = 1_800;

interface FlightVideoOptions {
  title: string;
  player: FlightPlayer;
  /** What the video says over the picture, at the film's present moment. */
  words: () => FlyoverHudFrame;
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

/**
 * Makes a video of the flight and shares it. The video is its own film, the
 * same one whichever screen asks: planned for the part of the screen a 9:16
 * video keeps, under the video's own words, and played by its own clock, so
 * a slow phone's video has the same shots in it as a quick one's.
 */
export function useFlightVideo({
  title,
  player,
  words,
  quiet,
}: FlightVideoOptions) {
  const supported = useMemo(() => canRecordFlyoverVideo(), []);
  const [percent, setPercent] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  /** The one being made. Anything that comes back to find another here, or
   *  none, was cancelled. */
  const making = useRef<object | null>(null);
  const recorder = useRef<FlyoverVideoRecorder | null>(null);
  const frame = useRef(0);

  const drop = useCallback(() => {
    making.current = null;
    cancelAnimationFrame(frame.current);
    recorder.current?.cancel();
    recorder.current = null;
  }, []);
  useEffect(() => drop, [drop]);

  const cancel = () => {
    if (!making.current) return;
    drop();
    setPercent(null);
    player.endFilm();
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
    if (making.current) return;
    const map = player.beginFilm();
    if (!map) return;
    const mine = {};
    making.current = mine;
    haptic("select");
    setFile(null);
    setPercent(0);

    let made: FlyoverVideoRecorder | null = null;
    let film: ReturnType<FlightPlayer["showFilm"]> | null = null;
    try {
      const video = await import("@/lib/flyoverVideoExport");
      await video.loadFlyoverVideoFonts();
      if (making.current !== mine) return;
      const { clientWidth, clientHeight } = map.getContainer();
      film = player.showFilm(
        video.flyoverVideoFrame(clientWidth, clientHeight)
      );
      made = video.createFlyoverVideoRecorder(title);
    } catch {
      made = null;
    }
    if (making.current !== mine) return made?.cancel();
    if (!made || !film) {
      cancel();
      toast.error("Video export isn’t supported on this device.");
      return;
    }
    recorder.current = made;

    const lastMs = film.durationMs + REST_MS;
    const creditText = basemapCreditText(map);
    let from = 0;
    let shownMs = 0;
    /** What the map has just drawn, then on to the next: words worked out
     *  after the camera had moved would be a frame ahead of the picture. */
    const draw = (atMs: number) => {
      if (making.current !== mine) return;
      made.drawFrame(map.getCanvas(), { ...words(), creditText });
      from ||= atMs;
      if (shownMs >= lastMs) return void finish();
      shownMs = Math.min(lastMs, atMs - from);
      player.filmTo(shownMs, atMs);
      setPercent(Math.round((shownMs / lastMs) * 100));
      frame.current = requestAnimationFrame(draw);
    };
    const finish = async () => {
      const video = await made.stop();
      if (making.current !== mine) return;
      making.current = null;
      recorder.current = null;
      setPercent(null);
      player.endFilm();
      if (!video) {
        toast.error("Couldn’t create the flyover video. Try again.");
        return;
      }
      setFile(video);
      haptic("heavy");
      void give(video);
    };
    frame.current = requestAnimationFrame(draw);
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
    /** Makes one, or shares the one there is. */
    share: () => void (file ? give(file) : make()),
    cancel,
    /** Lets go of one being made, for a screen that is closing. */
    drop,
  };
}
