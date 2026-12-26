/** Mockup only: Home, from the Home and Food brief of 26 December. */
import type { ReactNode } from "react";
import { ArrowDown, ChevronRight, List, Play, Plus, X } from "lucide-react";
import BrandMark from "@/components/ui/BrandMark";
import { BodyWeightIcon, StreakIcon, WaterIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import push from "@/assets/home/home-push-incline-press.webp";
import run from "@/assets/home/home-run-city-night.webp";
import underpass from "@/assets/welcome/welcome-5-underpass.webp";
import pullUp from "@/assets/welcome/welcome-4-pull-up.webp";
import { Btn, Card, Dial, Face, Macros, Move, Pill, StatusBar, TabBar, Title } from "./kit";

const light = () => !document.documentElement.classList.contains("dark");
const START = 560;

function Hero({ h = START, going, days = 12 }: { h?: number; going?: boolean; days?: number }) {
  return (
    <div className={cn("relative", light() && "overflow-hidden rounded-b-[28px]")} style={{ height: h + 20 }}>
      <div className="absolute inset-0 bg-[#0e0e11]" />
      <img src={push} alt="" className="absolute inset-x-0 top-0 h-[560px] w-full object-cover" style={{ objectPosition: "50% 30%" }} />
      <div
        className="absolute inset-x-0 top-0 h-[580px]"
        style={{
          background:
            "linear-gradient(to top, hsl(250 24% 9%) 0 22%, hsl(250 24% 9% / .74) 36%, hsl(250 24% 9% / 0) 58%), linear-gradient(to bottom, hsl(240 10% 6% / .7) 0, hsl(240 10% 6% / 0) 24%)",
        }}
      />
      <div className="absolute inset-x-4 top-[56px] flex items-center gap-2 text-white">
        <BrandMark className="h-[19px] text-white" />
        <span className="flex-1 text-[17px] font-bold">Sat 26 Dec</span>
        <span className="flex h-9 items-center gap-1.5 rounded-full border border-white/12 bg-black/45 px-3 text-[16px] font-bold">
          <StreakIcon filled className="size-[18px] text-[#9b93ee]" /> {days}
        </span>
        <Face who="jo" className="size-9" />
      </div>
      <div className="absolute inset-x-4 text-white" style={{ bottom: 20 }}>
        {going ? (
          <>
            <p className="flex items-center gap-2 text-[17px] font-semibold">
              <span className="size-[9px] rounded-full bg-[#9b93ee]" /> In progress
            </p>
            <Title size={58} className="mt-2">
              Push A
            </Title>
            <div className="mt-3 flex items-center gap-3">
              <div className="flex-1">
                <p className="text-[17px] font-bold">Bench Press · 60 kg × 8</p>
                <p className="mt-0.5 text-[16px] text-white/80">Set 3 of 4</p>
              </div>
              <Move id="bench-press" className="-my-3 h-[70px] w-[92px]" />
            </div>
            <div className="mt-3.5 flex items-center gap-3">
              <span className="block h-[4px] flex-1 overflow-hidden rounded-full bg-white/18">
                <span className="block h-full w-[44%] rounded-full bg-[linear-gradient(90deg,#7b72e9,#b9b2ff)]" />
              </span>
              <span className="text-[15px] font-semibold">7/16 sets · 18:24</span>
            </div>
          </>
        ) : (
          <>
        <p className="flex items-center gap-2 text-[17px] font-semibold">
          <span className="size-[9px] rounded-full bg-[#9b93ee]" /> Chest, shoulders and triceps · about 58 min
        </p>
        <Title size={58} className="mt-2">
          Push A
        </Title>
        <p className="mt-3 text-[17px] font-bold">Bench Press 80 kg × 8</p>
        <p className="mt-0.5 text-[16px] text-white/80">= Same as last time</p>
          </>
        )}
        <div className="mt-4 flex gap-2.5">
          <span className="flex h-[52px] flex-1 items-center justify-center gap-2.5 rounded-full bg-white text-[17px] font-semibold text-black">
            <Play className="size-[17px] fill-current" /> {going ? "Resume workout" : "Start workout"}
          </span>
          {!going && (
            <span className="flex size-[52px] items-center justify-center rounded-full border border-white/12 bg-white/12">
              <List className="size-[22px]" />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function Second() {
  return (
    <Card className="mb-3 flex items-center gap-3 p-2.5">
      <img src={run} alt="" className="size-[52px] rounded-[13px] object-cover" style={{ objectPosition: "50% 22%" }} />
      <div className="flex-1">
        <p className="text-[14px] font-semibold text-running-strong">Also today</p>
        <p className="text-[17px] font-bold leading-tight">
          Easy run <span className="font-medium text-muted-foreground">· 25 min</span>
        </p>
      </div>
      <ChevronRight className="mr-1.5 size-5 text-muted-foreground" />
    </Card>
  );
}

/* Their week card (the owner's pick, 26 December): a heading, the count
   beside it, brighter bars and more air. Ours adds the split day. */
const BAR: Record<string, string> = {
  both: "bg-[linear-gradient(90deg,var(--l)_50%,var(--r)_50%)]",
  lift: "bg-(--l)",
  run: "bg-(--r)",
  rest: "bg-muted-foreground/22",
  nextlift: "border-2 border-(--l) bg-background",
  nextrun: "border-2 border-(--r) bg-background",
  laterlift: "border-2 border-(--l)/65 bg-background",
  laterrun: "border-2 border-(--r)/65 bg-background",
};
function Week({ two, runDay }: { two?: boolean; runDay?: boolean }) {
  const d = runDay
    ? ["both", "rest", "lift", "run", "rest", "nextrun", "laterlift"]
    : ["both", "rest", "lift", "run", "rest", two ? "two" : "nextlift", "laterrun"];
  return (
    <Card className="px-[18px] pb-4 pt-[18px] [--l:hsl(var(--lifting))] [--r:hsl(var(--running))] dark:[--l:#9484f6] dark:[--r:#ef8197]">
      <div className="flex items-baseline justify-between">
        <p className="text-[19px] font-bold leading-none">This week</p>
        <p className="text-[16px] leading-none text-muted-foreground">4 of {two ? 7 : 6} sessions</p>
      </div>
      <p className="mt-2 text-[15px] leading-none text-muted-foreground">Pull A on Monday</p>
      <div className="mt-3.5 flex justify-between">
        {["M", "T", "W", "T", "F", "S", "S"].map((l, i) => (
          <span key={i} className="flex w-[42px] flex-col items-center gap-2 text-[16px] font-medium text-muted-foreground">
            <span className={cn("flex size-[27px] items-center justify-center", i === 5 && "rounded-full bg-foreground font-bold text-background")}>{l}</span>
            {d[i] === "two" ? (
              <span className="flex h-[15px] w-full">
                <span className="flex-1 rounded-l-full border-2 border-r-0 border-(--l) bg-background" />
                <span className="flex-1 rounded-r-full border-2 border-l-0 border-(--r) bg-background" />
              </span>
            ) : (
              <span className={cn("h-[15px] w-full rounded-full", BAR[d[i]])} />
            )}
          </span>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-border pt-3.5 text-[16px]">
        <span className="text-muted-foreground">Food logged on 5 days</span>
        <span className="flex items-center gap-1 font-semibold">
          Weekly review <ChevronRight className="size-[18px]" />
        </span>
      </div>
    </Card>
  );
}

function FoodCard() {
  return (
    <Card className="mt-3 p-4">
      <div className="flex items-center justify-between">
        <p className="text-[18px] font-bold">Food</p>
        <Pill tone="food" className="h-11 px-4 text-[16px]">
          <Plus className="size-[18px]" /> Log food
        </Pill>
      </div>
      <div className="mt-2.5 flex items-center gap-3.5">
        <Dial size={112} share={0.5} w={14} ticks>
          <span className="text-[25px] font-bold leading-none">1,190</span>
          <span className="mt-0.5 text-[13px] text-muted-foreground">kcal left</span>
        </Dial>
        <Macros p="105" c="122" f="31" left bars={[42, 53, 52]} className="flex-1 gap-2.5 [&_p]:whitespace-nowrap" />
      </div>
    </Card>
  );
}

function Wave({ h }: { h: string }) {
  return (
    <svg viewBox="0 0 400 200" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 w-full text-teal" style={{ height: h }} fill="currentColor">
      <path opacity=".2" d="M0 14C60 2 120 2 200 13s150 10 200-3v190H0Z" />
      <path opacity=".26" d="M0 10c70 11 130 12 200 3s140-12 200 1v186H0Z" />
    </svg>
  );
}

function Tiles({ water = "half", hidden }: { water?: "half" | "zero" | "added"; hidden?: boolean }) {
  return (
    <div className="mt-3 flex gap-3">
      <Card className="relative h-[150px] flex-1 overflow-hidden p-3.5">
        {water !== "zero" && <Wave h={water === "added" ? "58%" : "46%"} />}
        <div className="relative flex h-8 items-center justify-between">
          <span className="flex items-center gap-1.5 text-[16px] font-semibold">
            <WaterIcon filled className="size-[16px] text-teal" /> Water
          </span>
          {water !== "zero" && (
            <span className="-mr-1.5 flex h-8 items-center gap-0.5 whitespace-nowrap rounded-full bg-teal px-2.5 text-[14px] font-bold text-teal-foreground">
              <Plus className="size-3.5" strokeWidth={3} /> 250 ml
            </span>
          )}
        </div>
        <p className="relative mt-1 whitespace-nowrap text-[26px] font-bold leading-tight">
          {water === "zero" ? "0" : water === "added" ? "1.25" : "1"}
          <span className="text-[15px] font-medium text-foreground/75"> {water === "zero" ? "ml" : "L"} of 2 L</span>
        </p>
        {water === "added" && (
          <p className="relative mt-1 text-[14px] font-medium">
            +250 ml <b className="ml-1 underline underline-offset-2">Undo</b>
          </p>
        )}
        {water === "zero" && (
          <div className="absolute inset-x-3 bottom-3 flex gap-2">
            {["250 ml", "500 ml"].map((x) => (
              <span key={x} className="flex h-10 flex-1 items-center justify-center rounded-full bg-teal/12 text-[15px] font-semibold text-teal">
                {x}
              </span>
            ))}
          </div>
        )}
      </Card>
      <Card className="relative h-[150px] flex-1 p-3.5">
        <div className="flex h-8 items-center justify-between">
          <span className="flex items-center gap-1.5 text-[16px] font-semibold">
            <BodyWeightIcon className="size-[16px] text-muted-foreground" /> Weight
          </span>
          <span className="-mr-1.5 flex size-8 items-center justify-center rounded-full bg-muted chip-edge">
            <Plus className="size-4" />
          </span>
        </div>
        {hidden ? (
          <p className="mt-1 flex items-center gap-1.5 whitespace-nowrap text-[18px] font-bold leading-tight">
            <ArrowDown className="size-[17px] text-muted-foreground" /> Trending down
          </p>
        ) : (
          <p className="mt-1 text-[26px] font-bold leading-tight">
            82.1<span className="text-[15px] font-medium text-muted-foreground"> kg</span>
          </p>
        )}
        <p className="text-[14px] text-muted-foreground">Yesterday</p>
        {!hidden && (
          <div className="absolute inset-x-3.5 bottom-3 flex items-center justify-between">
            <svg width="58" height="22" viewBox="0 0 58 22" fill="none" stroke="hsl(var(--muted-foreground))" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 4l10-1 9 6 9-2 9 7 8-3 7 6" />
              <circle cx="54" cy="17" r="2.6" fill="hsl(var(--foreground))" stroke="none" />
            </svg>
            <span className="text-[14px] font-medium">−0.3 kg · 7d</span>
          </div>
        )}
      </Card>
    </div>
  );
}

function Phone({ children, onPhoto, scroll = 0 }: { children: ReactNode; onPhoto?: boolean; scroll?: number }) {
  return (
    <div className="relative h-[852px] w-[393px] overflow-hidden bg-background text-foreground">
      <StatusBar onPhoto={onPhoto} />
      <div style={{ transform: `translateY(${-scroll}px)` }}>{children}</div>
      {scroll > 0 && (
        <div className="absolute inset-x-0 top-0 z-20 h-[62px]" style={{ background: "linear-gradient(to bottom, hsl(250 24% 9%) 82%, hsl(250 24% 9% / 0))" }} />
      )}
      <TabBar active={0} />
    </div>
  );
}
export function Home({ two, water, hidden, going, over, scroll = 0, days }: { days?: number; going?: boolean; over?: ReactNode; two?: boolean; water?: "half" | "zero" | "added"; hidden?: boolean; scroll?: number }) {
  return (
    <Phone onPhoto scroll={scroll}>
      <div className="relative">
        {!light() && <div className="absolute inset-x-0 top-[580px] h-[260px] bg-gradient-to-b from-[hsl(250_24%_9%)] to-transparent" />}
        <Hero going={going} days={days} />
        <div className={cn("relative px-4", light() ? "pt-4" : "pt-1")}>
          {two && <Second />}
          <Week two={two} />
          <FoodCard />
          <Tiles water={water} hidden={hidden} />
          <div className="h-[110px]" />
        </div>
      </div>
      {over}
    </Phone>
  );
}
export const SHgoing = () => <Home going />;
export const SHtop = () => <Home />;
export const SHlow = () => <Home scroll={420} />;
export const SHtwo = () => <Home two />;
export const SHzero = () => <Home scroll={420} water="zero" hidden />;
export const SHadded = () => <Home scroll={420} water="added" />;

/* Light mode with daylight photographs (the Daylight brief). */
type Day = { src: string; up: number; scale?: number; sport: "lift" | "run"; facts: string; name: string; size: number; line: string; sub: string; act: string };
const EASY: Day = { src: underpass, up: 34, sport: "run", facts: "Run · about 30 min", name: "Easy run", size: 54, line: "5:49–6:33 /km", sub: "You can still talk", act: "Start run" };
const PULL: Day = { src: pullUp, up: 62, sport: "lift", facts: "Back and biceps · about 48 min", name: "Pull B", size: 58, line: "Pull-Ups 3 × 8", sub: "↑ 1 rep more than last time", act: "Start workout" };

function DayHero({ d }: { d: Day }) {
  return (
    <div className="relative overflow-hidden rounded-b-[28px] bg-white shadow-[0_1px_0_rgb(0_0_0/.05),0_14px_28px_-20px_rgb(24_24_44/.35)]" style={{ height: START + 20 }}>
      <img src={d.src} alt="" className="absolute left-1/2 max-w-none -translate-x-1/2" style={{ top: -d.up, width: 393 * (d.scale ?? 1) }} />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(to bottom, rgb(255 255 255 / 0) 232px, rgb(255 255 255 / .3) 292px, rgb(255 255 255 / .68) 344px, rgb(255 255 255 / .88) 388px, rgb(255 255 255 / .97) 436px, #fff 480px), linear-gradient(to bottom, rgb(255 255 255 / .72) 0, rgb(255 255 255 / .5) 84px, rgb(255 255 255 / 0) 132px)",
        }}
      />
      <div className="absolute inset-x-4 top-[56px] flex items-center gap-2">
        <BrandMark className="h-[19px] text-foreground" />
        <span className="flex-1 text-[17px] font-bold">Sat 26 Dec</span>
        <span className="flex h-9 items-center gap-1.5 rounded-full bg-white/85 px-3 text-[16px] font-bold shadow-[0_0_0_.5px_rgb(0_0_0/.1)]">
          <StreakIcon filled className="size-[18px] text-lifting" /> 12
        </span>
        <Face who="jo" className="size-9" />
      </div>
      <div className="absolute inset-x-4" style={{ bottom: 20 }}>
        <p className="flex items-center gap-2 text-[17px] font-semibold">
          <span className={cn("size-[9px] rounded-full", d.sport === "run" ? "bg-running" : "bg-lifting")} /> {d.facts}
        </p>
        <Title size={d.size} className="mt-2 !text-foreground">
          {d.name}
        </Title>
        <p className="mt-3 text-[17px] font-bold">{d.line}</p>
        <p className="mt-0.5 text-[16px] text-foreground/75">{d.sub}</p>
        <div className="mt-4 flex gap-2.5">
          <span className="flex h-[52px] flex-1 items-center justify-center gap-2.5 rounded-full bg-foreground text-[17px] font-semibold text-background">
            <Play className="size-[17px] fill-current" /> {d.act}
          </span>
          <span className="flex size-[52px] items-center justify-center rounded-full bg-muted">
            <List className="size-[22px]" />
          </span>
        </div>
      </div>
    </div>
  );
}
const DayHome = ({ d, scroll = 0 }: { d: Day; scroll?: number }) => (
  <div className="relative h-[852px] w-[393px] overflow-hidden bg-background text-foreground">
    <StatusBar />
    <div style={{ transform: `translateY(${-scroll}px)` }}>
      <DayHero d={d} />
      <div className="px-4 pt-4">
        <Week runDay={d.sport === "run"} />
        <FoodCard />
        <Tiles />
      </div>
    </div>
    <TabBar active={0} />
  </div>
);
export const SHeasy = () => <DayHome d={EASY} />;
export const SHpull = () => <DayHome d={PULL} />;

/* Only when another workout is started over an unfinished one, or a draft
   is recovered: Home's Resume goes straight to the next set. */
export const SHask = () => (
  <div className="relative">
    <Home />
    <div className="absolute inset-0 z-40 bg-black/70" />
    <div className="absolute inset-x-0 bottom-0 z-50 rounded-t-[28px] bg-background px-4 pb-7 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]">
      <span className="mx-auto mb-3 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
      <div className="flex items-start gap-3">
        <div className="flex-1 pt-1">
          <h2 className="text-[26px] font-bold leading-tight">Resume Legs A?</h2>
          <p className="mt-1 text-[16px] text-muted-foreground">7/16 sets · 18:24 · 2,940 kg lifted</p>
        </div>
        <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <X className="size-[19px]" strokeWidth={2.4} />
        </span>
      </div>
      <Card className="mt-4 flex items-center gap-4 p-3.5">
        <Move id="squat" className="h-[84px] w-[108px]" />
        <div>
          <p className="text-[15px] font-semibold text-lifting-strong">Next · set 3 of 4</p>
          <p className="text-[20px] font-bold leading-tight">Squat</p>
          <p className="text-[17px] font-semibold">90 kg × 6</p>
        </div>
      </Card>
      <Btn className="mt-4">
        <Play className="size-[17px] fill-current" /> Resume workout
      </Btn>
      <p className="mt-2 flex h-11 items-center justify-center text-[15px] font-medium text-destructive-strong">Discard workout…</p>
    </div>
  </div>
);
