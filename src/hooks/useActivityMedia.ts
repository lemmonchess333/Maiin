/**
 * A post's photo or map to draw, read through the server
 * (src/lib/activityMedia.ts) as it comes near the screen.
 *
 * An image is held in memory while something on screen shows it, so the
 * full-screen viewer opens with the photo its tile already has. The last
 * one to leave lets it go: nothing is kept on the phone, and the next time
 * the post is shown the server is asked again. It is held for the account
 * that read it, so signing out or changing account drops it.
 *
 * A few are read at a time, in the order they came near, so the ones on
 * screen are not slowed by those below them. One that the network or the
 * server dropped is asked for once more by itself, and again when the
 * connection comes back; a refusal is final.
 */
import { useCallback, useState, useSyncExternalStore } from "react";
import { useUid } from "@/lib/auth";
import { activityMediaRef, readActivityMedia } from "@/lib/activityMedia";

interface Held {
  src?: string;
  failed: boolean;
}

const LOADING: Held = { failed: false };
const FAILED: Held = { failed: true };

/** How far ahead of the screen an image starts loading. */
const AHEAD = "600px 0px";
/** How many are read at once: a post's four photos, its map and the next. */
const AT_ONCE = 6;
/** How long before a dropped read is asked for again. */
const AGAIN_MS = 1500;
/** Answers that asking again soon cannot change. */
const FINAL = [
  "functions/permission-denied",
  "functions/invalid-argument",
  "functions/unauthenticated",
  "functions/resource-exhausted",
];

interface Entry {
  state: Held;
  readers: Set<() => void>;
  /** Asks again for one that was dropped, when the connection returns. */
  again: () => void;
}
const held = new Map<string, Entry>();

/** Reads waiting their turn, each started or let go by itself. */
const waiting: (() => void)[] = [];
let reading = 0;

function next() {
  while (reading < AT_ONCE && waiting.length > 0) waiting.shift()?.();
}

const isFinal = (error: unknown) =>
  FINAL.includes((error as { code?: string } | null)?.code ?? "");

function settle(key: string, state: Held) {
  const entry = held.get(key);
  if (!entry) return;
  if (entry.state.src) URL.revokeObjectURL(entry.state.src);
  entry.state = state;
  for (const changed of entry.readers) changed();
}

function hold(key: string, read: () => Promise<Blob>, changed: () => void) {
  let entry = held.get(key);
  if (!entry) {
    // Bytes that arrive after everyone has left are never made an image.
    const wanted = () => held.get(key) === fresh;
    const dropped = (error: unknown, triesLeft: number) => {
      if (!wanted()) return;
      if (triesLeft > 0 && !isFinal(error)) {
        setTimeout(() => ask(triesLeft - 1), AGAIN_MS);
        return;
      }
      settle(key, FAILED);
      if (!isFinal(error))
        window.addEventListener("online", fresh.again, { once: true });
    };
    const ask = (triesLeft: number) => {
      waiting.push(() => {
        if (!wanted()) return;
        reading += 1;
        read()
          .then(
            (image) => {
              if (wanted())
                settle(key, { src: URL.createObjectURL(image), failed: false });
            },
            (error: unknown) => dropped(error, triesLeft)
          )
          .finally(() => {
            reading -= 1;
            next();
          });
      });
      next();
    };
    const fresh: Entry = {
      state: LOADING,
      readers: new Set(),
      again: () => ask(1),
    };
    entry = fresh;
    held.set(key, fresh);
    ask(1);
  }
  const { readers, again } = entry;
  readers.add(changed);
  return () => {
    readers.delete(changed);
    if (readers.size > 0) return;
    window.removeEventListener("online", again);
    settle(key, LOADING);
    held.delete(key);
  };
}

/**
 * The image at a post's stored `url`: `src` once it is in, `failed` when it
 * may not be seen or could not be read. Put `ref` on the box that holds it
 * and `onError` on the image. `reportId` makes it a moderator's read.
 */
export function useActivityMedia(
  url: string | null | undefined,
  reportId?: string
) {
  const uid = useUid();
  const [near, setNear] = useState(
    () => typeof IntersectionObserver === "undefined"
  );
  const media = activityMediaRef(url);
  const key =
    uid && media
      ? [uid, reportId ?? "", media.activityId, media.kind, media.id].join("/")
      : null;

  const ref = useCallback((box: Element | null) => {
    if (!box || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setNear(true);
      },
      { rootMargin: AHEAD }
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const subscribe = useCallback(
    (changed: () => void) => {
      const wanted = activityMediaRef(url);
      if (!key || !wanted || !near) return () => {};
      return hold(key, () => readActivityMedia(wanted, reportId), changed);
    },
    [key, near, reportId, url]
  );
  const state = useSyncExternalStore(subscribe, () =>
    url && !media ? FAILED : (held.get(key ?? "")?.state ?? LOADING)
  );
  return {
    ref,
    src: state.src,
    failed: state.failed,
    /** Bytes that are not an image. */
    onError: () => {
      if (key) settle(key, FAILED);
    },
  };
}
