import { useEffect, useState } from "react";

export type SiteDayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface WeekPlace {
  day: SiteDayKey;
  /** The day stands on a dark ground, so the header over it does too. */
  dark: boolean;
}

/** The line a day has to cross to be the day being read: just under the
 *  header, in shares of the window so it holds at any height. */
const LINE = "-12% 0px -87% 0px";

/**
 * Which of Home's days is under the header, or null outside the week.
 * Every day is a section with `data-day` and its name's id (`#monday`),
 * one after another; a dark one has the class `dark`. One observer reads
 * them, so nothing runs while the page scrolls inside a day.
 */
export function useWeekPlace(on: boolean): WeekPlace | null {
  const [place, setPlace] = useState<WeekPlace | null>(null);
  useEffect(() => {
    if (!on || typeof IntersectionObserver === "undefined") return;
    const crossing = new Set<Element>();
    const watch = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) crossing.add(entry.target);
          else crossing.delete(entry.target);
        }
        // Two at once is the moment between days: the later one.
        const day = [...document.querySelectorAll<HTMLElement>("[data-day]")]
          .filter((el) => crossing.has(el))
          .at(-1);
        setPlace((was) => {
          if (!day) return null;
          const next = {
            day: day.dataset.day as SiteDayKey,
            dark: day.classList.contains("dark"),
          };
          return was?.day === next.day && was.dark === next.dark ? was : next;
        });
      },
      { rootMargin: LINE }
    );
    for (const el of document.querySelectorAll("[data-day]")) watch.observe(el);
    return () => watch.disconnect();
  }, [on]);
  return on ? place : null;
}
