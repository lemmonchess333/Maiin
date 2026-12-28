import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, ShieldCheck, X } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { HeroTitle } from "@/components/home/SessionHero";
import RestDayCard from "@/components/home/RestDayCard";
import BreathingGuide from "@/components/home/BreathingGuide";
import WeightScaleDial from "@/components/home/WeightScaleDial";
import TapeFigure from "@/components/progress/TapeFigure";
import FirstLiftMedal from "@/components/workout/FirstLiftMedal";
import MedalReveal from "@/features/challenges/MedalReveal";
import { parseMedal } from "@/features/challenges/medals";
import RaceTicket from "@/features/spaces/RaceTicket";
import { rememberRaceCover } from "@/features/spaces/raceCover";
import { spaceDef } from "@/features/spaces/spaceDefs";
import { spaceEditorialImage } from "@/lib/editorialImages";
import { HOME_PHOTOS } from "@/lib/homePhotos";
import { haptic } from "@/lib/haptic";
import { momentWords } from "@/lib/homeMoment";
import { sites, type Site } from "@/lib/bodyMeasurements";
import SetupTour from "./SetupTour";
import TourRest from "./TourRest";
import TourWeek from "./TourWeek";
import TourGps from "./TourGps";
import TourSocial from "./TourSocial";

const london = spaceDef("london-marathon");
const racePhoto = spaceEditorialImage("london-marathon");
const scenes = [
  ["setup", "Onboarding", "Try a sample plan", HOME_PHOTOS.easy[1]],
  ["lift", "First workout", "See the first lift award", HOME_PHOTOS.full[0]],
  [
    "rest",
    "Between sets",
    "Tap the time to change the rest",
    HOME_PHOTOS.lower[0],
  ],
  [
    "breathing",
    "Breathing guide",
    "Change the scene or pause",
    HOME_PHOTOS.rest[0],
  ],
  ["missed", "One missed day", "Try logging a meal", HOME_PHOTOS.easy[0]],
  ["recovery", "Recovery day", "See the rest day on Home", HOME_PHOTOS.rest[1]],
  [
    "body",
    "Body measurements",
    "Move the scale and tape",
    HOME_PHOTOS.upper[1],
  ],
  [
    "ticket",
    "Race ticket",
    "London Marathon",
    racePhoto ?? HOME_PHOTOS.long[0],
  ],
  ["medal", "Medal upgrade", "Tap the seal to open it", HOME_PHOTOS.tempo[0]],
  [
    "gps",
    "Finding GPS",
    "Try a slow signal or location off",
    HOME_PHOTOS.easy[2],
  ],
  ["social", "Shared weeks", "Slide through twelve weeks", HOME_PHOTOS.easy[3]],
  ["week", "Weekly review", "Explore three sessions", HOME_PHOTOS.full[1]],
] as const;
type Scene = (typeof scenes)[number][0];
const medal = parseMedal("monthly-x", {
  challengeId: "monthly-x",
  name: "November Mileage",
  metric: "total_km",
  type: "monthly",
  tier: "gold",
  value: 52.4,
  goal: 50,
  startDate: "2026-11-01",
  endDate: "2026-12-01",
  earnedAt: "2026-11-27T12:00:00Z",
  reachedAt: {},
});

function BodySample() {
  const [site, setSite] = useState<Site>("Waist");
  const [kg, setKg] = useState(74.5);
  const example = { Chest: 98, Waist: 81, Hips: 96 };
  return (
    <div className="space-y-6">
      <div className="@container relative rounded-2xl bg-card p-4 surface-flat">
        <TapeFigure focus={site} />
        <div className="ml-[50%] grid gap-1 @max-[15rem]:ml-0">
          {sites.map((s) => (
            <Button
              variant="ghost"
              key={s}
              type="button"
              aria-pressed={s === site}
              onClick={() => {
                setSite(s);
                haptic("select");
              }}
              className="min-h-11 flex-col items-start gap-0 rounded-xl px-3 py-2 text-left aria-pressed:bg-teal/10 aria-pressed:ring-1 aria-pressed:ring-teal"
            >
              <span className="block text-sm">{s}</span>
              <span className="font-figure text-h3 font-bold tabular-nums">
                {example[s]}{" "}
                <span className="font-sans text-sm font-medium">cm</span>
              </span>
            </Button>
          ))}
        </div>
      </div>
      <div className="rounded-2xl bg-card p-4 text-center surface-flat">
        <p className="text-sm text-muted-foreground">Sample weight</p>
        <output className="font-figure text-3xl font-extrabold tabular-nums">
          {kg.toFixed(1)}{" "}
          <span className="font-sans text-sm font-medium">kg</span>
        </output>
        <WeightScaleDial
          value={kg}
          minimum={40}
          maximum={150}
          unit="kg"
          onChange={setKg}
        />
      </div>
    </div>
  );
}

