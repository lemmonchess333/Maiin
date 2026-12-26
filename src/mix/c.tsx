/** Mockup only: studies 87 to 100, theirs and ours put together. */
import {
  Activity,
  BellOff,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudUpload,
  EyeOff,
  FileWarning,
  Footprints,
  Globe,
  HeartPulse,
  History,
  Lock,
  Mail,
  MapPin,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Settings,
  Shield,
  Trophy,
  Users,
  Utensils,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import BrandMark from "@/components/ui/BrandMark";
import {
  BodyWeightIcon,
  FoodIcon,
  LiftIcon,
  PropsIcon,
  RunIcon,
  StreakIcon,
} from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { HEALTH_CONSENT_COPY as HC } from "@/lib/healthConsent";
import crew from "@/assets/home/home-run-street-crew.webp";
import place from "./assets/place.png";
import route from "./assets/route.png";
import {
  Bars,
  Big,
  Btn,
  Card,
  Disc,
  Face,
  H,
  Head,
  Move,
  Page,
  Photo,
  Pill,
  Round,
  Row,
  Seg,
  Stats,
  Switch,
  Title,
} from "./kit";

const Go = () => <ChevronRight className="size-5 shrink-0 text-muted-foreground" />;

export const S87 = () => (
  <Page
    foot={
      <>
        <Btn>
          <RefreshCw className="size-[19px]" /> Try again now
        </Btn>
        <Btn kind="text" className="mt-1">
          Back to the app
        </Btn>
      </>
    }
  >
    <Head title="Saving" close />
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-semibold text-warning-strong">Safe on this phone</p>
        <span className="flex items-center gap-1.5 text-[15px] font-medium text-success-strong">
          <Wifi className="size-4" /> Online
        </span>
      </div>
      <p className="mt-2 text-[56px] font-bold leading-none">3</p>
      <p className="mt-1 text-[19px] font-semibold">changes not backed up yet</p>
      <div className="mt-4 flex h-3 gap-1.5">
        <span className="flex-1 rounded-full bg-running" />
        <span className="flex-1 rounded-full bg-nutrition" />
        <span className="flex-1 rounded-full bg-lifting/35" />
      </div>
    </Card>
    <H right="2 changes">Didn’t save</H>
    <Card>
      <Row lead={<Disc tone="run" I={RunIcon} />} title="5.0 km run" sub="Today 18:32" right={<Pill>Retry</Pill>} />
      <Row lead={<Disc tone="food" I={FoodIcon} />} title="Salmon and rice" sub="Today 13:05" right={<Pill>Retry</Pill>} last />
    </Card>
    <H right="Goes by itself">Waiting</H>
    <Card>
      <Row lead={<Disc tone="lift" I={LiftIcon} />} title="Push A" sub="16 sets · trying again soon" right={<Clock className="size-5 text-muted-foreground" />} last />
    </Card>
    <p className="mt-4 text-[15px] leading-snug text-muted-foreground">
      You can keep using Tropos. Don’t delete the app until these are saved.
    </p>
  </Page>
);

export const S88 = () => (
  <Page photo>
    <div className="relative -mx-4 h-[384px] overflow-hidden">
      <img src={route} alt="" className="absolute inset-x-0 top-0 w-full" />
      <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-background via-background/80 to-transparent" />
      <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-background/70 to-transparent" />
      <Round I={X} className="absolute left-4 top-[54px]" />
      <div className="absolute inset-x-4 bottom-0 flex items-end justify-between text-white">
        <div>
          <p className="flex items-center gap-2 text-[16px] font-semibold">
            <span className="size-[9px] rounded-full bg-running-strong" /> Long run · today
          </p>
          <Title size={52} className="mt-1">
            13.5 km
          </Title>
        </div>
        <p className="pb-1 text-right text-[16px] font-semibold leading-snug">
          1:20:40
          <br />
          5:59 /km
        </p>
      </div>
    </div>
    <p className="mt-2 flex items-center gap-2 text-[15px] text-muted-foreground">
      <Shield className="size-[17px]" /> The first and last 200 m stay hidden
    </p>
    <div className="mt-3 flex h-[52px] items-center rounded-full bg-card px-5 text-[17px] text-muted-foreground surface-flat">
      How did it feel?
    </div>
    <H>Who can see it?</H>
    <Card>
      <Row lead={<Disc I={Users} />} title="Followers" sub="48 people" go />
      <Row lead={<Disc I={Globe} />} title="Everyone" sub="Shows in Explore too" go />
      <Row lead={<Disc I={Lock} />} title="Just me" sub="Stays in your history" go last />
    </Card>
    <Card className="mt-3 flex items-center gap-3 px-4 py-3">
      <div className="flex-1">
        <p className="text-[17px] font-semibold">Do this every time</p>
        <p className="text-[14px] text-muted-foreground">Off: only this run</p>
      </div>
      <Switch />
    </Card>
    <p className="mt-4 flex items-center gap-2.5 text-[15px] leading-snug text-muted-foreground">
      <WifiOff className="size-5 shrink-0 text-warning-strong" />
      You’re offline. It posts when you’re back.
    </p>
  </Page>
);

export const S89 = () => (
  <Page photo foot={<Btn>Save this zone</Btn>}>
    <div className="relative -mx-4 h-[404px] overflow-hidden">
      <img src={place} alt="" className="absolute inset-x-0 top-0 h-[500px] w-full object-cover object-top" />
      <svg viewBox="0 0 393 404" className="absolute inset-0" fill="none" strokeLinejoin="round" strokeLinecap="round">
        <circle cx="202" cy="205" r="96" fill="white" fillOpacity=".14" stroke="white" strokeWidth="2.5" />
        <path d="M202 205 232 172 257 140 262 131" stroke="hsl(var(--running))" strokeWidth="6" strokeDasharray="1 11" />
        <path d="M262 131 292 85 347 5 352-8" stroke="hsl(var(--running))" strokeWidth="6" />
        <circle cx="202" cy="205" r="9" fill="black" stroke="white" strokeWidth="4" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-background to-transparent" />
      <Round I={X} className="absolute left-4 top-[54px]" />
      <span className="absolute right-4 top-[54px] flex h-11 items-center gap-2 rounded-full bg-black/60 px-4 text-[15px] font-semibold text-white">
        <Lock className="size-[17px]" /> Only you see this
      </span>
    </div>
    <div className="flex items-center gap-2.5">
      <MapPin className="size-6 text-muted-foreground" />
      <h1 className="flex-1 text-[28px] font-bold">Home</h1>
      <Pencil className="size-5 text-muted-foreground" />
    </div>
    <p className="mt-0.5 text-[16px] text-muted-foreground">Drag the map to move it</p>
    <H>Hide route ends within</H>
    <Seg options={["200 m", "500 m", "750 m", "1 km"]} on={1} />
    <Card className="mt-4 p-4">
      <p className="text-[17px] font-semibold">What others see</p>
      <p className="mt-1 text-[16px] leading-snug text-muted-foreground">
        A run that starts or ends in the circle is shown from its edge. A run that only passes through is shown whole.
      </p>
    </Card>
  </Page>
);

export const S90 = () => (
  <Page>
    <Head title="Notifications" close right={<Settings className="size-6" />} />
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <Face who="omar" className="size-[58px]" />
        <div className="flex-1">
          <p className="text-[19px] font-bold leading-tight">Omar Haddad</p>
          <p className="mt-0.5 text-[15px] text-muted-foreground">Wants to follow you · 6 h ago</p>
        </div>
      </div>
      <div className="mt-3.5 flex gap-2.5">
        <Btn className="h-[46px] flex-1">Accept</Btn>
        <Btn kind="quiet" className="h-[46px] flex-1">
          Decline
        </Btn>
      </div>
    </Card>
    <H>Today</H>
    <Card>
      <Row
        lead={<Face who="jo" />}
        title="Jo gave you props"
        sub="Long run · 24 min ago"
        right={<PropsIcon className="size-6 text-running-strong" />}
      />
      <Row lead={<Face who="alex" />} title="Alex commented" sub="“Nice finish on that last hill”" go />
      <Row lead={<Disc tone="warn" I={Trophy} />} title="3rd in your league" sub="You move up to Silver" go last />
    </Card>
    <H>Earlier</H>
    <Card>
      <Row
        lead={<Face who="nina" />}
        title="Nina gave you props"
        sub="Push A · yesterday"
        right={<PropsIcon className="size-6 text-lifting-strong" />}
      />
      <Row lead={<Face who="dan" />} title="Dan followed you" sub="Monday" right={<Pill>Follow</Pill>} last />
    </Card>
  </Page>
);

const GRID = [
  "...L.R...L.R",
  ".L...R.L....",
  "..R.L..R..L.",
  "L..R...L.R..",
  ".R..L.R...RL",
  "R..L.R..L.R.",
  "..R...R.R..R",
];
export const S91 = () => (
  <Page photo tab={3}>
    <Photo src={crew} h={300} pos="50% 14%">
      <Round I={ChevronLeft} className="absolute left-4 top-[54px]" />
      <Round I={MoreHorizontal} className="absolute right-4 top-[54px]" />
      <div className="absolute inset-x-4 bottom-0 text-white">
        <Title size={48}>Nina Falk</Title>
        <div className="mt-2.5 flex items-center gap-2.5">
          <Face who="nina" className="size-[42px] ring-2 ring-white/80" />
          <p className="flex-1 text-[15px] font-medium">48 followers · 61 following</p>
          <span className="rounded-full bg-white px-4 py-2 text-[15px] font-semibold text-black">Following</span>
        </div>
      </div>
    </Photo>
    <H className="mt-4" right="Last 12 weeks">
      Shared sessions
    </H>
    <Card className="p-3.5">
      <div className="flex justify-between">
        {Array.from({ length: 12 }, (_, c) => (
          <span
            key={c}
            className={cn("flex w-[25px] flex-col items-center gap-[7px] rounded-full py-1.5", c === 10 && "outline-2 outline-foreground")}
          >
            {GRID.map((r, i) => (
              <span key={i} className="flex size-[13px] items-center justify-center">
                {r[c] === "R" ? (
                  <span className="size-[12px] rounded-full bg-running" />
                ) : r[c] === "L" ? (
                  <span className="size-[10.5px] rotate-45 rounded-[2px] bg-lifting" />
                ) : (
                  <span className="size-[5px] rounded-full bg-muted-foreground/35" />
                )}
              </span>
            ))}
          </span>
        ))}
      </div>
      <div className="mt-3 flex items-center border-t border-border pt-3">
        <span className="flex size-10 items-center justify-center rounded-full bg-muted">
          <ChevronLeft className="size-5" />
        </span>
        <div className="flex-1 text-center">
          <p className="text-[17px] font-bold">14–20 December</p>
          <p className="flex items-center justify-center gap-1.5 text-[14px] text-muted-foreground">
            <span className="size-2 rounded-full bg-running" /> 2 runs
            <span className="ml-1.5 size-[7px] rotate-45 bg-lifting" /> 1 lift
          </p>
        </div>
        <span className="flex size-10 items-center justify-center rounded-full bg-muted">
          <ChevronRight className="size-5" />
        </span>
      </div>
    </Card>
    <Card className="mt-3">
      <Row lead={<Disc tone="run" I={RunIcon} />} title="Easy run" sub="Saturday" right={<b className="text-[17px]">6.2 km</b>} />
      <Row lead={<Disc tone="run" I={RunIcon} />} title="Tempo run" sub="Friday" right={<b className="text-[17px]">8.0 km</b>} last />
    </Card>
  </Page>
);

const V = [87, 87, 89, 89, 72, 91, 91, 91, 94, 94, 94, 99, 99];
export const S92 = () => {
  const X = (i: number) => 8 + (i * 290) / 12;
  const Y = (v: number) => 142 - ((v - 70) * 132) / 32;
  const line = V.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join("");
  return (
    <Page>
      <Head title="Bench Press" right={<MoreHorizontal className="size-6" />} />
      <Seg small options={["Progress", "Form", "Leaderboard"]} on={0} />
      <Card className="relative mt-3.5 p-4">
        <Move id="bench-press" className="absolute right-3 top-3 h-[92px] w-[120px]" />
        <p className="text-[15px] font-semibold text-lifting-strong">Mon 7 Dec · Push</p>
        <Big n="94" unit="kg" className="mt-1.5 text-[52px]" />
        <p className="mt-2 text-[16px]">
          Estimated max · <span className="font-semibold text-lifting-strong">up 7 kg</span> since 28 Sep
        </p>
        <svg viewBox="0 0 329 150" className="mt-4 w-full overflow-visible" fill="none">
          <defs>
            <linearGradient id="g" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="hsl(var(--lifting))" stopOpacity=".5" />
              <stop offset="1" stopColor="hsl(var(--lifting))" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[80, 90, 100].map((v) => (
            <g key={v}>
              <path d={`M0 ${Y(v)}H302`} stroke="hsl(var(--border))" />
              <text x="329" y={Y(v) + 4} textAnchor="end" fontSize="12" fill="hsl(var(--muted-foreground))">
                {v}
              </text>
            </g>
          ))}
          <path d={`${line}L${X(12)} 150L${X(0)} 150Z`} fill="url(#g)" />
          <path d={line} stroke="hsl(var(--lifting))" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
          <path d={`M${X(10)} 0V150`} stroke="hsl(var(--foreground))" strokeDasharray="3 4" opacity=".6" />
          <circle cx={X(10)} cy={Y(94)} r="7.5" fill="hsl(var(--lifting))" stroke="hsl(var(--foreground))" strokeWidth="3" />
          <circle cx={X(11)} cy={Y(99)} r="6" fill="#F5C542" stroke="hsl(var(--card))" strokeWidth="2" />
        </svg>
        <div className="mt-2.5 flex justify-between text-[14px] font-medium text-muted-foreground">
          {["23 Nov", "30 Nov", "7 Dec", "14 Dec", "21 Dec"].map((d, i) => (
            <span key={d} className={cn("rounded-full px-2.5 py-1.5", i === 2 && "bg-foreground font-semibold text-background")}>
              {d}
            </span>
          ))}
        </div>
      </Card>
      <Card className="mt-3">
        <Row lead={<Disc tone="lift" I={LiftIcon} />} title="4 × 77.5 kg × 8" sub="Open this workout" go last />
      </Card>
      <Seg small className="mt-3" options={["1M", "3M", "6M", "1Y", "All"]} on={1} />
      <Card className="mt-3 p-4">
        <Stats
          items={[
            ["Best max", "99", "kg"],
            ["Heaviest", "82.5", "kg"],
            ["Most in a day", "1,980", "kg"],
          ]}
        />
      </Card>
    </Page>
  );
};

