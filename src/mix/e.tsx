/** Mockup only: Apple Health access (study 95). */
import type { ComponentType, ReactNode } from "react";
import { Check, ChevronLeft, CloudUpload, Footprints, HeartPulse, Watch } from "lucide-react";
import { RunIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Card, Disc, StatusBar, Switch, type Tone } from "./kit";
import { ease, press, spring, TALL, useT } from "./motion";

type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;
export function R({ I, tone, name, sub, right, pro }: { pro?: boolean; I: Icon; tone: Tone; name: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="@container [&+div]:border-t [&+div]:border-border">
    <div className="flex min-h-[68px] items-center gap-3 py-2.5">
      <Disc tone={tone} I={I} className="size-[42px] @max-[9rem]:hidden" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className={cn("flex-1", sub ? "min-w-[min(100%,8.5rem)]" : "min-w-max")}>
          <p className="flex flex-wrap items-center gap-x-2 text-[1.0625rem] font-semibold leading-snug">
            {name}
            {pro && <span className="rounded-full bg-lifting/20 px-2 py-0.5 text-[0.75rem] font-bold leading-none text-lifting-strong">Pro</span>}
          </p>
          {sub && <p className="text-pretty text-[0.875rem] leading-snug text-muted-foreground">{sub}</p>}
        </div>
        {right && <span className="ml-auto">{right}</span>}
      </div>
    </div>
    </div>
  );
}
const Group = ({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) => (
  <>
    <h2 className="mb-2.5 mt-6 text-[1.25rem] font-bold leading-tight">{title}</h2>
    <Card className="px-3.5 py-0.5">{children}</Card>
    {foot && <p className="mt-2.5 px-1 text-[0.875rem] leading-snug text-muted-foreground">{foot}</p>}
  </>
);
const Small = ({ children, loud }: { children: ReactNode; loud?: boolean }) => (
  <span className={cn("flex min-h-9 items-center whitespace-nowrap rounded-full px-4 text-[0.9375rem] font-semibold", loud ? "bg-foreground text-background" : "chip-edge bg-muted")}>{children}</span>
);
export const Wide = ({ children, loud, down = 0 }: { children: ReactNode; loud?: boolean; down?: number }) => (
  <span className={cn("flex min-h-[48px] flex-1 basis-[max-content] items-center justify-center rounded-full px-4 py-1 text-center text-[1rem] font-semibold leading-tight", loud ? "bg-foreground text-background" : "chip-edge bg-muted")} style={{ transform: `scale(${1 - 0.05 * down})` }}>
    {children}
  </span>
);
/* A soft amber light, on the one card that is waiting for something. */
export const Amber = ({ o = 1 }: { o?: number }) => <span className="absolute inset-0 bg-[radial-gradient(130%_150%_at_85%_0%,hsl(var(--warning)/.2),transparent_62%)]" style={{ opacity: o }} />;
/* One card for what is waiting and why, only when something is. */
function Waiting({ I = CloudUpload, tone = "warn", title, sub, say, children, done = 0 }: { I?: Icon; tone?: Tone; title: string; sub: string; say?: string; children?: ReactNode; done?: number }) {
  return (
    <Card className="relative overflow-hidden p-4">
      {tone === "warn" && <Amber />}
      <div className="@container relative">
      <div className="flex items-center gap-3 @max-[9rem]:flex-wrap">
        <span className="relative shrink-0">
          <Disc tone={tone} I={I} className="size-[48px] [&>svg]:size-[23px]" />
          {done > 0 && (
            <span className="absolute inset-0 flex items-center justify-center rounded-full bg-background" style={{ opacity: Math.min(1, done * 2) }}>
              <Disc tone="ok" I={Check} className="size-[48px] [&>svg]:size-[25px]" />
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1 @max-[9rem]:basis-full">
          <p className="text-[1.25rem] font-bold leading-tight">{title}</p>
          <p className="mt-0.5 text-[0.9375rem] leading-snug text-muted-foreground">{sub}</p>
        </div>
      </div>
      </div>
      {say && <p className="relative mt-3 text-pretty text-[0.9375rem] leading-snug">{say}</p>}
      {children}
    </Card>
  );
}
const DENIED = "Tropos isn’t allowed to add them yet. In iPhone Settings, search for Health, then tap Data Access & Devices and Tropos.";
type Steps = "ok" | "zero" | "ask";
function Page({ top, steps = "ok", first, out, h = 852, web }: { top?: ReactNode; steps?: Steps; first?: boolean; out?: string; h?: number; web?: boolean }) {
  return (
    <div className="relative w-full overflow-hidden bg-background px-4 pb-8 pt-[56px] text-foreground" style={TALL || h < 800 ? { minHeight: h } : { height: h }}>
      <StatusBar />
      <span className="chip-edge flex size-[44px] items-center justify-center rounded-full bg-card">
        <ChevronLeft className="size-[22px]" />
      </span>
      <h1 className="mt-3 text-[min(1.9375rem,12.5vw)] font-bold leading-tight">Apple Health</h1>
      {first && <p className="mt-1 text-[1rem] leading-snug text-muted-foreground">Tropos reads only what you turn on here.</p>}
      {top && <div className="mt-4">{top}</div>}
      <Group
        title="From Apple Health"
        foot={
          steps === "zero"
            ? undefined
            : "Added runs count in leagues and challenges only when an Apple Watch or iPhone recorded them."
        }
      >
        <R
          I={Footprints}
          tone="water"
          name="Steps"
          sub={web ? "In the Tropos iPhone app" : steps === "ask" ? "To check your activity level" : steps === "zero" ? "None yet today" : "So far today"}
          right={web ? undefined : steps === "ask" ? <Small loud>Connect</Small> : <b className="text-[1.25rem] tabular-nums">{steps === "zero" ? "0" : "6,430"}</b>}
        />
        <R I={RunIcon} tone="run" name="Runs" sub={web ? "In the Tropos iPhone app" : first ? "From your watch and other apps" : "Added as they arrive"} right={web ? undefined : <Switch on={!first} />} />
        {!web && <R I={HeartPulse} tone="plain" name="Sleep and heart" pro sub={first ? "For your readiness" : "For your readiness. Stays on this phone"} right={first ? <Small>Connect</Small> : undefined} />}
      </Group>
      {steps === "zero" && (
        <Card className="mt-3 p-4">
          <p className="text-[1.0625rem] font-bold">Expecting steps here?</p>
          <p className="mt-1 text-pretty text-[0.9375rem] leading-snug text-muted-foreground">Your iPhone doesn’t tell Tropos whether it may read them, so this is worth a look. In iPhone Settings, search for Health, then tap Data Access & Devices and Tropos.</p>
          <div className="mt-3 flex">
            <Wide>Open iPhone Settings</Wide>
          </div>
        </Card>
      )}
      {out && (
        <Group title="To Apple Health">
          <R I={RunIcon} tone="run" name="Runs you record" sub={out} right={<Switch on />} />
        </Group>
      )}
      {out && (
        <Card className="mt-3 px-3.5 py-0.5">
          <R I={Watch} tone="plain" name="Apple Watch" sub="Ready for your next session" right={<Switch on />} />
        </Card>
      )}
    </div>
  );
}
const Wait2 = ({ a = 0 }: { a?: number }) => (
  <Waiting title="2 runs waiting" sub="Both are saved in Tropos" say={DENIED}>
    <div className="mt-3.5 flex flex-wrap gap-2">
      <Wide loud down={a}>
        Open iPhone Settings
      </Wide>
      <Wide>Try again</Wide>
    </div>
  </Waiting>
);
export const SEwait = () => <Page top={<Wait2 />} out="Waiting for permission" />;
export const SEfull = () => <Page out="Added after they sync" />;
export const SEnow = () => <Page />;
export const SEfirst = () => <Page steps="ask" first />;
export const SEzero = () => <Page steps="zero" />;
export const SEweb = () => <Page web />;
export const SEremove = () => (
  <Page
    top={
      <Waiting title="2 changes pending" sub="1 run to add, 1 to remove" say={DENIED.replace("add them", "change Apple Health")}>
        <div className="mt-3.5 flex flex-wrap gap-2">
          <Wide loud>Open iPhone Settings</Wide>
          <Wide>Try again</Wide>
        </div>
      </Waiting>
    }
    out="Waiting for permission"
  />
);
export const SEsmall = () => <Page h={693} top={<Wait2 />} out="Waiting for permission" />;
/* The moving picture: allow it in Settings, come back, and both go across by themselves. */
export const SEmove = () => {
  const t = useT();
  const left = 1150,
    back = 1900,
    one = 2700,
    two = 3400,
    fold = 5000;
  const away = t < left ? 0 : t < back ? ease(t - left, 220) : 1 - ease(t - back, 260);
  const k = t < fold ? 1 : 1 - Math.min(1, spring(t - fold));
  const h = t < back ? 216 : 216 - (216 - 80) * Math.min(1, spring(t - back));
  const card =
    t < back ? (
      <Wait2 a={press(t, 900, 1050)} />
    ) : (
      <Waiting
        tone={t >= two ? "ok" : "warn"}
        title={t < one ? "Adding 2 runs" : t < two ? "Adding 1 of 2" : "Both added"}
        sub={t < two ? "To Apple Health" : "They’re in Apple Health now"}
        done={t >= two ? ease(t - two, 240) : 0}
      />
    );
  return (
    <div className="relative h-[852px] overflow-hidden bg-background">
      <Page
        top={
          <div className="overflow-hidden rounded-[22px]" style={{ height: h * Math.max(0, k), marginBottom: k < 1 ? -16 * (1 - k) : 0, opacity: Math.max(0, k) }}>
            {card}
          </div>
        }
        out={t < back ? "Waiting for permission" : t < two ? "Adding your runs" : "Added after they sync"}
      />
      <span className="absolute inset-0 flex items-center justify-center bg-black text-[1.0625rem] font-semibold text-white" style={{ opacity: away }}>
        iPhone Settings
      </span>
    </div>
  );
};
