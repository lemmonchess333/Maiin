/** Mockup only: import results, forgot password, the health agreement (studies 98 to 100). */
import type { ComponentType, ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, ExternalLink, History, Inbox as Tray, FileWarning, HeartPulse, Mail, MailCheck, RefreshCw, Shield, X } from "lucide-react";
import { BodyWeightIcon, FoodIcon, LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import BrandMark from "@/components/ui/BrandMark";
import { HEALTH_CONSENT_COPY as HC, HEALTH_CONSENT_DECLINED_COPY as NO } from "@/lib/healthConsent";
import { USAGE_ANALYTICS_NOTICE, USAGE_ANALYTICS_TURN_OFF } from "@/lib/usageAnalytics";
import { cn } from "@/lib/utils";
import { R } from "./e";
import { Card, Disc, StatusBar } from "./kit";
import { ease, spring, TALL, useT } from "./motion";

const Button = ({ children, quiet, o = 1 }: { children: ReactNode; quiet?: boolean; o?: number }) => (
  <span className={cn("flex min-h-[54px] items-center justify-center rounded-full px-5 py-1.5 text-center text-[1.0625rem] font-semibold leading-tight", quiet ? "chip-edge bg-muted" : "bg-foreground text-background")} style={{ opacity: o }}>
    {children}
  </span>
);
function Phone({ children, foot, h = 852, glow }: { children: ReactNode; foot: ReactNode; h?: number; glow?: string }) {
  return (
    <div className="relative flex w-full flex-col overflow-hidden bg-background px-4 pb-[30px] pt-[56px] text-foreground" style={TALL || h < 800 ? { minHeight: h } : { height: h }}>
      {glow && <span className={cn("absolute inset-x-0 top-0 h-[360px]", glow)} />}
      <StatusBar />
      <div className="relative">{children}</div>
      <div className="relative mt-auto space-y-2.5 pt-6">{foot}</div>
    </div>
  );
}
const Bar = ({ title, back }: { title: string; back?: boolean }) => (
  <div className="flex min-h-11 items-center gap-3">
    {back ? <ChevronLeft className="-ml-1 size-[26px] shrink-0" /> : <X className="size-[24px] shrink-0" strokeWidth={2.2} />}
    <h1 className="text-[1.375rem] font-bold leading-tight">{title}</h1>
  </div>
);

/* ---------- Import results: a sheet over Account ---------- */
type Left = [file: string, why: string, have?: boolean];
const LEFT: Left[] = [
  ["commute-by-bike.gpx", "This file is a bike ride. Only runs can be imported."],
  ["park-loop.gpx", "This GPX file doesn’t include timestamps."],
];
const HATCH = "repeating-linear-gradient(135deg, hsl(var(--warning)) 0 3px, hsl(var(--warning) / .3) 3px 6px)";
/* Account as it will stand: the settings' tinted icons and grouped rows. */
const Behind = () => (
  <div className="px-4 pt-[56px]">
    <span className="chip-edge flex size-[44px] items-center justify-center rounded-full bg-card">
      <ChevronLeft className="size-[22px]" />
    </span>
    <h1 className="mt-3 text-[1.9375rem] font-bold leading-tight">Account</h1>
    <h2 className="mb-2.5 mt-6 text-[1.25rem] font-bold leading-tight">Import</h2>
    <Card className="px-3.5 py-0.5">
      <R I={RunIcon} tone="run" name="Runs" sub="GPX or TCX from Strava, Garmin or Coros" />
      <R I={LiftIcon} tone="lift" name="Workouts" sub="CSV from Hevy or Strong" />
      <R I={BodyWeightIcon} tone="water" name="Weight" sub="CSV from Happy Scale or Withings" />
      <R I={FoodIcon} tone="food" name="Food" sub="CSV from MyFitnessPal or Cronometer" />
    </Card>
  </div>
);
function Result({ of, bad, done = of, left = LEFT, line, foot, rise = 1, h = 852, up = 1 }: { of: number; bad: number[]; done?: number; left?: Left[]; line: string; foot: ReactNode; rise?: number; h?: number; up?: number }) {
  const failed = bad.filter((i) => i < done).length;
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={TALL ? undefined : { height: h }}>
      {!TALL && (
        <>
          <div className="absolute inset-0">
            <Behind />
          </div>
          <StatusBar />
          <div className="absolute inset-0 z-30 bg-black/65" style={{ opacity: up }} />
        </>
      )}
      <div className={cn("z-40 rounded-t-[28px] bg-background px-4 pb-[30px] pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]", TALL ? "relative" : "absolute inset-x-0 bottom-0")} style={TALL ? undefined : { transform: `translateY(${(1 - up) * 100}%)` }}>
        <span className="mx-auto block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="mt-2.5 flex items-center gap-3">
          <h1 className="min-w-0 flex-1 text-[min(1.4375rem,9vw)] font-bold leading-tight">Import results</h1>
          <span className="flex size-[36px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <X className="size-[19px]" strokeWidth={2.4} />
          </span>
        </div>
        <p className="mt-3 flex flex-wrap items-baseline gap-x-2 text-[3.25rem] font-bold leading-none tabular-nums">
          {done - failed}
          <span className="text-[1.375rem] font-semibold text-muted-foreground">of {of} files imported</span>
        </p>
        <div className="mt-4 flex gap-[5px]">
          {Array.from({ length: of }, (_, i) => (
            <span key={i} className="h-[14px] flex-1 overflow-hidden rounded-[5px] bg-foreground/10">
              {i < done && <span className="block h-full w-full" style={{ background: bad.includes(i) ? HATCH : "hsl(var(--success))" }} />}
            </span>
          ))}
        </div>
        <p className="mt-3 text-[0.9375rem] leading-snug text-muted-foreground">{line}</p>
        <div className="overflow-hidden" style={{ display: "grid", gridTemplateRows: `${rise}fr`, opacity: rise }}>
          <div className="min-h-0">
            {left.length > 0 && (
              <>
                <h2 className="mb-2.5 mt-5 text-[1.125rem] font-bold leading-tight">
                  {left.length} {left.length === 1 ? "file" : "files"} skipped
                </h2>
                <Card className="px-3.5 py-0.5">
                  {left.map(([f, why, have]) => (
                    <div key={f} className="[overflow-wrap:anywhere] [&+div]:border-t [&+div]:border-border">
                      <R I={have ? Check : FileWarning} tone={have ? "plain" : "warn"} name={f} sub={why} />
                    </div>
                  ))}
                </Card>
              </>
            )}
            <div className="mt-5 space-y-2.5">{foot}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
const Two = ({ a = "See your runs", b = "Choose other files" }: { a?: string; b?: string }) => (
  <>
    <Button>{a}</Button>
    <Button quiet>{b}</Button>
  </>
);
const BAD = [3, 7];
export const SJimp = () => <Result of={10} bad={BAD} line="They’re in your history now." foot={<Two />} />;
export const SJall = () => <Result of={10} bad={[]} left={[]} line="They’re in your history now." foot={<Two b="Import more" />} />;
export const SJtry = () => (
  <Result
    of={10}
    bad={[4, 8, 9]}
    line="They’re in your history now."
    left={[
      ["tuesday-hills.gpx", "Couldn’t check your privacy zones. Check your connection."],
      ["long-run.tcx", "Couldn’t check your privacy zones. Check your connection."],
      ["sunday-10k.gpx", "This run is already in your history.", true],
    ]}
    foot={<Two a="Try 2 files again" b="See your runs" />}
  />
);
export const SJnone = () => <Result of={2} bad={[0, 1]} line="Nothing was added." foot={<Two a="Choose other files" b="Done" />} />;
export const SJimpsmall = () => <Result h={693} of={10} bad={BAD} line="They’re in your history now." foot={<Two />} />;
/* The moving picture: each file fills its own place, then what was skipped opens out under it. */
export const SJimpmove = () => {
  const t = useT();
  const up = Math.min(1, spring(t - 300));
  const done = Math.max(0, Math.min(10, Math.floor((t - 800) / 230)));
  const end = 800 + 2300 + 250;
  return <Result of={10} bad={BAD} done={done} up={t < 300 ? 0 : up} rise={ease(t - end, 420)} line={done < 10 ? `Reading file ${done + 1} of 10` : "They’re in your history now."} foot={<Two />} />;
};

/* ---------- Forgot password ---------- */
const Big = ({ I, tone = "text-lifting-strong" }: { I: ComponentType<{ className?: string; strokeWidth?: number }>; tone?: string }) => (
  <div className="relative mx-auto mt-10 flex size-[120px] items-center justify-center">
    <span className="absolute -inset-x-[90px] -inset-y-[30px] bg-[radial-gradient(closest-side,hsl(var(--lifting)/.34),transparent)]" />
    <I className={cn("relative size-[84px]", tone)} strokeWidth={1.5} />
  </div>
);
const SKY = "bg-[radial-gradient(120%_100%_at_70%_0%,hsl(var(--lifting)/.2),transparent_70%)]";
function Inbox({ again, note, h }: { again?: string; note?: string; h?: number }) {
  return (
    <Phone
      h={h}
      glow={SKY}
      foot={
        <>
          <Button>Back to sign in</Button>
          <Button quiet o={note ? 0.45 : 1}>
            {again ?? "Send it again"}
          </Button>
        </>
      }
    >
      <Bar title="Sign in" back />
      <Big I={MailCheck} />
      <h2 className="mt-7 text-center text-[2rem] font-bold leading-tight">Check your inbox</h2>
      <p className="mx-auto mt-2 max-w-[20.5rem] text-pretty text-center text-[1.0625rem] leading-snug text-muted-foreground">If an account exists for this address, a reset link is on its way.</p>
      <Card className="mt-6 flex min-h-[58px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <Mail className="size-[21px] shrink-0 text-muted-foreground" />
        <p className="min-w-[min(100%,8rem)] flex-1 text-[1.0625rem] font-semibold [overflow-wrap:anywhere]">alex@example.com</p>
        <span className="ml-auto text-[1rem] font-semibold underline underline-offset-4">Change</span>
      </Card>
      <p className={cn("mt-4 text-pretty text-center text-[0.9375rem] leading-snug", note ? "font-semibold text-warning-strong" : "text-muted-foreground")}>{note ?? "It can take a few minutes. Not there? Look in your spam folder."}</p>
    </Phone>
  );
}
export const SJpw = () => <Inbox />;
export const SJpwagain = () => <Inbox again="Sent again" />;
export const SJpwlimit = () => <Inbox note="Too many reset requests. Try again in a few minutes." />;
export const SJpwsmall = () => <Inbox h={693} />;
/* Tapped with no address typed, or Change. */
export const SJpwask = () => (
  <Phone glow={SKY} foot={<Button>Send reset link</Button>}>
    <Bar title="Sign in" back />
    <h2 className="mt-8 text-[2rem] font-bold leading-tight">Reset your password</h2>
    <p className="mt-2 text-pretty text-[1.0625rem] leading-snug text-muted-foreground">Enter your email and we’ll send a link to set a new one.</p>
    <div className="mt-6 flex min-h-[58px] items-center gap-3 rounded-[20px] border-2 border-foreground bg-card px-4">
      <Mail className="size-[21px] shrink-0 text-muted-foreground" />
      <span className="h-6 w-0.5 bg-lifting" />
      <span className="-ml-2 text-[1.0625rem] text-muted-foreground">Email</span>
    </div>
  </Phone>
);

/* ---------- The health agreement: the approved words, untouched ---------- */
const LIGHT = "bg-[radial-gradient(120%_100%_at_75%_0%,hsl(var(--lifting)/.18),transparent_72%)]";
const Top = () => (
  <div className="flex h-11 items-center gap-2.5">
    <BrandMark className="size-[24px]" />
    <span className="text-[1.1875rem] font-bold">Tropos</span>
  </div>
);
const Part = ({ I, tone, title, children }: { I: ComponentType<{ className?: string; strokeWidth?: number }>; tone: "lift" | "ok" | "plain"; title: string; children: ReactNode }) => (
  <div className="@container [&+div]:border-t [&+div]:border-border">
    <div className="flex gap-x-3 gap-y-2 px-4 py-3.5 @max-[13rem]:flex-wrap">
    <Disc tone={tone} I={I} className="size-[38px] [&>svg]:size-[19px]" />
    <div className="min-w-0 flex-1 @max-[13rem]:basis-full">
      <h2 className="text-[1.0625rem] font-bold leading-tight">{title}</h2>
      <p className="mt-1 text-[0.9375rem] leading-snug">{children}</p>
    </div>
    </div>
  </div>
);
function Agree({ h }: { h?: number }) {
  return (
    <Phone
      h={h}
      glow={LIGHT}
      foot={
        <>
          <Button>{HC.agree}</Button>
          <Button quiet>{HC.decline}</Button>
        </>
      }
    >
      <Top />
      <h1 className="mt-3 text-[2.0625rem] font-bold leading-tight">{HC.title}</h1>
      <Card className="mt-4">
        <Part I={HeartPulse} tone="lift" title="What Tropos stores">
          {HC.stored}
        </Part>
        <Part I={Shield} tone="ok" title="How it’s used">
          {HC.use}
        </Part>
        <Part I={RefreshCw} tone="plain" title="How to withdraw">
          {HC.withdraw.replace("Settings › Account", "Settings\u00a0› Account")}
        </Part>
      </Card>
      <p className="mt-4 flex items-center gap-1.5 px-1 text-[1rem] font-semibold underline underline-offset-4">
        {HC.policy} <ExternalLink className="size-[16px]" />
      </p>
      <p className="mt-3 px-1 text-[0.875rem] leading-snug text-muted-foreground">
        {USAGE_ANALYTICS_NOTICE} <span className="font-medium text-foreground underline underline-offset-2">{USAGE_ANALYTICS_TURN_OFF}</span>
      </p>
    </Phone>
  );
}
export const SJhc = () => <Agree />;
export const SJhcsmall = () => <Agree h={693} />;
export const SJhcno = () => (
  <Phone
    glow={LIGHT}
    foot={
      <>
        <Button>{NO.back}</Button>
        <Button quiet>{NO.signOut}</Button>
        <p className="flex min-h-[44px] items-center justify-center text-[1rem] font-semibold text-destructive-strong">{NO.deleteAccount}</p>
      </>
    }
  >
    <Top />
    <h1 className="mt-3 text-[2.0625rem] font-bold leading-tight">{NO.title}</h1>
    <p className="mt-3 text-pretty text-[1.0625rem] leading-snug text-muted-foreground">{NO.body}</p>
  </Phone>
);

/* ---------- The studies' own layouts, with what they were missing ---------- */
const Link = ({ children }: { children: ReactNode }) => <span className="font-semibold text-lifting-strong">{children}</span>;
export const SJimp2 = () => (
  <Phone
    foot={
      <>
        <Button>Choose other files</Button>
        <p className="flex min-h-[44px] items-center justify-center text-[1.0625rem]">
          <Link>Done</Link>
        </p>
      </>
    }
  >
    <Bar title="Import results" />
    <Card className="relative mt-5 overflow-hidden p-4">
      <span className="absolute inset-0 bg-[radial-gradient(130%_150%_at_85%_0%,hsl(var(--success)/.2),hsl(var(--success)/.05)_70%)]" />
      <p className="relative text-[0.9375rem] font-semibold text-success-strong">Run files</p>
      <p className="relative mt-1.5 flex flex-wrap items-baseline gap-x-2 text-[2.75rem] font-bold leading-none tabular-nums">
        8 of 10 <span className="text-[1.25rem] font-semibold text-muted-foreground">imported</span>
      </p>
      <div className="relative mt-4 flex gap-[5px]">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className="h-[17px] flex-1 rounded-[5px]" style={{ background: i > 7 ? HATCH : "hsl(var(--success))" }} />
        ))}
      </div>
      <p className="relative mt-3.5 text-[0.9375rem] text-muted-foreground">Your 8 runs are in your history now.</p>
    </Card>
    <div className="mb-2.5 mt-6 flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 className="text-[1.25rem] font-bold leading-tight">Skipped files</h2>
      <span className="text-[0.875rem] text-muted-foreground">2 files</span>
    </div>
    <Card className="px-3.5 py-0.5">
      {LEFT.map(([f, why]) => (
        <div key={f} className="[overflow-wrap:anywhere] [&+div]:border-t [&+div]:border-border">
          <R I={FileWarning} tone="warn" name={f} sub={why} />
        </div>
      ))}
    </Card>
    <Card className="mt-3 px-3.5 py-0.5">
      <R I={History} tone="ok" name="Training history" sub="See your 8 imported runs" right={<ChevronRight className="size-[18px] text-muted-foreground" />} />
    </Card>
  </Phone>
);
export const SJpw2 = () => (
  <Phone glow={SKY} foot={<Button>Back to sign in</Button>}>
    <Bar title="Sign in" back />
    <Big I={MailCheck} />
    <h2 className="mt-7 text-center text-[2rem] font-bold leading-tight">Check your inbox</h2>
    <p className="mx-auto mt-2 max-w-[20.5rem] text-pretty text-center text-[1.0625rem] leading-snug text-muted-foreground">If an account exists for this address, a reset link is on its way.</p>
    <Card className="mt-6 flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
      <Mail className="size-[21px] shrink-0" />
      <p className="min-w-[min(100%,8rem)] flex-1 text-[1.0625rem] font-semibold [overflow-wrap:anywhere]">alex@example.com</p>
      <span className="ml-auto text-[1rem]">
        <Link>Edit</Link>
      </span>
    </Card>
    <Card className="mt-3 px-3.5 py-0.5">
      <R I={Tray} tone="lift" name="Check your spam folder" sub="The message can take a few minutes." />
      <R I={RefreshCw} tone="lift" name="Need another link?" sub="Tap to send it again." right={<ChevronRight className="size-[18px] text-muted-foreground" />} />
    </Card>
    <p className="mt-4 text-center text-[0.9375rem] text-muted-foreground">You can close this screen while you wait.</p>
  </Phone>
);
const Plain = ({ I, title, children }: { I: ComponentType<{ className?: string; strokeWidth?: number }>; title: string; children: ReactNode }) => (
  <div className="mt-5">
    <h2 className="flex items-center gap-2.5 text-[1.125rem] font-bold leading-tight">
      <I className="size-[21px] shrink-0 text-lifting-strong" /> {title}
    </h2>
    <p className="mt-1.5 text-[1rem] leading-snug">{children}</p>
  </div>
);
export const SJhc2 = () => (
  <Phone
    glow={LIGHT}
    foot={
      <>
        <Button>{HC.agree}</Button>
        <Button quiet>{HC.decline}</Button>
      </>
    }
  >
    <Top />
    <h1 className="mt-4 text-[2.0625rem] font-bold leading-tight">{HC.title}</h1>
    <Card className="mt-4 flow-root px-4 pb-4">
      <div className="-mt-1 flow-root">
        <Plain I={HeartPulse} title="What Tropos stores">
          {HC.stored}
        </Plain>
      </div>
    </Card>
    <Plain I={Shield} title="How it’s used">
      {HC.use}
    </Plain>
    <Plain I={RefreshCw} title="How to withdraw">
      {HC.withdraw.replace("Settings › Account", "Settings\u00a0› Account")}
    </Plain>
    <p className="mt-4 flex items-center gap-1.5 text-[1rem]">
      <Link>{HC.policy}</Link> <ExternalLink className="size-[16px]" />
    </p>
    <p className="mt-3 text-[0.875rem] leading-snug text-muted-foreground">
      {USAGE_ANALYTICS_NOTICE.replace("Settings › Social", "Settings\u00a0› Social")} <Link>{USAGE_ANALYTICS_TURN_OFF}</Link>
    </p>
  </Phone>
);