export const S93 = () => (
  <Page tab={4}>
    <div className="flex h-11 items-center justify-between">
      <h1 className="text-[32px] font-bold">Progress</h1>
      <span className="flex size-11 items-center justify-center rounded-full bg-card surface-flat">
        <CalendarDays className="size-[21px]" />
      </span>
    </div>
    <Seg small className="mt-3" options={["Week", "Month", "Year", "All"]} on={1} />
    <h2 className="mt-5 text-[30px] font-bold leading-[1.1]">
      You’re <span className="text-lifting-strong">stronger</span> and <span className="text-running-strong">faster</span> this month
    </h2>
    <div className="mt-5 space-y-3">
      {(
        [
          ["Running", "57 km · 8 runs", RunIcon, "run", [40, 0, 90, 0, 62, 0, 100], "bg-running"],
          ["Lifting", "12 lifts · 3 new bests", LiftIcon, "lift", [70, 0, 82, 0, 76, 100, 0], "bg-lifting"],
          ["Food", "", FoodIcon, "food", null, ""],
          ["Body", "82.3 kg · down 1.1 kg", BodyWeightIcon, "water", [100, 90, 84, 78, 70, 66, 58], "bg-teal"],
        ] as const
      ).map(([n, s, I, t, v, k]) => (
        <Card key={n} className="flex h-[78px] items-center gap-3 px-3.5">
          <Disc tone={t} I={I} className="size-[46px]" />
          <div className="flex-1">
            <p className="text-[19px] font-bold leading-tight">{n}</p>
            {s ? (
              <p className="mt-0.5 text-[15px] text-muted-foreground">{s}</p>
            ) : (
              <span className="mt-2 block h-3 w-28 rounded-full bg-muted-foreground/20" />
            )}
          </div>
          {v ? <Bars v={[...v]} tone={k} /> : <span className="h-7 w-[72px] rounded-lg bg-muted-foreground/15" />}
          <Go />
        </Card>
      ))}
    </div>
    <Card className="mt-3 flex h-[70px] items-center gap-3 px-3.5">
      <Disc I={CalendarDays} />
      <div className="flex-1">
        <p className="text-[17px] font-semibold">Weekly review</p>
        <p className="text-[14px] text-muted-foreground">Last week · 6 sessions</p>
      </div>
      <Go />
    </Card>
  </Page>
);

