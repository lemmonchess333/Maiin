/** Mockup only: the Food set, from the Home and Food brief of 26 December. */
import type { ReactNode } from "react";
import { BookOpen, Camera, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Mic, PenLine, Plus, Send, Settings, ShoppingBag, Trash2, X } from "lucide-react";
import WaterContainerIcon from "@/components/home/WaterContainerIcon";
import { LiftIcon, RunIcon, WaterIcon } from "@/components/icons/TroposIcons";
import type { FoodArtKind } from "@/lib/foodArt.data";
import { cn } from "@/lib/utils";
import { Card, Dial, Food, Macros, Pill, StatusBar, TabBar } from "./kit";

export function Shell({ children, scroll = 0, over, dock, top, lift = 0 }: { children: ReactNode; top?: ReactNode; lift?: number; scroll?: number; over?: ReactNode; dock?: ReactNode }) {
  return (
    <div className="relative h-[852px] w-[393px] overflow-hidden bg-background text-foreground">
      <div className="px-4" style={{ transform: `translateY(${-scroll}px)`, paddingTop: 56 + lift }}>
        {children}
        <div className="h-[130px]" />
      </div>
      {scroll > 0 && <div className="absolute inset-x-0 top-0 h-[60px] bg-gradient-to-b from-background from-80% to-transparent" />}
      <StatusBar />
      {top}
      {dock}
      <TabBar active={2} />
      {over && (
        <>
          <div className="absolute inset-0 z-40 bg-black/65" />
          <div className="absolute inset-x-0 bottom-0 z-50 rounded-t-[28px] bg-background px-4 pb-9 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]">
            <span className="mx-auto mb-4 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
            {over}
          </div>
        </>
      )}
    </div>
  );
}

const Top = ({ field }: { field?: ReactNode }) => (
  <>
    <div className="flex h-11 items-center">
      <ChevronLeft className="-ml-1 size-6" />
      <p className="ml-2 text-[18px]">
        <b>Today</b> <span className="text-muted-foreground">Sat 26 Dec</span>
      </p>
      <ChevronRight className="ml-2 size-5 text-muted-foreground" />
      <Settings className="ml-auto size-[22px]" />
    </div>
    <div className="relative mt-1 flex justify-center">
      <Dial size={272} share={0.5} w={12} ticks>
        <span className="text-[54px] font-bold leading-none">1,190</span>
        <span className="mt-1.5 flex items-center gap-1 text-[16px] text-muted-foreground">
          kcal left of 2,350 <ChevronsUpDown className="size-4" />
        </span>
      </Dial>
      <span className="absolute bottom-0 flex items-center gap-1 text-[16px] font-medium">
        Details <ChevronRight className="size-4" />
      </span>
    </div>
    <div className="mt-6 flex justify-between">
      {["M", "T", "W", "T", "F", "S", "S"].map((l, i) => (
        <span key={i} className="flex w-[46px] flex-col items-center gap-2 text-[16px] font-medium text-muted-foreground">
          <span className={cn("flex size-[27px] items-center justify-center", i === 5 && "rounded-full bg-foreground font-bold text-background", i === 6 && "opacity-50")}>{l}</span>
          <span className={cn("h-[15px] w-full overflow-hidden rounded-full bg-muted-foreground/22", i === 5 && "outline-[1.5px] outline-offset-2 outline-foreground", i === 6 && "opacity-50")}>
            <span className="block h-full rounded-full bg-nutrition" style={{ width: `${[100, 97, 100, 94, 90, 50, 0][i]}%` }} />
          </span>
        </span>
      ))}
    </div>
    <Macros p="105" c="122" f="31" left bars={[42, 53, 52]} className="mt-5 [&_p:first-child]:text-[16px] [&_p:nth-child(2)]:text-[21px]" />
    {field ?? (
      <div className="mt-4 flex h-[54px] items-center gap-3 rounded-[18px] bg-card px-4 text-[17px] text-muted-foreground surface-flat">
        <PenLine className="size-[19px]" /> <span className="flex-1">Try “200g chicken”</span> <Mic className="size-[21px]" />
        <Camera className="size-[23px] text-nutrition-strong" />
      </div>
    )}
  </>
);

