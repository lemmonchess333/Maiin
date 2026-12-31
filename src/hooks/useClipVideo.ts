import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { frameAtTime, frameTime, type FormMotion } from "@/lib/formMotion";

/** How long the guide waits on its first drawing for the video before it
 *  steps through the drawings instead. */
const LOAD_WAIT_MS = 4000;

/**
 * The form guide's video, held on one frame of the rep (`at`) or playing.
 * It is ready once that frame is on screen, so opening the guide never
 * flashes another part of the rep.
 *
 * It fails, and the guide steps through its drawings, when the video does
 * not load in time or the phone will not play one by itself: an iPhone in
 * Low Power Mode refuses a video nobody tapped. It is ready again once it
 * is next moved to a frame: it arrived after all, or the person took hold
 * of the rep, and a tap on Play is one the phone does not refuse.
 */
export function useClipVideo(
  motion: FormMotion | null,
  open: boolean,
  at: RefObject<number>
) {
  const ref = useRef<HTMLVideoElement>(null);
  const src =
    motion?.picture.kind === "video" && open ? motion.picture.src : null;
  const [settled, setSettled] = useState<{ src: string; ok: boolean } | null>(
    null
  );
  // A drag asks for frames faster than a video can find them: while one is
  // on its way this says to go on to wherever `at` is by then.
  const behind = useRef(true);

  const show = useCallback(() => {
    const video = ref.current;
    behind.current = true;
    if (!motion || !video || video.readyState < 2 || video.seeking) return;
    behind.current = false;
    video.currentTime = frameTime(motion, at.current);
  }, [motion, at]);

  useEffect(() => {
    const video = ref.current;
    if (!src || !video) return;
    // React sets `muted` as a property only after it has made the element,
    // and Safari asks the element before it lets a video start by itself.
    video.muted = true;
    video.defaultMuted = true;
    const settle = (ok: boolean) =>
      setSettled((now) =>
        // A loop's turn is a seek too, and changes nothing.
        now?.src === src && now.ok === ok ? now : { src, ok }
      );
    const onSeeked = () => {
      if (behind.current) show();
      else settle(true);
    };
    const onError = () => settle(false);
    const late = window.setTimeout(() => {
      if (video.readyState < 2) settle(false);
    }, LOAD_WAIT_MS);
    video.addEventListener("loadeddata", show);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);
    show();
    return () => {
      window.clearTimeout(late);
      video.removeEventListener("loadeddata", show);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      setSettled(null);
    };
  }, [src, show]);

  /** Play on from the frame it holds. Returns the way to stop it. */
  const play = useCallback(
    (rate: number) => {
      const video = ref.current;
      if (!motion || !video) return () => {};
      let stopped = false;
      const start = () =>
        video.play()?.catch((error: unknown) => {
          // Stopping it before it started also rejects, and is not a refusal.
          if (stopped || (error as Error)?.name !== "NotAllowedError") return;
          setSettled((now) => now && { ...now, ok: false });
        });
      // Only a hold comes to an end: a rep's video loops by itself.
      const breatheAgain = () => {
        video.currentTime = frameTime(motion, motion.frames);
        void start();
      };
      video.playbackRate = rate;
      video.addEventListener("ended", breatheAgain);
      // Told to play at its end, a video starts from its first frame.
      if (video.ended) breatheAgain();
      else void start();
      return () => {
        stopped = true;
        video.removeEventListener("ended", breatheAgain);
        video.pause();
      };
    },
    [motion]
  );

  /** The frame on screen, or the one it is on its way to. */
  const frame = useCallback(() => {
    if (!motion || !ref.current) return 0;
    return behind.current
      ? at.current
      : frameAtTime(motion, ref.current.currentTime);
  }, [motion, at]);

  return {
    ref,
    src,
    ready: settled?.src === src && settled.ok,
    failed: settled?.src === src && !settled.ok,
    show,
    play,
    frame,
  };
}
