import type { SiteDayKey, WeekPlace } from "@/website/chrome/useWeekPlace";

const DAYS: readonly {
  key: SiteDayKey;
  id: string;
  letter: string;
  name: string;
  sport: "lift" | "run" | "food" | "rest";
}[] = [
  { key: "mon", id: "monday", letter: "M", name: "Monday", sport: "lift" },
  { key: "tue", id: "tuesday", letter: "T", name: "Tuesday", sport: "run" },
  { key: "wed", id: "wednesday", letter: "W", name: "Wednesday", sport: "run" },
  { key: "thu", id: "thursday", letter: "T", name: "Thursday", sport: "rest" },
  { key: "fri", id: "friday", letter: "F", name: "Friday", sport: "food" },
  { key: "sat", id: "saturday", letter: "S", name: "Saturday", sport: "run" },
  { key: "sun", id: "sunday", letter: "S", name: "Sunday", sport: "rest" },
];

/**
 * Home's week in the header: the app's own week strip, where each day is a
 * link to that day on the page. A day's bar fills once it has been
 * reached, and the day being read is a circle.
 *
 * On a phone a day is 26 by 44 px, over WCAG's 24 and under our 44: seven
 * days, the mark and the button share 361 px, and every day is also
 * reached by scrolling and from the week at the top of the page.
 */
export default function WeekStrip({ place }: { place: WeekPlace }) {
  const now = DAYS.findIndex((day) => day.key === place.day);
  return (
    <nav aria-label="Days on this page" className="site-days">
      {DAYS.map((day, i) => (
        <a
          key={day.key}
          href={`#${day.id}`}
          aria-label={day.name}
          aria-current={i === now ? "location" : undefined}
          data-sport={day.sport}
          data-reached={i <= now ? "" : undefined}
        >
          <span aria-hidden="true">{day.letter}</span>
          <i aria-hidden="true" />
        </a>
      ))}
    </nav>
  );
}