export const S94 = () => {
  const logged = [7, 9, 10, 11, 13, 14, 16, 17];
  return (
    <Page foot={<Btn kind="quiet">See your badges</Btn>}>
      <Head title="Your streak" close />
      <div className="flex items-center justify-center gap-2">
        <StreakIcon className="size-[60px] fill-lifting text-lifting-strong" />
        <p className="text-[74px] font-bold leading-none">12</p>
        <p className="self-end pb-2 text-[22px] font-semibold text-muted-foreground">days</p>
      </div>
      <div className="mt-3.5 px-1">
        <span className="block h-2 overflow-hidden rounded-full bg-muted">
          <span className="block h-full w-[86%] rounded-full bg-lifting" />
        </span>
        <p className="mt-2 text-center text-[16px]">
          <b>2 days</b> to your two-week badge
        </p>
      </div>
      <Card className="mt-4 px-3 pb-3 pt-2.5">
        <div className="mb-1 flex items-center justify-between">
          <ChevronLeft className="m-2 size-5" />
          <p className="text-[18px] font-bold">November 2026</p>
          <ChevronRight className="m-2 size-5 text-muted-foreground" />
        </div>
        <div className="grid grid-cols-7 gap-y-[5px] text-center text-[16px] font-semibold">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i} className="pb-1 text-[14px] font-medium text-muted-foreground">
              {d}
            </span>
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {Array.from({ length: 30 }, (_, i) => {
            const d = i + 1;
            const on = logged.includes(d);
            const cov = [8, 12, 15].includes(d);
            return (
              <span
                key={d}
                className={cn(
                  "mx-auto flex size-[37px] items-center justify-center rounded-full",
                  on && "bg-lifting-fill text-white",
                  cov && "border-2 border-lifting",
                  d === 18 && "bg-foreground text-background",
                  d === 15 && "outline-2 outline-offset-2 outline-foreground",
                  !on && !cov && d !== 18 && "text-muted-foreground"
                )}
              >
                {d}
              </span>
            );
          })}
        </div>
      </Card>
      <Card className="mt-3 p-4">
        <p className="text-[17px] font-semibold">Sunday 15 November</p>
        <p className="mt-0.5 text-[16px] text-muted-foreground">A rest day in your plan, so your streak kept going.</p>
      </Card>
    </Page>
  );
};