function Meal({ kind, name, kcal, meta, macros, last }: { kind: FoodArtKind; name: string; kcal: string; meta: string; macros: string; last?: boolean }) {
  return (
    <div className="flex items-center gap-3.5">
      <Food kind={kind} className="size-[52px] rounded-[14px] bg-card" />
      <div className={cn("flex flex-1 items-center py-3", !last && "border-b border-border")}>
        <div className="flex-1">
          <p className="text-[17px] font-semibold leading-snug">{name}</p>
          <p className="text-[15px] text-muted-foreground">
            <b className="text-[17px] text-foreground">{kcal}</b> kcal · {meta}
          </p>
          <p className="text-[14px] text-muted-foreground">{macros}</p>
        </div>
        <Plus className="mx-3 size-[21px] text-nutrition-strong" />
        <Trash2 className="size-[20px] text-muted-foreground" />
      </div>
    </div>
  );
}
function Train({ sport, name, meta, note }: { sport: "run" | "lift"; name: string; meta: string; note: string }) {
  const I = sport === "run" ? RunIcon : LiftIcon;
  return (
    <div className="flex items-center gap-3.5">
      <span className={cn("flex size-[52px] shrink-0 items-center justify-center rounded-[14px]", sport === "run" ? "bg-running/13 text-running-strong" : "bg-lifting/13 text-lifting-strong")}>
        <I className="size-[24px]" />
      </span>
      <div className="flex flex-1 items-center border-b border-border py-3">
        <div className="flex-1">
          <p className="text-[16px] font-medium leading-snug text-foreground/85">{name}</p>
          <p className="text-[14px] leading-snug text-muted-foreground">{meta}</p>
          <p className="text-[14px] leading-snug text-muted-foreground">{note}</p>
        </div>
        <ChevronRight className="size-5 text-muted-foreground/80" />
      </div>
    </div>
  );
}
const Fits = () => (
  <div className="mt-2.5 flex h-[46px] items-center gap-2 px-1.5">
    <p className="flex-1 text-[16px] font-medium text-foreground/85">What fits today?</p>
    <span className="flex">
      {(["eggs", "protein", "plate"] as const).map((k, i) => (
        <Food key={k} kind={k} className={cn("size-[30px] rounded-full bg-card ring-2 ring-background", i > 0 && "-ml-2")} />
      ))}
    </span>
    <ChevronRight className="size-[18px] text-muted-foreground" />
  </div>
);
const Log = ({ fri }: { fri?: boolean }) => (
  <>
    <div className={cn("flex items-baseline justify-between", fri ? "mt-6" : "mt-3.5")}>
      <h2 className="text-[20px] font-bold">{fri ? "Friday’s log" : "Today’s log"}</h2>
      <p className="text-[16px] text-muted-foreground">
        <b className="text-foreground">{fri ? "2,090" : "1,160"}</b> kcal
      </p>
    </div>
    <div className="mt-1">
      {fri && <Meal kind="protein" name="Beef chilli and rice" kcal="735" meta="Dinner · 19:19" macros="55g P · 79g C · 22g F" />}
      <Meal kind="salad" name="Tuna and bean salad" kcal="575" meta="Lunch · 13:13" macros="38g P · 68g C · 17g F" />
      {!fri && <Train sport="lift" name="Push A" meta="58 min · 310 kcal · 11:20" note="Refuelled after" />}
      {!fri && <Train sport="run" name="Long run" meta="13.5 km · 81 min · 864 kcal · 09:26" note="Post-run · top up carbs & fluids" />}
      <Meal kind="bowl" name="Oats, whey and berries" kcal="585" meta="Breakfast · 07:10" macros="38g P · 70g C · 17g F" last />
    </div>
  </>
);
const Below = () => (
  <>
    <Card className="mt-3 px-4 py-3.5">
      <div className="flex items-center gap-2">
        <WaterIcon filled className="size-[19px] text-teal" />
        <p className="flex-1 text-[17px]">
          <b>1 L</b> <span className="text-muted-foreground">of 2 L</span>
        </p>
        {["250 ml", "500 ml"].map((x) => (
          <Pill key={x} tone="water" className="h-10 gap-0.5 px-3.5">
            <Plus className="size-4" /> {x}
          </Pill>
        ))}
      </div>
      <span className="mt-3 block h-2 overflow-hidden rounded-full bg-muted-foreground/22">
        <span className="block h-full w-1/2 rounded-full bg-teal" />
      </span>
    </Card>
    <Card className="mt-3 flex h-[58px] items-center gap-3 px-4">
      <BookOpen className="size-[20px] text-nutrition-strong" />
      <p className="flex-1 text-[17px] font-semibold">My foods and recipes</p>
      <ChevronRight className="size-5 text-muted-foreground" />
    </Card>
  </>
);
export const Page = ({ fri }: { fri?: boolean }) => (
  <>
    <Top />
    {!fri && <Fits />}
    <Log fri={fri} />
    <Below />
  </>
);

