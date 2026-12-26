/** Mockup only: Home, from the Home and Food brief of 26 December. */
import type { ReactNode } from "react";
import { ArrowDown, ChevronRight, List, Play, Plus } from "lucide-react";
import BrandMark from "@/components/ui/BrandMark";
import { BodyWeightIcon, StreakIcon, WaterIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import push from "@/assets/home/home-push-incline-press.webp";
import run from "@/assets/home/home-run-city-night.webp";
import { Card, Dial, Face, Macros, Pill, StatusBar, TabBar, Title } from "./kit";

const light = () => !document.documentElement.classList.contains("dark");
const START = 560;

function Hero({ h = START }: { h?: number }) {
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
          <StreakIcon filled className="size-[18px] text-[#9b93ee]" /> 12
        </span>
        <Face who="jo" className="size-9" />
      </div>
      <div className="absolute inset-x-4 text-white" style={{ bottom: 20 }}>
        <p className="flex items-center gap-2 text-[17px] font-semibold">
          <span className="size-[9px] rounded-full bg-[#9b93ee]" /> Chest, shoulders and triceps · about 58 min
        </p>
        <Title size={58} className="mt-2">
          Push A
        </Title>
        <p className="mt-3 text-[17px] font-bold">Bench Press 80 kg × 8</p>
        <p className="mt-0.5 text-[16px] text-white/80">= Same as last time</p>
        <div className="mt-4 flex gap-2.5">
          <span className="flex h-[52px] flex-1 items-center justify-center gap-2.5 rounded-full bg-white text-[17px] font-semibold text-black">
            <Play className="size-[17px] fill-current" /> Start workout
          </span>
          <span className="flex size-[52px] items-center justify-center rounded-full border border-white/12 bg-white/12">
            <List className="size-[22px]" />
          </span>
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

const BAR: Record<string, string> = {
  both: "bg-[linear-gradient(90deg,hsl(var(--lifting))_50%,hsl(var(--running))_50%)]",
  lift: "bg-lifting",
  run: "bg-running",
  rest: "bg-muted track-cut",
  nextlift: "border-2 border-lifting",
  nextrun: "border-2 border-running/70",
};
function Week({ two }: { two?: boolean }) {
  const d = ["both", "rest", "lift", "run", "rest", two ? "two" : "nextlift", "nextrun"];
  return (
    <Card className="px-4 pb-3 pt-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[17px]">
          <b className="text-[24px] leading-none">4</b> <span className="text-muted-foreground">of {two ? 7 : 6} sessions</span>
        </p>
        <p className="text-right text-[16px] font-medium">Pull A on Monday</p>
      </div>
      <div className="mt-3 flex justify-between">
        {["M", "T", "W", "T", "F", "S", "S"].map((l, i) => (
          <span key={i} className="flex w-[41px] flex-col items-center gap-1.5 text-[15px] font-medium text-muted-foreground">
            <span className={cn("flex size-[27px] items-center justify-center", i === 5 && "rounded-full bg-foreground font-bold text-background")}>{l}</span>
            {d[i] === "two" ? (
              <span className="flex h-[14px] w-full overflow-hidden rounded-full">
                <span className="flex-1 rounded-l-full border-2 border-r-0 border-lifting" />
                <span className="flex-1 rounded-r-full border-2 border-l-0 border-running" />
              </span>
            ) : (
              <span className={cn("h-[14px] w-full rounded-full", BAR[d[i]])} />
            )}
          </span>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-[16px]">
        <span className="text-muted-foreground">
          Food logged <b className="text-foreground">5</b> of 7 days
        </span>
        <span className="flex items-center gap-1 font-semibold">
          Weekly review <ChevronRight className="size-4" />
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
function Home({ two, water, hidden, scroll = 0 }: { two?: boolean; water?: "half" | "zero" | "added"; hidden?: boolean; scroll?: number }) {
  return (
    <Phone onPhoto scroll={scroll}>
      <div className="relative">
        {!light() && <div className="absolute inset-x-0 top-[580px] h-[260px] bg-gradient-to-b from-[hsl(250_24%_9%)] to-transparent" />}
        <Hero />
        <div className={cn("relative px-4", light() ? "pt-4" : "pt-1")}>
          {two && <Second />}
          <Week two={two} />
          <FoodCard />
          <Tiles water={water} hidden={hidden} />
          <div className="h-[110px]" />
        </div>
      </div>
    </Phone>
  );
}
export const SHtop = () => <Home />;
export const SHlow = () => <Home scroll={380} />;
export const SHtwo = () => <Home two />;
export const SHzero = () => <Home scroll={380} water="zero" hidden />;
export const SHadded = () => <Home scroll={380} water="added" />;