export const S95 = () => (
  <Page foot={<Btn>Open Health settings</Btn>}>
    <Head title="Apple Health" />
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <Disc tone="warn" I={CloudUpload} className="size-[50px]" />
        <div>
          <p className="text-[21px] font-bold leading-tight">2 runs are waiting</p>
          <p className="mt-0.5 text-[15px] text-muted-foreground">Both are saved in Tropos</p>
        </div>
      </div>
      <p className="mt-3 text-[16px] leading-snug">
        Let Tropos add workouts in your Health settings, and they’ll go across.
      </p>
    </Card>
    <H>Into Tropos</H>
    <Card>
      <Row lead={<Disc tone="ok" I={Footprints} />} title="Steps" sub="Updated at 09:40" right={<b className="text-[19px]">6,430</b>} />
      <Row lead={<Disc tone="run" I={RunIcon} />} title="Runs from your watch" sub="Added as they arrive" right={<Switch on />} />
      <Row lead={<Disc tone="run" I={HeartPulse} />} title="Heart rate" sub="No reading yet" last go />
    </Card>
    <H>Out to Apple Health</H>
    <Card>
      <Row lead={<Disc tone="warn" I={Activity} />} title="Workouts and runs" sub="Waiting for you to allow it" last right={<Switch on held />} />
    </Card>
    <p className="mt-3.5 text-[15px] leading-snug text-muted-foreground">
      In Health: your photo, then Apps, then Tropos.
    </p>
  </Page>
);

