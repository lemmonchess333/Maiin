import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
} from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { useInBrowser } from "@/website/parts/useInBrowser";

/** What says somebody is at the page. */
const SOMEBODY = [
  "pointermove",
  "pointerdown",
  "touchstart",
  "keydown",
  "scroll",
] as const;

/** Calls `go` once: after the first sign of a person, when the part is
 *  within a screen or so. Returns the way to stop waiting. */
function whenWanted(part: Element, go: () => void) {
  const stop = new AbortController();
  const watch = new IntersectionObserver(
    (seen) => {
      if (!seen.some((entry) => entry.isIntersecting)) return;
      stop.abort();
      go();
    },
    { rootMargin: "800px 0px" }
  );
  stop.signal.addEventListener("abort", () => watch.disconnect());
  for (const event of SOMEBODY)
    window.addEventListener(event, () => watch.observe(part), {
      capture: true,
      passive: true,
      once: true,
      signal: stop.signal,
    });
  return () => stop.abort();
}

const CONTROLS = "button, a, summary, input";
const controls = (part: Element) => [
  ...part.querySelectorAll<HTMLElement>(CONTROLS),
];

/** What a person did to the HTML before its script came: the control a
 *  keyboard is at, the one that was pressed, and the folds left open. */
interface Done {
  focused: number;
  pressed: number;
  open: boolean[];
}

const folds = (part: Element) => [
  ...part.querySelectorAll<HTMLDetailsElement>("details"),
];

/**
 * A part of a page whose HTML is whole from the start and whose script
 * comes later, so a page costs what its first screen needs. Until then the
 * browser keeps the HTML the build wrote, and what a person does to it is
 * done again once the part is working. A script that never comes leaves the
 * words.
 *
 * Its styles belong to the page, which imports them: they are needed
 * before the script is. `id` is the box's, for the page to find it by.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the parts' own props are inferred
export default function later<Part extends ComponentType<any>>(
  id: string,
  load: () => Promise<{ default: Part }>
) {
  type Props = ComponentProps<Part>;
  const Lazy = lazyRetry(load) as unknown as ComponentType<Props>;

  return function Later(props: Props) {
    const box = useRef<HTMLDivElement>(null);
    const inBrowser = useInBrowser();
    /** What the build wrote, or null for a move within the site. */
    const [html] = useState(() =>
      typeof document === "undefined" || inBrowser
        ? null
        : (document.getElementById(id)?.firstElementChild?.innerHTML ?? null)
    );
    const [Working, setWorking] = useState<ComponentType<Props> | null>(null);
    const done = useRef<Done | null>(null);

    useEffect(() => {
      const part = box.current;
      if (html === null || !part) return;
      let gone = false;
      let pressed = -1;
      const keep = (event: MouseEvent) => {
        const control = (event.target as Element).closest("button");
        if (control) pressed = controls(part).indexOf(control);
      };
      part.addEventListener("click", keep);
      const stop = whenWanted(part, () => {
        load().then(
          (loaded) => {
            part.removeEventListener("click", keep);
            if (gone) return;
            done.current = {
              focused: controls(part).indexOf(
                document.activeElement as HTMLElement
              ),
              pressed,
              open: folds(part).map((fold) => fold.open),
            };
            setWorking(() => loaded.default);
          },
          () => undefined
        );
      });
      return () => {
        gone = true;
        stop();
        part.removeEventListener("click", keep);
      };
    }, [html]);

    // The part is new to the page, though it looks the same.
    useEffect(() => {
      const part = box.current;
      const before = done.current;
      if (!Working || !before || !part) return;
      done.current = null;
      folds(part).forEach((fold, i) => {
        fold.open = before.open[i] ?? fold.open;
      });
      const all = controls(part);
      all[before.focused]?.focus({ preventScroll: true });
      all[before.pressed]?.click();
    }, [Working]);

    return (
      <div id={id} ref={box}>
        {html !== null && !Working ? (
          <div
            key="html"
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <div key={html === null ? "html" : "part"}>
            {Working ? (
              <Working {...props} />
            ) : inBrowser ? (
              <Suspense>
                <Lazy {...props} />
              </Suspense>
            ) : (
              <Lazy {...props} />
            )}
          </div>
        )}
      </div>
    );
  };
}
