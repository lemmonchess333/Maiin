/** Mockup only: studies 74 to 86, theirs and ours put together. */
import {
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  List,
  MapPinOff,
  Mic,
  Minus,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  ScanBarcode,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import BrandMark from "@/components/ui/BrandMark";
import WaterContainerIcon from "@/components/home/WaterContainerIcon";
import {
  BodyWeightIcon,
  FoodIcon,
  LiftIcon,
  RestIcon,
  RunIcon,
  StreakIcon,
  TreadmillIcon,
  WaterIcon,
} from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import intervals from "@/assets/home/home-run-intervals.webp";
import push from "@/assets/home/home-push-incline-press.webp";
import forest from "@/assets/home/home-run-long-forest.webp";
import rigatoni from "@/assets/pro-demo/rigatoni.webp";
import place from "./assets/place.png";
import {
  Big,
  Btn,
  Card,
  Dial,
  Disc,
  Face,
  Food,
  H,
  Head,
  Macros,
  Move,
  Page,
  Photo,
  Pill,
  Round,
  Row,
  Seg,
  Tick,
  Title,
} from "./kit";

function WeekDots({ d }: { d: [string, string, string?][] }) {
  return (
    <div className="flex justify-between">
      {d.map(([n, v, k]) => (
        <span key={n} className="flex w-11 flex-col items-center gap-1.5">
          <span className={cn("text-[14px]", k?.includes("today") ? "font-bold" : "text-muted-foreground")}>{n}</span>
          <span
            className={cn(
              "relative flex size-[36px] items-center justify-center rounded-full text-[16px] font-bold",
              k === "lift" && "bg-lifting-fill text-white",
              k === "run" && "bg-running-fill text-white",
              k === "both" && "bg-[linear-gradient(90deg,hsl(var(--lifting-fill))_50%,hsl(var(--running-fill))_50%)] text-white",
              k === "today both" && "bg-foreground text-background shadow-[0_0_0_2px_hsl(var(--background))]",
              k === "today lift" && "bg-foreground text-background outline-2 outline-offset-2 outline-lifting",
              k === "today run" && "bg-foreground text-background outline-2 outline-offset-2 outline-running",
              k === "next lift" && "border-[1.5px] border-dashed border-lifting",
              k === "next run" && "border-[1.5px] border-dashed border-running"
            )}
          >
            {k === "today both" && (
              <span className="absolute size-[44px] rounded-full bg-[linear-gradient(90deg,hsl(var(--running))_50%,hsl(var(--lifting))_50%)] [mask:radial-gradient(circle,transparent_19.5px,black_20px)]" />
            )}
            {k === "lift" || k === "run" || k === "both" ? <Check className="size-[19px]" strokeWidth={2.6} /> : v}
          </span>
        </span>
      ))}
    </div>
  );
}

function Wave({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 100" preserveAspectRatio="none" className={cn("absolute inset-x-0 bottom-0 w-full text-teal", className)} fill="currentColor">
      <path opacity=".16" d="M0 26C60 4 120 4 200 22s150 18 200-4v82H0Z" />
      <path opacity=".2" d="M0 20c70 18 130 20 200 4s140-20 200 2v74H0Z" />
    </svg>
  );
}

function WaterRow({ v = "1.2 L", of = "of 2.4 L", fill = 50 }) {
  return (
    <Card className="relative mt-2.5 flex h-[60px] items-center overflow-hidden px-3.5">
      <Wave className={fill > 40 ? "h-[62%]" : "h-[35%]"} />
      <WaterIcon className="relative size-[22px] text-teal" />
      <span className="relative ml-2.5 text-[17px] font-semibold">{v}</span>
      <span className="relative ml-1.5 text-[15px] text-muted-foreground">{of}</span>
      <Pill className="relative ml-auto bg-teal/35 text-foreground">
        <Plus className="size-4" /> 250 ml
      </Pill>
    </Card>
  );
}

export const S74 = () => (
  <Page photo tab={0} className="isolate px-4">
    <div className="absolute inset-x-0 top-[360px] -z-10 h-[300px] bg-gradient-to-b from-[hsl(345_26%_9%)] to-transparent" />
    <Photo src={intervals} h={360} pos="50% 9%" fade="345 26% 9%">
      <div className="absolute inset-x-4 top-[56px] flex items-center gap-2 text-white">
        <BrandMark className="size-6 text-white" />
        <span className="flex-1 text-[17px] font-semibold">Wed 18 Nov</span>
        <span className="flex h-9 items-center gap-1.5 rounded-full bg-black/45 px-3 text-[16px] font-bold">
          <StreakIcon className="size-[18px] fill-[#7b72e9] text-[#9b93ee]" /> 12
        </span>
        <Face who="jo" className="size-9" />
      </div>
      <div className="absolute inset-x-4 bottom-0 text-white">
        <p className="flex items-center gap-2 text-[16px] font-semibold">
          <span className="rounded-full bg-white px-2.5 py-1 text-[14px] font-bold text-black">1 of 2</span>
          Run · about 35 min
        </p>
        <div className="mt-2 flex items-end justify-between">
          <Title size={44}>Intervals</Title>
          <span className="mb-0.5 flex h-[32px] items-end gap-[2px]">
            {Array.from({ length: 11 }, (_, i) => (
              <span key={i} className={cn("w-[4px] rounded-[2px]", i % 2 ? "h-[36%] bg-running/60" : "h-full bg-running")} />
            ))}
          </span>
        </div>
        <p className="mt-1.5 text-[16px] font-medium">6 × 400 m · 90 s easy between</p>
        <div className="mt-3 flex gap-2.5">
          <Btn className="flex-1 bg-white text-black">
            <Play className="size-[18px] fill-current" /> Start run
          </Btn>
          <span className="flex size-[52px] items-center justify-center rounded-full bg-white/15">
            <List className="size-6" />
          </span>
        </div>
      </div>
    </Photo>
    <Card className="mt-3 flex items-center gap-3 p-2.5">
      <img src={push} alt="" className="size-[58px] rounded-[13px] object-cover" style={{ objectPosition: "60% 25%" }} />
      <div className="flex-1">
        <p className="text-[14px] font-semibold text-lifting-strong">2 of 2 · Lift</p>
        <p className="text-[18px] font-bold leading-tight">Push A</p>
        <p className="text-[14px]"><b>Bench Press 60 kg × 8</b> <span className="text-muted-foreground">= last time</span></p>
      </div>
      <ChevronRight className="mr-1 size-5 text-muted-foreground" />
    </Card>
    <H className="mt-3.5 mb-1.5" right="Push B on Friday">
      3 of 7 sessions
    </H>
    <WeekDots
      d={[
        ["Mon", "", "both"],
        ["Tue", "", "run"],
        ["Wed", "18", "today both"],
        ["Thu", "19"],
        ["Fri", "20", "next lift"],
        ["Sat", "21", "next run"],
        ["Sun", "22"],
      ]}
    />
    <Card className="mt-3 flex items-center gap-3.5 p-3">
      <Dial size={92} share={0.65} w={17}>
        <span className="text-[21px] font-bold leading-none">840</span>
        <span className="text-[12px] text-muted-foreground">kcal left</span>
      </Dial>
      <div className="flex-1">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[18px] font-bold">Food</p>
          <Pill tone="food" className="h-8 px-3">
            <Plus className="size-4" /> Log
          </Pill>
        </div>
        <Macros p="48" c="99" f="28" bars={[68, 63, 65]} />
      </div>
    </Card>
    <div className="mt-2.5 flex gap-2.5">
      <Card className="relative flex h-[58px] flex-1 items-center overflow-hidden px-3">
        <Wave className="h-[62%]" />
        <WaterIcon className="relative size-5 text-teal" />
        <span className="relative ml-2 text-[17px] font-bold">
          1.2 <span className="text-[14px] font-medium text-muted-foreground">of 2.4 L</span>
        </span>
        <span className="relative ml-auto flex size-9 items-center justify-center rounded-full bg-teal/40">
          <Plus className="size-5" />
        </span>
      </Card>
      <Card className="flex h-[58px] flex-1 items-center px-3">
        <BodyWeightIcon className="size-5 text-muted-foreground" />
        <span className="ml-2 text-[17px] font-bold">
          82.1 <span className="text-[14px] font-medium text-muted-foreground">kg</span>
        </span>
        <span className="ml-auto flex size-9 items-center justify-center rounded-full bg-muted">
          <Plus className="size-5" />
        </span>
      </Card>
    </div>
  </Page>
);

/* ------- food: ours leads ------- */
export const S75 = () => (
  <Page photo foot={<Btn kind="food">Log to lunch · 305 kcal</Btn>}>
    <Photo src={rigatoni} h={388} pos="50% 62%">
      <Round I={X} className="absolute left-4 top-[54px]" />
      <span className="absolute right-4 top-[54px] flex h-11 items-center gap-2 rounded-full bg-black/45 px-4 text-[16px] font-semibold text-white">
        <Camera className="size-5" /> Retake
      </span>
      <div className="absolute inset-x-4 bottom-2">
        <p className="text-[15px] font-medium text-white/80">AI estimate · check the portion</p>
        <h1 className="mt-0.5 flex items-center gap-2 text-[26px] font-bold leading-tight text-white">
          Rigatoni with tomato sauce <Pencil className="size-[19px] shrink-0 opacity-70" />
        </h1>
      </div>
    </Photo>
    <div className="mt-3 flex items-end justify-between">
      <Big n="305" unit="kcal" />
      <p className="pb-1 text-right text-[15px] leading-snug text-muted-foreground">
        <b className="text-foreground">105 left</b> today
        <br />
        after this
      </p>
    </div>
    <Macros p="11" c="49" f="7" className="mt-4" />
    <H className="mt-6">How much did you eat?</H>
    <Seg options={["Half", "All of it", "One and a half"]} on={0} />
    <Card className="mt-4">
      <Row lead={<Disc tone="food" I={Pencil} />} title="Add a detail" sub="“Extra cheese”, “cooked in butter”" go last />
    </Card>
  </Page>
);

export const S76 = () => (
  <Page>
    <Head title="Water" />
    <Card className="relative h-[196px] overflow-hidden p-4">
      <Wave className="h-[58%]" />
      <p className="relative text-[15px] font-medium text-muted-foreground">Today</p>
      <Big n="1.2" unit="L of 2.4 L" className="relative mt-1" />
      <div className="absolute inset-x-4 bottom-4 flex h-[14px] items-center gap-1">
        {[10, 21, 10, 8].map((w, i) => (
          <span key={i} className={cn("rounded-full", i === 1 ? "h-[18px] bg-foreground" : "h-[11px] bg-teal")} style={{ width: `${w}%` }} />
        ))}
        <span className="h-[11px] flex-1 rounded-full bg-white/80" />
      </div>
    </Card>
    <H right="Other amount">Add a drink</H>
    <div className="flex gap-2.5">
      {(
        [
          ["glass", "250", 34],
          ["bottle", "500", 38],
          ["large", "750", 42],
        ] as const
      ).map(([t, v, s]) => (
        <Card key={t} className="flex h-[98px] flex-1 flex-col items-center justify-end gap-1.5 pb-3 text-teal">
          <WaterContainerIcon type={t} size={s} />
          <span className="text-[17px] font-bold text-foreground">
            {v} <span className="text-[14px] font-medium text-muted-foreground">ml</span>
          </span>
        </Card>
      ))}
    </div>
    <H right="4 drinks">Today’s drinks</H>
    <Card className="overflow-hidden">
      {(
        [
          ["200 ml", "15:20"],
          ["250 ml", "13:05"],
          ["500 ml", "10:40"],
          ["250 ml", "08:10"],
        ] as const
      ).map(([a, b], i) => (
        <Row
          key={b}
          className={i === 2 ? "bg-teal/10" : ""}
          lead={<Disc tone="water" I={WaterIcon} />}
          title={a}
          sub={b}
          last={i === 3}
          right={
            i === 2 ? (
              <Pill tone="water">Remove</Pill>
            ) : (
              <Trash2 className="size-5 text-muted-foreground" />
            )
          }
        />
      ))}
    </Card>
  </Page>
);

export const S77 = () => (
  <Page>
    <div className="mb-3 flex h-11 items-center">
      <X className="-ml-1 size-6" />
      <h1 className="ml-2 flex-1 text-[24px] font-bold">Log lunch</h1>
      <span className="text-[15px] text-muted-foreground">
        <b className="text-[17px] text-foreground">1,190</b> kcal left
      </span>
    </div>
    <div className="flex h-[54px] items-center gap-3 rounded-full border-2 border-nutrition bg-card px-4 text-[17px]">
      <Search className="size-5 text-muted-foreground" />
      <span className="flex-1">
        oats<span className="ml-0.5 inline-block h-5 w-0.5 translate-y-1 bg-nutrition" />
      </span>
      <Mic className="size-[21px] text-muted-foreground" />
      <ScanBarcode className="size-[21px] text-muted-foreground" />
      <Camera className="size-[22px] text-nutrition-strong" />
    </div>
    <Seg small className="mt-3" options={["All", "Mine", "Recipes", "Library"]} on={0} />
    <H right="Your usual amount">Yours</H>
    <Card>
      <Row
        lead={<Food kind="bowl" />}
        title="Oats, whey and berries"
        sub="1 bowl · 585 kcal · 38g P"
        right={
          <Pill tone="food">
            <Plus className="size-4" /> Log
          </Pill>
        }
      />
      <Row
        lead={<Food kind="fruit" />}
        title="Apple overnight oats"
        sub="1 jar · 365 kcal · 14g P"
        last
        right={
          <Pill tone="food">
            <Plus className="size-4" /> Log
          </Pill>
        }
      />
    </Card>
    <H right="Choose an amount">Library</H>
    <Card>
      <Row lead={<Food kind="bowl" />} title="Oatmeal" sub="234g cooked · 150 kcal · 5g P" go />
      <Row lead={<Food kind="drink" />} title="Oat milk" sub="240ml · 120 kcal · 3g P" go />
      <Row lead={<Food kind="bowl" />} title="Porridge oats" sub="Quaker · 374 kcal per 100g" go last />
    </Card>
    <p className="mt-3 text-[14px] text-muted-foreground">Tap a food to change the amount first.</p>
  </Page>
);

export const S78 = () => (
  <Page foot={<Btn kind="food">Log 30g · 112 kcal</Btn>}>
    <Head title="Porridge oats" right={<ScanBarcode className="size-6" />} />
    <Card className="flex items-center gap-3.5 p-3.5">
      <Food kind="bowl" className="size-[74px]" />
      <div className="flex-1">
        <p className="text-[15px] text-muted-foreground">Quaker · from the barcode</p>
        <p className="mt-1 text-[16px] font-semibold">374 kcal per 100g</p>
        <p className="text-[15px] text-muted-foreground">11g P · 60g C · 8g F</p>
      </div>
    </Card>
    <h2 className="mt-7 text-center text-[24px] font-bold">How much did you eat?</h2>
    <div className="mt-5 flex items-center justify-between px-3">
      <span className="flex size-[54px] items-center justify-center rounded-full bg-card card-shadow">
        <Minus className="size-6" />
      </span>
      <p className="text-[68px] font-bold leading-none">
        30<span className="ml-1 text-[26px] font-medium text-muted-foreground">g</span>
      </p>
      <span className="flex size-[54px] items-center justify-center rounded-full bg-card card-shadow">
        <Plus className="size-6" />
      </span>
    </div>
    <Seg className="mt-6" options={["30g", "50g", "100g", "200g"]} on={0} />
    <Card className="mt-6 p-4">
      <div className="mb-3 flex items-end justify-between">
        <Big n="112" unit="kcal" />
        <p className="pb-1 text-[15px] text-muted-foreground">
          <b className="text-foreground">298 left</b> after this
        </p>
      </div>
      <Macros p="3" c="18" f="2" />
    </Card>
  </Page>
);

export const S79 = () => (
  <Page
    foot={
      <>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-[14px] text-muted-foreground">One portion · 300g</p>
            <p className="text-[24px] font-bold leading-tight">
              450 <span className="text-[15px] font-medium text-muted-foreground">kcal</span>
            </p>
          </div>
          <p className="text-[16px] font-semibold">24g P · 48g C · 17g F</p>
        </div>
        <div className="flex gap-2.5">
          <Btn kind="quiet" className="flex-1">
            Save recipe
          </Btn>
          <Btn kind="food" className="flex-1">
            Save and log
          </Btn>
        </div>
      </>
    }
  >
    <Head title="Edit recipe" right={<MoreHorizontal className="size-6" />} />
    <Card className="flex items-center gap-4 p-3.5">
      <Food kind="salad" className="size-[84px] bg-transparent" />
      <div className="flex-1">
        <p className="text-[23px] font-bold leading-tight">Garden salad</p>
        <p className="mt-0.5 text-[15px] text-muted-foreground">Whole pot · 1,800 kcal</p>
      </div>
      <Pencil className="size-5 text-muted-foreground" />
    </Card>
    <H
      right={
        <span className="flex items-center gap-1 font-semibold text-foreground">
          <Plus className="size-4" /> Add
        </span>
      }
    >
      Ingredients
    </H>
    <Card>
      <Row lead={<Food kind="salad" />} title="Avocado and leaves" sub="600g · 540 kcal" right={<Trash2 className="size-5 text-muted-foreground" />} />
      <Row lead={<Food kind="grains" />} title="Cooked pasta" sub="440g · 600 kcal" right={<Trash2 className="size-5 text-muted-foreground" />} />
      <Row lead={<Food kind="eggs" />} title="Eggs and dressing" sub="160g · 660 kcal" last right={<Trash2 className="size-5 text-muted-foreground" />} />
    </Card>
    <H className="mt-4">Portions</H>
    <Seg options={["2", "3", "4", "5", "6"]} on={2} />
    <Card className="mt-3">
      <Row title="Cooked weight" sub="Weigh the pot to log bowls by the gram" last right={<span className="text-[18px] font-bold">1,200g</span>} />
    </Card>
  </Page>
);

export const S80 = () => (
  <Page photo tab={0} className="isolate px-4">
    <div className="absolute inset-x-0 top-[310px] -z-10 h-[320px] bg-gradient-to-b from-[hsl(250_24%_11%)] to-transparent" />
    <Photo src={push} h={310} pos="60% 16%" fade="250 24% 11%">
      <div className="absolute inset-x-4 top-[56px] flex items-center gap-2 text-white">
        <BrandMark className="size-6 text-white" />
        <span className="flex-1 text-[17px] font-semibold">Wed 18 Nov</span>
        <span className="flex h-9 items-center gap-1.5 rounded-full bg-black/45 px-3 text-[16px] font-bold">
          <StreakIcon className="size-[18px] fill-[#7b72e9] text-[#9b93ee]" /> 12
        </span>
        <Face who="jo" className="size-9" />
      </div>
      <div className="absolute inset-x-4 bottom-0 text-white">
        <p className="flex items-center gap-2 text-[16px] font-semibold">
          <span className="size-[9px] rounded-full bg-lifting-strong" /> In progress · 18:24
        </p>
        <Title className="mt-1.5">Push A</Title>
      </div>
    </Photo>
    <div className="mt-3 flex items-baseline justify-between text-[16px]">
      <p>
        <b className="text-[20px]">7</b> <span className="text-muted-foreground">of 16 sets</span>
      </p>
      <p>
        <b>2,940</b> <span className="text-muted-foreground">kg lifted</span>
      </p>
    </div>
    <div className="mt-2 flex gap-2">
      {(
        [
          ["overhead-press", 100],
          ["bench-press", 50],
          ["incline-db-press", 0],
          ["cable-fly", 0],
          ["overhead-extension", 0],
        ] as const
      ).map(([id, v]) => (
        <span key={id} className="flex-1">
          <Move id={id} className="h-[44px] w-full" />
          <span className="mt-1.5 block h-[5px] overflow-hidden rounded-full bg-white/12">
            <span className="block h-full rounded-full bg-lifting" style={{ width: `${v}%` }} />
          </span>
        </span>
      ))}
    </div>
    <Card className="mt-4 flex items-center gap-4 p-3.5">
      <Move id="bench-press" className="h-[88px] w-[112px]" />
      <div>
        <p className="text-[15px] font-semibold text-lifting-strong">Up next · set 3 of 4</p>
        <p className="text-[21px] font-bold leading-tight">Bench Press</p>
        <p className="mt-0.5 text-[18px] font-bold">60 kg × 8</p>
      </div>
    </Card>
    <Btn className="mt-4">
      <Play className="size-[18px] fill-current" /> Resume workout
    </Btn>
    <p className="mt-3 text-center text-[16px] font-semibold text-muted-foreground">Discard this workout</p>
    <div className="mt-4">
      <WeekDots
        d={[
          ["Mon", "", "both"],
          ["Tue", "", "run"],
          ["Wed", "18", "today lift"],
          ["Thu", "19"],
          ["Fri", "20", "next lift"],
          ["Sat", "21", "next run"],
          ["Sun", "22"],
        ]}
      />
    </div>
  </Page>
);

const RING: Record<string, string> = {
  "25": "#D4637A",
  "20": "#7B72E9",
  "15": "#E2B04A",
  "10": "#4FB286",
  "5": "#C9C9D2",
  "2.5": "#8E8E99",
  "1.25": "#8E8E99",
};
export const S81 = () => {
  const P = ({ k, h, w, flip }: { k: string; h: number; w: number; flip?: boolean }) => (
    <span
      className={cn("flex items-center justify-center rounded-[5px] font-bold text-white", k === "5" && "text-black")}
      style={{
        height: h,
        width: w,
        background: `linear-gradient(${flip ? 270 : 90}deg, ${RING[k]} 0 78%, rgb(0 0 0 / .28) 78%), ${RING[k]}`,
        fontSize: k === "1.25" ? 0 : 15,
      }}
    >
      {k}
    </span>
  );
  return (
    <Page foot={<Btn>Use 82.5 kg</Btn>}>
      <Head title="Load the bar" close />
      <div className="mt-2 text-center">
        <p className="text-[15px] font-medium text-muted-foreground">Closest you can load</p>
        <p className="mt-1 text-[60px] font-bold leading-none">
          82.5<span className="ml-1.5 text-[24px] font-medium text-muted-foreground">kg</span>
        </p>
        <p className="mt-2 text-[16px]">
          0.5 kg more than <span className="text-muted-foreground">your 82 kg target</span>
        </p>
      </div>
      <div className="relative mt-6 flex h-[156px] items-center justify-center">
        <span className="absolute h-[13px] w-[352px] rounded-full bg-gradient-to-b from-[#f0f0f4] via-[#a9a9b4] to-[#6b6b76]" />
        <span className="relative flex w-[330px] items-center justify-between">
          <span className="flex items-center gap-[3px]">
            <P k="1.25" h={52} w={12} />
            <P k="5" h={84} w={22} />
            <P k="25" h={150} w={42} />
            <span className="h-[30px] w-[11px] rounded-sm bg-[#83838f]" />
          </span>
          <span className="flex items-center gap-[3px]">
            <span className="h-[30px] w-[11px] rounded-sm bg-[#83838f]" />
            <P k="25" h={150} w={42} flip />
            <P k="5" h={84} w={22} flip />
            <P k="1.25" h={52} w={12} flip />
          </span>
        </span>
      </div>
      <H right="20 kg bar" className="mt-6">
        On each side
      </H>
      <Card className="flex divide-x divide-border py-3.5">
        {["25", "5", "1.25"].map((k) => (
          <span key={k} className="flex flex-1 items-center justify-center gap-2 text-[18px] font-bold">
            <span className="size-3.5 rounded-full" style={{ background: RING[k] }} /> {k}
            <X className="size-4 text-muted-foreground" />
          </span>
        ))}
      </Card>
      <H right="Clear">Add to both sides</H>
      <div className="flex justify-between">
        {["25", "20", "15", "10", "5", "2.5", "1.25"].map((k) => (
          <span key={k} className="flex size-[46px] items-center justify-center rounded-full bg-card text-[15px] font-bold" style={{ border: `4px solid ${RING[k]}` }}>
            {k}
          </span>
        ))}
      </div>
      <Card className="mt-6">
        <Row title="Warm-up sets" sub="20 × 10, 40 × 5, 60 × 3" last right={<ChevronDown className="size-5 text-muted-foreground" />} />
      </Card>
    </Page>
  );
};

export const S82 = () => (
  <Page
    foot={
      <>
        <Btn>Keep 1 swap</Btn>
        <Btn kind="text" className="mt-1">
          Just for today
        </Btn>
      </>
    }
  >
    <Head title="Push A done" close />
    <h2 className="mt-2 text-[31px] font-bold leading-[1.08]">Which swaps stay in your plan?</h2>
    <div className="mt-5 space-y-3">
      {(
        [
          ["bench-press", "db-bench", "Dumbbell Bench", "Was Bench Press", true],
          ["overhead-press", "arnold-press", "Arnold Press", "Was Overhead Press", false],
        ] as const
      ).map(([a, b, n, w, on]) => (
        <Card key={n} className={cn("p-4", on && "outline-2 outline-foreground")}>
          <div className="flex items-center gap-2">
            <Move id={a} className="h-[62px] w-[84px] opacity-35" />
            <ChevronRight className="size-5 text-muted-foreground" />
            <Move id={b} className="h-[92px] w-[120px]" />
            <span className="ml-auto self-start">
              <Tick on={on} />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between">
            <p className="text-[19px] font-bold">{n}</p>
            <p className={cn("text-[15px]", on ? "font-semibold" : "text-muted-foreground")}>{on ? "Keep" : "Today only"}</p>
          </div>
          <p className="text-[15px] text-muted-foreground">{w}</p>
        </Card>
      ))}
    </div>
    <H>Next Push A</H>
    <Card>
      <Row
        lead={<Move id="db-bench" className="h-[40px] w-[52px]" />}
        title="Dumbbell Bench"
        sub="Starts from today’s 28 kg × 8"
        last
        right={<Pill tone="lift">New</Pill>}
      />
    </Card>
  </Page>
);

export const S83 = () => (
  <Page foot={<Btn>Review the change</Btn>}>
    <Head title="Your week" right={<span className="text-[16px] font-semibold">Reset</span>} />
    <div className="flex gap-[5px]">
      {(
        [
          ["Mon", "lift"],
          ["Tue", "run"],
          ["Wed", "lift", true],
          ["Thu", "rest"],
          ["Fri", "lift"],
          ["Sat", "run"],
          ["Sun", "rest"],
        ] as const
      ).map(([d, k, on]) => (
        <span
          key={d}
          className={cn(
            "flex h-[112px] flex-1 flex-col items-center justify-between rounded-full py-3.5 text-[14px] font-semibold",
            k === "lift" && "bg-lifting-fill text-white",
            k === "run" && "bg-running-fill text-white",
            k === "rest" && "bg-card text-muted-foreground surface-flat",
            on && "outline-[3px] outline-offset-[3px] outline-foreground"
          )}
        >
          {d}
          {k === "lift" ? <LiftIcon className="size-6" /> : k === "run" ? <RunIcon className="size-6" /> : <RestIcon className="size-6" />}
          {k === "lift" ? "Lift" : k === "run" ? "Run" : "Rest"}
        </span>
      ))}
    </div>
    <H className="mt-7" right="Was rest">
      Wednesday
    </H>
    <Seg options={["Rest", "Lift", "Run", "Both"]} on={1} />
    <H className="mt-7">What changes</H>
    <Card>
      <Row
        lead={<Disc tone="lift" I={LiftIcon} />}
        title="Lifting"
        sub="One more a week"
        right={
          <span className="text-[22px] font-bold">
            <span className="text-muted-foreground">2 →</span> 3
          </span>
        }
      />
      <Row
        lead={<Disc tone="run" I={RunIcon} />}
        title="Running"
        sub="The same"
        right={<span className="text-[22px] font-bold">2</span>}
      />
      <Row
        lead={<Disc I={RestIcon} />}
        title="Rest"
        sub="Thursday and Sunday"
        last
        right={
          <span className="text-[22px] font-bold">
            <span className="text-muted-foreground">3 →</span> 2
          </span>
        }
      />
    </Card>
    <div className="mt-4 flex gap-3 px-1">
      <Info className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <p className="text-[16px] leading-snug">
        Your lifts are planned again for three days.{" "}
        <span className="text-muted-foreground">What you’ve done stays in your history.</span>
      </p>
    </div>
  </Page>
);

export const S84 = () => (
  <Page photo>
    <div className="relative -mx-4 h-[372px] overflow-hidden">
      <img src={place} alt="" className="absolute inset-x-0 top-0 h-[500px] w-full object-cover object-top" />
      <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background to-transparent" />
      {[270, 190, 110].map((s) => (
        <span
          key={s}
          className="absolute left-1/2 top-[204px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-running/45 bg-running/10"
          style={{ width: s, height: s }}
        />
      ))}
      <span className="absolute left-1/2 top-[204px] size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white bg-running" />
      <Round I={X} className="absolute left-4 top-[54px]" />
      <span className="absolute right-4 top-[54px] flex h-11 items-center gap-2 rounded-full bg-black/55 px-4 text-[16px] font-semibold text-white">
        <span className="flex h-4 items-end gap-[3px]">
          {[6, 9, 12, 16].map((h, i) => (
            <span key={h} className={cn("w-[4px] rounded-sm", i === 0 ? "bg-running" : "bg-white/30")} style={{ height: h }} />
          ))}
        </span>
        Weak signal
      </span>
    </div>
    <div className="flex items-baseline justify-between">
      <h1 className="text-[34px] font-bold">Finding GPS</h1>
      <span className="text-[20px] font-bold tabular-nums text-running-strong">0:16</span>
    </div>
    <p className="mt-1 text-[17px] leading-snug text-muted-foreground">
      Your run starts by itself when GPS finds you. Open sky helps.
    </p>
    <Btn kind="run" className="mt-6">
      <Play className="size-[18px] fill-current" /> Start now
    </Btn>
    <p className="mt-2.5 text-center text-[15px] text-muted-foreground">
      The clock starts. Distance counts once GPS finds you.
    </p>
    <Card className="mt-6">
      <Row lead={<Disc tone="run" I={MapPinOff} />} title="Run without GPS" sub="Type the distance in after" go />
      <Row lead={<Disc tone="run" I={TreadmillIcon} />} title="On a treadmill" go last />
    </Card>
  </Page>
);

export const S85 = () => (
  <Page photo foot={<Btn>Done</Btn>}>
    <Photo src={forest} h={372} pos="50% 12%">
      <Round I={ChevronLeft} className="absolute left-4 top-[54px]" />
      <span className="absolute right-4 top-[54px] flex h-11 items-center gap-1.5 rounded-full bg-black/45 px-4 text-[16px] font-semibold text-white">
        <Check className="size-5" /> Saved
      </span>
      <div className="absolute inset-x-4 bottom-1 text-white">
        <p className="flex items-center gap-2 text-[16px] font-semibold">
          <span className="size-[9px] rounded-full bg-running-strong" /> Easy run · Wed 18 Nov
        </p>
        <div className="flex items-end justify-between">
          <Title className="mt-1.5" size={62}>
            5.0 km
          </Title>
          <svg width="74" height="70" viewBox="0 0 74 70" fill="none" className="mb-1" stroke="hsl(var(--running-strong))" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
            <path d="M10 58 6 34l16-8 4-18 24 4 2 14 16 6-6 24-22-4-8 10Z" />
            <circle cx="10" cy="58" r="5" fill="white" stroke="none" />
          </svg>
        </div>
        <p className="mt-1.5 text-[17px] font-semibold">28:20 · 5:40 /km</p>
      </div>
    </Photo>
    <div className="mt-5 flex justify-between px-1">
      {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
        <span key={i} className="flex flex-col items-center gap-1.5 text-[14px] text-muted-foreground">
          <span className={i === 2 ? "flex size-6 items-center justify-center rounded-full bg-foreground font-bold text-background" : "flex size-6 items-center justify-center"}>{d}</span>
          <span className={cn("h-3 w-[42px] rounded-full", ["bg-lifting", "bg-running", "bg-running", "bg-card", "border-[1.5px] border-lifting", "border-[1.5px] border-running", "bg-card"][i])} />
        </span>
      ))}
    </div>
    <h2 className="mt-6 text-[25px] font-bold leading-tight">Count it as today’s intervals?</h2>
    <p className="mt-1 text-[16px] text-muted-foreground">You had 6 × 400 m planned. Your run is saved either way.</p>
    <Card className="mt-4">
      <Row title="Yes, tick it off" sub="Today’s run is done" right={<Tick on />} />
      <Row title="No, skip the intervals" sub="They come off today" right={<Tick />} />
      <Row title="Not yet" sub="They stay on your plan" right={<Tick />} last />
    </Card>
  </Page>
);

