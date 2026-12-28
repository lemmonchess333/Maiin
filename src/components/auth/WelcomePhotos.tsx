import { useCallback, useEffect, useRef, useState } from "react";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { useDarkStage } from "@/hooks/useDarkStage";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { WELCOME_PHOTO_HOLD_MS, welcomeSequence } from "@/lib/welcomePhotos";

/**
 * The photographs behind the welcome screen, fading from one to the next.
 *
 * Decorative: the screen's words say what Tropos is, so the layer is
 * hidden from assistive technology and every image has empty alt text.
 *
 * Only the first photograph is fetched with the screen. The other four
 * mount once it has drawn, so they never compete with it on a slow
 * connection, and the cycle only moves to a photograph that has loaded.
 * It pauses while the page is hidden. Under Reduce Motion the first
 * photograph stays, and the others are never fetched.
 */
export default function WelcomePhotos({ website = false }: { website?: boolean }) {
  const dark = useIsDarkTheme();
  return <Rotation dark={dark} website={website} key={String(dark)} />;
}

// A new sequence resets image readiness too, even on a slow first load.
function Rotation({ dark, website }: { dark: boolean; website: boolean }) {
  const reduced = useReducedMotion();
  const [fallback, setFallback] = useState(false);
  // On the website the desktop strip shares its files with the hidden
  // mobile layer. Keep the studio opening there to avoid a sixth request.
  const groupOpening = !fallback && (dark || !website);
  const photos = welcomeSequence(dark, groupOpening);
  // The phone's clock is over the photographs, which are dark in both themes.
  useDarkStage();
  const [shown, setShown] = useState(0);
  // A slow photo holds its place. A failed photo can be skipped.
  const [ready, setReady] = useState<ReadonlyMap<number, boolean>>(
    () => new Map()
  );
  const readyRef = useRef(ready);
  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);

  const markReady = useCallback((index: number, loaded = true) => {
    setReady((prev) => {
      if (prev.get(index) === loaded) return prev;
      const next = new Map(prev);
      next.set(index, loaded);
      return next;
    });
  }, []);

  const firstReady = ready.get(0) === true;
  const cycles = firstReady && !reduced;

  useEffect(() => {
    if (!cycles) return;
    let timer: number | undefined;
    const stop = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      stop();
      if (document.hidden) return;
      timer = window.setInterval(() => {
        setShown((current) => {
          for (let step = 1; step < photos.length; step++) {
            const next = (current + step) % photos.length;
            const loaded = readyRef.current.get(next);
            if (loaded !== false) return loaded ? next : current;
          }
          return current;
        });
      }, WELCOME_PHOTO_HOLD_MS);
    };
    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", start);
    };
  }, [cycles, photos.length]);

  return (
    <div className="welcome-photos" aria-hidden="true">
      {photos.map((photo, index) =>
        index === 0 || cycles ? (
          <img
            key={photo.src}
            src={photo.src}
            alt=""
            decoding="async"
            fetchPriority={index === 0 ? "high" : "low"}
            draggable={false}
            className="welcome-photo"
            style={{ objectPosition: photo.focus }}
            data-friends={(!dark && groupOpening && index === 0) || undefined}
            data-shown={index === (reduced ? 0 : shown)}
            data-ready={ready.get(index) === true}
            ref={(img) => {
              // A photograph already in the cache can finish before React
              // attaches onLoad; it counts as loaded all the same.
              if (img?.complete && img.naturalWidth > 0) markReady(index);
            }}
            onLoad={() => markReady(index)}
            onError={() => {
              if (index === 0 && groupOpening) setFallback(true);
              else markReady(index, false);
            }}
          />
        ) : null
      )}
    </div>
  );
}