export const S96 = () => (
  <Page>
    <Head title="Notifications" />
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <Disc tone="warn" I={BellOff} className="size-[50px]" />
        <div>
          <p className="text-[20px] font-bold leading-tight">Your iPhone is blocking these</p>
          <p className="mt-0.5 text-[15px] text-muted-foreground">Your times are kept</p>
        </div>
      </div>
      <Btn className="mt-4 h-[48px]">Open iPhone Settings</Btn>
    </Card>
    <H right="On hold">Reminders</H>
    <Card>
      <Row lead={<Disc tone="lift" I={LiftIcon} />} title="Workouts" sub="18:00 on training days" right={<Switch on held />} />
      <Row lead={<Disc tone="food" I={Utensils} />} title="Meals" sub="12:30 and 19:00" right={<Switch on held />} />
      <Row lead={<Disc tone="lift" I={StreakIcon} />} title="Streak" sub="20:00, if you haven’t logged" right={<Switch on held />} />
      <Row lead={<Disc I={CalendarDays} />} title="Weekly review" sub="Off" right={<Switch held />} last />
    </Card>
    <H right="On hold">People</H>
    <Card>
      <Row lead={<Disc I={PropsIcon} />} title="Props and comments" right={<Switch on held />} />
      <Row lead={<Disc I={Users} />} title="Follow requests" right={<Switch on held />} last />
    </Card>
  </Page>
);