export const S86 = () => (
  <Page tab={2}>
    <div className="mb-1 flex h-11 items-center">
      <ChevronLeft className="-ml-1 size-6 text-muted-foreground" />
      <p className="ml-2 flex-1 text-[18px]">
        <b>Today</b> <span className="text-muted-foreground">Wed 18 Nov</span>
      </p>
      <Settings className="size-[22px]" />
    </div>
    <div className="flex justify-center">
      <Dial size={208} share={0.65} ticks>
        <span className="text-[46px] font-bold leading-none">840</span>
        <span className="mt-1 text-[16px] text-muted-foreground">kcal left of 2,400</span>
      </Dial>
    </div>
    <Macros p="48" c="99" f="28" left bars={[68, 63, 65]} className="mt-1" />
    <div className="mt-4 flex gap-2.5">
      <span className="flex h-[52px] flex-1 items-center gap-2.5 rounded-full bg-card px-4 text-[17px] text-muted-foreground surface-flat">
        <Pencil className="size-[18px]" /> <span className="flex-1">Describe a meal</span> <Mic className="size-[21px]" />
      </span>
      <span className="flex size-[52px] items-center justify-center rounded-full bg-nutrition-fill text-white">
        <Camera className="size-6" />
      </span>
    </div>
    <H className="mt-4 mb-2" right="1,560 kcal">
      Today’s food
    </H>
    <Card>
      <Row lead={<Food kind="bowl" />} title="Blueberry oats" sub="08:10 · 18g P · 62g C · 12g F" right={<b className="text-[17px]">460</b>} />
      <Row lead={<Food kind="plate" />} title="Salmon and rice" sub="13:05 · 40g P · 65g C · 20g F" right={<b className="text-[17px]">600</b>} />
      <Row lead={<Food kind="bread" />} title="Avocado sandwich" sub="16:30 · 16g P · 48g C · 24g F" right={<b className="text-[17px]">500</b>} last />
    </Card>
    <div className="absolute inset-x-4 bottom-[92px] z-10 flex h-[66px] items-center gap-3 rounded-[22px] bg-[hsl(346_24%_20%)] px-3 shadow-xl">
      <Disc tone="run" I={RunIcon} className="bg-running/25" />
      <div className="flex-1">
        <p className="text-[17px] font-semibold leading-tight">Run finished</p>
        <p className="text-[14px] text-white/75">28:20 · not saved</p>
      </div>
      <Pill className="bg-white text-black">Review and save</Pill>
    </div>
  </Page>
);
export { FoodIcon, WaterRow };