function MissedDay() {
  const [done, setDone] = useState(false);
  const { title, line } = momentWords(
    { kind: "streak", was: 3, will: 5 },
    { distanceUnit: "km", load: String, volume: String }
  );
  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-card p-4 text-center surface-flat">
        <ShieldCheck
          className="mx-auto mb-4 size-12 text-lifting-strong"
          aria-hidden
        />
        <div role="status">
          <h3 className="text-xl font-bold">{done ? "5-day streak" : title}</h3>
          <p className="mt-1 text-muted-foreground">
            {done ? "Today’s meal kept the streak going." : line}
          </p>
        </div>
        <div className="mt-6 grid grid-cols-5 gap-1" aria-hidden>
          {["Mon", "Tue", "Wed", "Thu", "Fri"].map((day, index) => (
            <div key={day} className="text-sm">
              <div
                className={
                  index < 3 || (index === 4 && done)
                    ? "mb-2 h-2 rounded-full bg-lifting-fill"
                    : "mb-2 h-2 rounded-full border border-dashed border-muted-foreground"
                }
              />
              {day}
            </div>
          ))}
        </div>
      </div>
      <Button
        variant="nutrition"
        fullWidth
        onClick={() => {
          setDone(!done);
          haptic("light");
        }}
      >
        {done ? "Replay" : "Log a sample meal"}
      </Button>
    </div>
  );
}

function Ticket() {
  const [day, setDay] = useState("24");
  if (!london?.event) return <p>Race details unavailable.</p>;
  return (
    <>
      <RaceTicket event={london.event} photo={racePhoto}>
        <HeroTitle title={london.name} />
      </RaceTicket>
      <p className="mb-2 mt-6 font-semibold">Your race day</p>
      <SegmentedControl
        ariaLabel="Your race day"
        value={day}
        onChange={setDay}
        options={[
          { value: "24", label: "Sat 24 Apr" },
          { value: "25", label: "Sun 25 Apr" },
        ]}
      />
      <p className="mt-4 text-sm text-muted-foreground" role="status">
        Race circle · {day} April 2027
      </p>
    </>
  );
}

export default function DesignTour({
  label,
  onClose,
}: {
  label: string;
  onClose: () => void;
}) {
  const [scene, setScene] = useState<Scene>();
  const [replay, setReplay] = useState(0);
  const id = useId();
  const back = () => setScene(undefined);
  if (scene === "rest") return <TourRest onClose={back} />;
  if (scene === "breathing") return <BreathingGuide onClose={back} />;
  if (scene === "medal" && medal)
    return createPortal(
      <MedalReveal preview medal={medal} onDone={back} />,
      document.body
    );
  const selected = scenes.find(([key]) => key === scene);
  return (
    <Dialog
      open
      onClose={scene ? back : onClose}
      labelledBy={id}
      className="flex h-dvh max-h-dvh w-full max-w-lg flex-col overflow-hidden rounded-none border-0 bg-background p-0 dark:border-0 sm:h-auto sm:max-h-[94dvh] sm:rounded-3xl [&>div]:contents"
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-border px-2 pb-2 pt-[max(var(--safe-top),0.5rem)]">
        {scene && (
          <IconButton
            aria-label="Back to tour"
            icon={<ChevronLeft className="size-5" />}
            onClick={back}
          />
        )}
        <h2 id={id} className="min-w-0 flex-1 px-2 text-h3 font-bold">
          {selected?.[1] ?? "Design tour"}
        </h2>
        <IconButton
          aria-label="Close tour"
          icon={<X className="size-5" />}
          onClick={onClose}
        />
      </header>
      <div
        key={scene}
        className="min-h-0 overflow-y-auto overscroll-contain px-4 pt-4 pb-[calc(1.5rem+var(--safe-bottom))]"
      >
        {!scene ? (
          <>
            <p className="text-sm font-semibold">{label}</p>
            <p className="mt-1 mb-4 text-muted-foreground">
              Try each moment with sample data. Nothing saves to your account.
            </p>
            <ul className="divide-y divide-border rounded-2xl bg-card px-3 surface-flat">
              {scenes.map(([key, title, hint, photo]) => (
                <li key={key}>
                  <Button
                    variant="ghost"
                    type="button"
                    className="flex w-full items-center gap-3 rounded-xl px-0 py-3 text-left font-normal"
                    onClick={(e) => {
                      if (key === "ticket") rememberRaceCover(e);
                      haptic("light");
                      setScene(key);
                    }}
                  >
                    <img
                      className="size-12 shrink-0 rounded-xl object-cover"
                      src={photo}
                      alt=""
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold">
                        {title}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {hint}
                      </span>
                    </span>
                    <ChevronRight
                      className="size-4 text-muted-foreground"
                      aria-hidden
                    />
                  </Button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="mb-4 text-sm text-muted-foreground">
              Design tour · Sample data
            </p>
            {scene === "setup" && <SetupTour onClose={back} />}
            {scene === "lift" && (
              <div className="overflow-hidden text-center">
                <div className="flex h-[min(74vw,298px)] justify-center">
                  <FirstLiftMedal key={replay} celebrate />
                </div>
                <h3 className="mt-6 text-2xl font-bold">Your first lift</h3>
                <p className="mb-6 mt-1 text-muted-foreground">
                  Full Body A · 1,620 kg lifted
                </p>
                <Button fullWidth onClick={() => setReplay((n) => n + 1)}>
                  Replay
                </Button>
              </div>
            )}
            {scene === "body" && <BodySample />}
            {scene === "missed" && <MissedDay />}
            {scene === "recovery" && (
              <RestDayCard
                todayKey="2026-12-31"
                reason="Rest between training days keeps your streak going."
              />
            )}
            {scene === "ticket" && <Ticket />}
            {scene === "gps" && <TourGps onClose={back} />}
            {scene === "social" && <TourSocial onClose={back} />}
            {scene === "week" && <TourWeek />}
          </>
        )}
      </div>
    </Dialog>
  );
}