export const SFtop = () => (
  <Shell>
    <Page />
  </Shell>
);
export const SFlog = () => (
  <Shell scroll={456}>
    <Page />
  </Shell>
);
function Found({ kind, name, sub, log, last }: { kind: FoodArtKind; name: string; sub: string; log?: boolean; last?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <Food kind={kind} className="size-[48px]" />
      <div className={cn("flex min-h-[68px] flex-1 items-center gap-2", !last && "border-b border-border")}>
        <div className="flex-1">
          <p className="text-[17px] font-semibold leading-snug">{name}</p>
          <p className="text-[14px] text-muted-foreground">{sub}</p>
        </div>
        {log ? (
          <Pill tone="food" className="h-10 px-4 text-[16px]">
            <Plus className="size-[17px]" /> Log
          </Pill>
        ) : (
          <ChevronRight className="mr-1 size-5 text-muted-foreground" />
        )}
      </div>
    </div>
  );
}
export const SFadd = () => (
  <Shell scroll={300}>
    <Top
      field={
        <>
          <div className="mt-4 flex h-[54px] items-center gap-3.5 rounded-[18px] border-2 border-nutrition bg-card px-4 text-[17px]">
            <span className="flex-1">
              oat
              <span className="ml-0.5 inline-block h-5 w-0.5 translate-y-1 bg-nutrition" />
            </span>
            <X className="size-[20px] text-muted-foreground" />
            <Camera className="size-[23px] text-nutrition-strong" />
            <Send className="size-[21px] text-nutrition-strong" />
          </div>
          <Card className="mt-2.5 px-3.5 pb-1 pt-3.5">
            <p className="text-[15px] font-semibold text-muted-foreground">Yours</p>
            <Found kind="bowl" name="Oats, whey and berries" sub="1 bowl · 585 kcal · 38g P" log />
            <Found kind="bowl" name="Overnight oats" sub="160g · 365 kcal · 22g P" log last />
            <p className="mt-1.5 border-t border-border pt-3 text-[15px] font-semibold text-muted-foreground">More</p>
            <Found kind="drink" name="Oat milk" sub="240ml · 120 kcal · 3g P" />
            <Found kind="bowl" name="Oatmeal" sub="234g cooked · 150 kcal · 5g P" last />
          </Card>
          <p className="mt-3 text-center text-[14px] text-muted-foreground">Tap a food to change how much</p>
        </>
      }
    />
  </Shell>
);

const SheetHead = ({ title, sub }: { title: ReactNode; sub?: ReactNode }) => (
  <div className="flex items-start">
    <div className="flex-1">
      <h2 className="text-[24px] font-bold leading-tight">{title}</h2>
      {sub && <p className="mt-1.5 text-[16px] leading-snug text-muted-foreground">{sub}</p>}
    </div>
    <span className="flex size-10 items-center justify-center rounded-full bg-muted">
      <X className="size-5" />
    </span>
  </div>
);
export const SFmine = () => (
  <Shell
    scroll={300}
    over={
      <>
        <SheetHead title="My foods and recipes" sub="Save a food or recipe once, then log it in one tap." />
        <div className="mt-5 flex gap-3">
          {(
            [
              ["New food", Plus],
              ["New recipe", BookOpen],
            ] as const
          ).map(([t, I]) => (
            <span key={t} className="flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-muted text-[17px] font-semibold chip-edge">
              <I className="size-[19px]" /> {t}
            </span>
          ))}
        </div>
        <Card className="mt-3 flex items-center gap-3.5 px-4 py-3.5">
          <ShoppingBag className="size-[22px] text-nutrition-strong" />
          <div className="flex-1">
            <p className="text-[17px] font-semibold">Grocery list</p>
            <p className="text-[14px] text-muted-foreground">Made from your recipes</p>
          </div>
          <ChevronRight className="size-5 text-muted-foreground" />
        </Card>
      </>
    }
  >
    <Page />
  </Shell>
);
export const SFwater = () => (
  <Shell
    scroll={500}
    over={
      <>
        <SheetHead title="Water · Fri 25 Dec" />
        <p className="mt-1 text-[34px] font-bold leading-none">
          1.25 <span className="text-[18px] font-medium text-muted-foreground">L of 2 L</span>
        </p>
        <span className="mt-3 block h-2.5 overflow-hidden rounded-full bg-muted-foreground/22">
          <span className="block h-full w-[62.5%] rounded-full bg-teal" />
        </span>
        <div className="mt-4 flex gap-2.5">
          {(
            [
              ["glass", "250", 32],
              ["bottle", "500", 36],
              ["large", "750", 40],
            ] as const
          ).map(([t, v, s]) => (
            <Card key={t} className="flex h-[92px] flex-1 flex-col items-center justify-end gap-1.5 pb-3 text-teal">
              <WaterContainerIcon type={t} size={s} />
              <span className="text-[17px] font-bold text-foreground">
                {v} <span className="text-[14px] font-medium text-muted-foreground">ml</span>
              </span>
            </Card>
          ))}
        </div>
        <p className="mt-3.5 flex items-center justify-between text-[17px] font-medium">
          Other amount <ChevronDown className="size-5 text-muted-foreground" />
        </p>
        <h3 className="mt-4 border-t border-border pt-4 text-[17px] font-bold">Drinks on Fri 25 Dec</h3>
        {(
          [
            ["500 ml", "18:35"],
            ["500 ml", "14:30"],
            ["250 ml", "09:15"],
          ] as const
        ).map(([a, t], i) => (
          <div key={t} className={cn("flex h-[54px] items-center gap-3", i < 2 && "border-b border-border")}>
            <WaterIcon filled className="size-[18px] text-teal" />
            <p className="flex-1 text-[17px] font-semibold">
              {a} <span className="ml-1 text-[15px] font-normal text-muted-foreground">{t}</span>
            </p>
            <Trash2 className="size-[20px] text-muted-foreground" />
          </div>
        ))}
      </>
    }
  >
    <Page fri />
  </Shell>
);
