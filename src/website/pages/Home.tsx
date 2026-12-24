import { useLocation } from "react-router-dom";
import { ArrowRight, Mail, MapPin } from "lucide-react";
import AppStoreBadge from "@/website/AppStoreBadge";
import WebsiteInvite from "@/website/WebsiteInvite";
import type { CoverWordName } from "@/website/art/coverWords";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import type { SiteDayKey } from "@/website/chrome/useWeekPlace";
import CoverWord, { type CoverTone } from "@/website/parts/CoverWord";
import Questions from "@/website/parts/Questions";
import SportPhoto from "@/website/parts/SportPhoto";
import type { SitePhotoName } from "@/website/photos";
import { sitePage } from "@/website/sitePages";
import { useLandingContext } from "@/website/useLandingContext";
import { usePageHead } from "@/website/usePageHead";
import { landingHead } from "@/website/websiteHead";

/** The week's seven chapters. The header's strip finds them by `data-day`
 *  and links to their ids. */
const DAYS: readonly {
  key: SiteDayKey;
  id: string;
  word: CoverWordName;
  tone: CoverTone;
  ground: string;
  photo?: { name: SitePhotoName; alt: string; focus?: string };
  title: string;
  line: string;
}[] = [
  {
    key: "mon",
    id: "monday",
    word: "Monday",
    tone: "lift",
    ground: "site-lavender",
    photo: {
      name: "home-legs-back-squat",
      alt: "A woman under a loaded barbell.",
    },
    title: "Every set starts from your last one",
    line: "Hit the top of the rep range and the bar goes up next time. Tropos works that out, and your warm-up sets with it.",
  },
  {
    key: "tue",
    id: "tuesday",
    word: "Tuesday",
    tone: "run",
    ground: "dark site-dark",
    photo: {
      name: "home-run-tempo",
      alt: "A woman running hard down a dark alley.",
    },
    title: "Your last race sets the pace",
    line: "Easy runs, long runs and faster runs all take their pace from one race time, and they move when you get faster.",
  },
  {
    key: "wed",
    id: "wednesday",
    word: "Wednesday",
    tone: "run",
    ground: "",
    photo: {
      name: "home-run-street-crew",
      alt: "Three women running down a stone street.",
    },
    title: "Easy means you can still talk",
    line: "Most of a running week should feel like this, so the plan keeps it that way. Plan one with your Circle, with a time and a place.",
  },
  {
    key: "thu",
    id: "thursday",
    word: "Thursday",
    tone: "rest",
    ground: "site-white",
    title: "Nothing today",
    line: "It’s in the plan, so it counts: a planned rest day keeps your streak.",
  },
  {
    key: "fri",
    id: "friday",
    word: "Friday",
    tone: "food",
    ground: "",
    title: "Type it, scan it or photograph it",
    line: "Food is on the same plan. Your daily target comes from your goal and your training week, and the log takes one line.",
  },
  {
    key: "sat",
    id: "saturday",
    word: "Saturday",
    tone: "white",
    ground: "dark site-dark",
    photo: {
      name: "home-run-long-forest",
      alt: "A man running through a dark wood.",
    },
    title: "Every run, measured",
    line: "Pace, splits, climb and a map coloured by how fast you went.",
  },
  {
    key: "sun",
    id: "sunday",
    word: "Sunday",
    tone: "ink",
    ground: "",
    title: "The week, added up",
    line: "The next one starts from what you did in this one.",
  },
];

const QUESTIONS = [
  {
    q: "Do I have to do all three?",
    a: "No. Use one, two or all three. A plan can be lifting only, running only or both.",
  },
  {
    q: "Is there an Android app?",
    a: "No. Tropos is an iPhone app.",
  },
];

/**
 * troposfit.com's Home: one week, Monday to Sunday, with the header
 * carrying the days. Every address of the app's own also lands here
 * (App1 Q52), with a line for an invite or a shared Space; the app's Pro
 * page (`/upgrade`) opens Pro.
 */
export default function Home() {
  const { pathname, search } = useLocation();
  const home = sitePage("home");
  usePageHead({
    title: home.title,
    description: home.description,
    ...landingHead(pathname, search),
  });
  const { invite, note } = useLandingContext();

  return (
    <SiteLayout week>
      <section className="site-container pt-8 pb-16 md:pt-14 md:pb-24">
        {note === "space" && (
          <p className="mb-6 flex items-center gap-3 font-semibold">
            <MapPin className="size-5 shrink-0" aria-hidden="true" />
            Get Tropos on your iPhone to open this Space.
          </p>
        )}
        {note === "fromEmail" && (
          <p className="mb-6 flex items-center gap-3 font-semibold">
            <Mail className="size-5 shrink-0" aria-hidden="true" />
            Opened on your iPhone, this link goes straight to the Tropos app.
          </p>
        )}
        {invite && (
          <div className="mb-8 max-w-[34rem]">
            <WebsiteInvite code={invite} />
          </div>
        )}
        <SiteHeadline>
          Lifting, running and food, planned as one week
        </SiteHeadline>
        <div className="mt-6 grid items-end gap-x-16 gap-y-4 md:mt-8 lg:grid-cols-[1fr_auto]">
          <p className="site-lede max-w-[31em] text-muted-foreground">
            Tell Tropos your goal and the days you can train. It lays your lifts
            and runs across one week, and works out how much to eat each day.
          </p>
          <div className="flex flex-wrap items-center gap-x-5">
            <AppStoreBadge />
            <p className="site-small text-muted-foreground">
              Free to download. Pro is optional.
            </p>
          </div>
        </div>
      </section>

      {DAYS.map((day) => (
        <section
          key={day.key}
          id={day.id}
          data-day={day.key}
          aria-labelledby={`${day.id}-title`}
          className={`${day.ground} site-section`}
        >
          <div className="site-container">
            <CoverWord id={`${day.id}-title`} word={day.word} tone={day.tone} />
            <div
              className={`mt-8 grid gap-x-16 gap-y-8 md:mt-14 ${day.photo ? "md:grid-cols-[1fr_1.3fr] md:items-end" : ""}`}
            >
              <div className="max-w-[30em]">
                <h3 className="site-h3">{day.title}</h3>
                <p className="site-lede mt-3 text-muted-foreground">
                  {day.line}
                </p>
              </div>
              {day.photo && (
                <SportPhoto
                  name={day.photo.name}
                  alt={day.photo.alt}
                  focus={day.photo.focus}
                  sizes="(min-width: 768px) 56vw, 100vw"
                  className="site-picture aspect-[4/5] md:aspect-[4/3]"
                />
              )}
            </div>
          </div>
        </section>
      ))}

      <Questions title="Before you download" items={QUESTIONS}>
        <SiteLink to="/help" className="site-link">
          Something else? Help
          <ArrowRight className="size-[18px]" aria-hidden="true" />
        </SiteLink>
      </Questions>

      <GetTheApp
        title="See you Monday"
        line="Or start today. Setup takes a few questions, and your first week is ready at the end of them."
      />
    </SiteLayout>
  );
}