export const S97 = () => (
  <Page>
    <Head title="Units and appearance" />
    <Card className="p-4">
      <p className="mb-2.5 text-[15px] font-medium text-muted-foreground">How your figures look</p>
      <Stats
        items={[
          ["Long run", "13.5", "km"],
          ["Pace", "5:59", "/km"],
          ["Leg Press", "180", "kg"],
        ]}
      />
    </Card>
    <H>Units</H>
    <Card>
      {(
        [
          ["Body weight", ["kg", "lb", "st"]],
          ["Lifting", ["kg", "lb"]],
          ["Distance", ["km", "mi"]],
          ["Height", ["cm", "ft"]],
        ] as const
      ).map(([n, o], i) => (
        <Row key={n} title={n} last={i === 3} right={<Seg small className="w-[180px]" options={[...o]} on={0} />} />
      ))}
    </Card>
    <H>Theme</H>
    <div className="flex gap-3">
      {(
        [
          ["System", "linear-gradient(115deg,#f2f2f5 50%,#0e0e11 50%)"],
          ["Light", "#f2f2f5"],
          ["Dark", "#0e0e11"],
        ] as const
      ).map(([n, bg], i) => (
        <span key={n} className="flex-1 text-center">
          <span
            className={cn("relative block h-[92px] overflow-hidden rounded-[20px] border border-border", i === 2 && "outline-[3px] outline-offset-2 outline-foreground")}
            style={{ background: bg }}
          >
            <span
              className="absolute inset-x-3 bottom-3 h-[26px] rounded-lg"
              style={{ background: i === 1 ? "#fff" : i === 2 ? "#26262c" : "linear-gradient(90deg,#fff 50%,#26262c 50%)" }}
            />
            <span className="absolute left-3 top-3 h-3 w-9 rounded-full bg-lifting" />
            <span className="absolute left-3 top-[34px] h-3 w-6 rounded-full bg-running" />
          </span>
          <span className={cn("mt-2 block text-[16px]", i === 2 ? "font-bold" : "text-muted-foreground")}>{n}</span>
        </span>
      ))}
    </div>
    <Card className="mt-4">
      <Row lead={<Disc I={EyeOff} />} title="Hide my weight" sub="Show the trend, not the number" right={<Switch />} last />
    </Card>
  </Page>
);

