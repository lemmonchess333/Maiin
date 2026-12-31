import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import LegalBack from "@/components/legal/LegalBack";
import DisclosureSummary from "@/components/ui/DisclosureSummary";
import { cn } from "@/lib/utils";

/** Scrolls to a section's heading and starts a screen reader there. */
function showHeading(heading: HTMLElement) {
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: "start" });
}

interface LegalPageProps {
  title: string;
  /** The line under the title: when it was last updated. */
  note: string;
  /** A list of the page's sections under the title, for a page many
   *  screens long. */
  contents?: boolean;
  children: ReactNode;
}

/**
 * The shell of the Privacy Policy, the Terms and Support: a bar that stays,
 * with the way back and, once the title has gone under it, the page's name;
 * the title; and, on the long ones, a list of the sections to jump to. The
 * Privacy Policy is about 27 screens long and had neither.
 *
 * The list is read from the page's own headings, so it cannot fall behind
 * them, and it is not in the static copies (`scripts/legal-pages/`), whose
 * words are the document's alone.
 */
export default function LegalPage({
  title,
  note,
  contents = false,
  children,
}: LegalPageProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [titleGone, setTitleGone] = useState(false);
  const [headings, setHeadings] = useState<string[]>([]);
  const { pathname, hash, key } = useLocation();
  const openedBy = useNavigationType();

  // The pages link to each other, and the window keeps its scroll between
  // them: Support opened from far down the Terms showed its last lines. Back
  // is left alone, so it returns to the place it was read from. A link to
  // one section (`/terms#pro`, from the key facts beside a Pro button) opens
  // at its heading, also as the first page of a visit, when the browser
  // looked for the heading before it was drawn.
  useLayoutEffect(() => {
    const back = openedBy === "POP" && key !== "default";
    if (back) return;
    const heading = hash ? document.getElementById(hash.slice(1)) : null;
    if (heading) showHeading(heading);
    else if (openedBy !== "POP") window.scrollTo(0, 0);
  }, [pathname, hash, key, openedBy]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry)
        setTitleGone(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const sectionHeadings = () => [
    ...(bodyRef.current?.querySelectorAll("h2") ?? []),
  ];
  // Before the first paint, so the list does not push the text down.
  useLayoutEffect(() => {
    if (contents)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the headings exist only once drawn
      setHeadings(sectionHeadings().map((h) => h.textContent ?? ""));
  }, [contents]);

  const goTo = (index: number) => {
    const heading = sectionHeadings()[index];
    if (heading) showHeading(heading);
  };

  return (
    <main
      id="main-content"
      className="min-h-screen bg-background pl-[var(--safe-left)] pr-[var(--safe-right)]"
    >
      <div className="max-w-md md:max-w-lg lg:max-w-2xl mx-auto px-[16px] pb-10">
        <div
          className={cn(
            "sticky top-0 z-20 -mx-[16px] flex items-center justify-between gap-2 border-b px-[16px] pt-[var(--safe-top)] pushed-nav-bar motion-safe:transition-colors duration-150",
            titleGone ? "border-border/50" : "border-transparent"
          )}
        >
          <LegalBack />
          <span
            aria-hidden="true"
            className="pointer-events-none min-w-0 truncate text-sm font-bold"
          >
            {titleGone ? title : ""}
          </span>
          {/* As wide as the way back, so the name is centred. */}
          <span className="w-[32px] shrink-0" aria-hidden="true" />
        </div>

        <div className="pt-2">
          <h1
            ref={titleRef}
            className="text-h1 font-extrabold text-foreground break-words"
          >
            {title}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{note}</p>
        </div>

        {headings.length > 0 && (
          <details className="group mt-5 rounded-2xl bg-card px-4 surface-flat">
            <DisclosureSummary className="text-base font-semibold">
              Contents
            </DisclosureSummary>
            <ol className="pb-2">
              {headings.map((heading, index) => (
                <li key={heading} className="row-divider [--row-end:0px]">
                  <button
                    type="button"
                    onClick={() => goTo(index)}
                    className="flex min-h-[44px] w-full items-center rounded-md py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {heading}
                  </button>
                </li>
              ))}
            </ol>
          </details>
        )}

        <div
          ref={bodyRef}
          className="mt-6 max-w-prose space-y-6 text-body leading-relaxed break-words text-foreground/80 [&_h2]:scroll-mt-[calc(var(--safe-top)+60px)] [&_h2]:rounded-md [&_h2]:outline-none"
        >
          {children}
        </div>
      </div>
    </main>
  );
}