export const S98 = () => (
  <Page
    foot={
      <>
        <Btn>See your runs</Btn>
        <Btn kind="text" className="mt-1">
          Choose other files
        </Btn>
      </>
    }
  >
    <Head title="Import" close />
    <Card className="p-4">
      <p className="text-[15px] font-semibold text-running-strong">Runs added</p>
      <Big n="8" unit="of 10 files" className="mt-1.5 text-[60px]" />
      <div className="mt-4 flex gap-1.5">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={cn("h-3 flex-1 rounded-full", i < 8 ? "bg-running" : "bg-warning/55")} />
        ))}
      </div>
      <div className="mt-4 border-t border-border pt-3.5">
        <Stats
          items={[
            ["Distance", "64.2", "km"],
            ["Longest", "14.1", "km"],
            ["From", "3 Oct"],
          ]}
        />
      </div>
    </Card>
    <H right="2 files">Left out</H>
    <Card>
      <Row lead={<Disc tone="warn" I={FileWarning} />} title="commute-by-bike.gpx" sub="A bike ride. Only runs can be added." />
      <Row lead={<Disc tone="warn" I={FileWarning} />} title="park-loop.gpx" sub="There are no times in this file." last />
    </Card>
    <Card className="mt-3">
      <Row lead={<Disc tone="run" I={History} />} title="Training history" sub="Your 8 runs are in there" go last />
    </Card>
  </Page>
);

export const S99 = () => (
  <Page
    foot={
      <>
        <Btn>Back to sign in</Btn>
        <Btn kind="text" className="mt-1">
          Send it again
        </Btn>
      </>
    }
  >
    <div className="flex h-11 items-center gap-2.5">
      <ChevronLeft className="-ml-1 size-6" />
      <BrandMark className="size-6" />
      <span className="text-[19px] font-bold">Tropos</span>
    </div>
    <div className="mt-3 flex justify-center">
      <Move id="overhead-press" className="h-[250px] w-[250px]" />
    </div>
    <h1 className="mt-6 text-center text-[36px] font-bold leading-none">Check your inbox</h1>
    <p className="mx-auto mt-3 max-w-[310px] text-center text-[17px] leading-snug text-muted-foreground">
      If there’s an account for this address, a link to set a new password is on its way.
    </p>
    <Card className="mt-6">
      <Row lead={<Disc I={Mail} />} title="alex@example.com" last right={<span className="text-[16px] font-semibold">Edit</span>} />
    </Card>
    <p className="mt-4 text-center text-[15px] text-muted-foreground">Nothing after a few minutes? Check your spam.</p>
  </Page>
);

export const S100 = () => (
  <Page
    foot={
      <>
        <Btn>{HC.agree}</Btn>
        <Btn kind="text" className="mt-1">
          {HC.decline}
        </Btn>
      </>
    }
  >
    <div className="flex h-11 items-center gap-2.5">
      <BrandMark className="size-6" />
      <span className="text-[19px] font-bold">Tropos</span>
    </div>
    <h1 className="mt-3 text-[36px] font-bold leading-none">{HC.title}</h1>
    <div className="mt-5 space-y-2.5">
      {(
        [
          ["What Tropos stores", HC.stored, HeartPulse, "lift"],
          ["How it’s used", HC.use, Shield, "ok"],
          ["If you change your mind", HC.withdraw, RefreshCw, "warn"],
        ] as const
      ).map(([t, b, I, k]) => (
        <Card key={t} className="flex gap-3 px-4 py-3.5">
          <Disc tone={k} I={I} />
          <div>
            <p className="text-[18px] font-bold leading-tight">{t}</p>
            <p className="mt-1 text-[15px] leading-snug text-muted-foreground">{b}</p>
          </div>
        </Card>
      ))}
    </div>
    <p className="mt-3.5 px-1 text-[14px] leading-snug text-muted-foreground">
      <b className="text-[16px] font-semibold text-foreground underline underline-offset-4">{HC.policy}</b>
      <span className="mt-2 block">
        Tropos counts how the app is used with Google Analytics, to improve it. You can turn this off in Settings › Social &amp; privacy.{" "}
        <b className="font-semibold text-foreground underline underline-offset-2">Turn off</b>
      </span>
    </p>
  </Page>
);
