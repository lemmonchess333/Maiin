/** Mockup only: the Activity inbox (study 90), ours and theirs together.
    Every line says only what a notification carries (useNotifications). */
import type { ReactNode } from "react";
import { Bell, CalendarClock, Check, ChevronRight, Medal, MessageCircle, RefreshCw, Search, Settings, UserCheck, UserPlus, X } from "lucide-react";
import { PropsIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Btn, Card, Face, Seg, StatusBar, TabBar } from "./kit";
import { ease, press, spring, useT } from "./motion";

/* Together stays behind, as it does today. */
function Behind() {
  return (
    <div className="absolute inset-0 px-4 pt-[56px]">
      <div className="flex items-center gap-4">
        <Seg small options={["Together", "Feed"]} on={0} className="flex-1" />
        <Search className="size-[22px]" />
        <Bell className="size-[22px]" />
      </div>
      <p className="mt-6 text-[22px] font-bold">Circles</p>
    </div>
  );
}
type I = typeof Bell | typeof PropsIcon;
type Sport = "run" | "lift";
const Lead = ({ who, Mark, sport }: { who?: string; Mark: I; sport?: Sport }) =>
  who ? (
    <span className="relative shrink-0">
      <Face who={who} className="size-[44px]" />
      <span className={cn("absolute -bottom-0.5 -right-1 flex size-[22px] items-center justify-center rounded-full shadow-[0_0_0_2px_hsl(var(--card))]", sport === "run" ? "bg-running-fill text-white" : sport === "lift" ? "bg-lifting-fill text-white" : "bg-background")}>
        <Mark className="size-[13px]" strokeWidth={2.4} />
      </span>
    </span>
  ) : (
    <span className="flex size-[44px] shrink-0 items-center justify-center rounded-full bg-muted">
      <Mark className="size-[22px]" />
    </span>
  );
/* `about` is the post's own name, or the comment itself: both are read from
   the post, so what has been deleted is simply not there. */
function Item({ who, Mark, sport, name, say, about, when, fresh, last }: { who?: string; Mark: I; sport?: Sport; name?: string; say: string; about?: string; when: string; fresh?: boolean; last?: boolean }) {
  return (
    <div className="flex items-center gap-3 pl-3">
      <Lead who={who} Mark={Mark} sport={sport} />
      <div className={cn("flex min-h-[68px] min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-3.5", !last && "border-b border-border")}>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] leading-snug">
            {name && <b className="font-bold">{name} </b>}
            {say}
          </p>
          <p className="mt-0.5 flex text-[14px] text-muted-foreground">
            {about && <span className="min-w-0 truncate text-foreground/80">{about}</span>}
            <span className="shrink-0 whitespace-pre">
              {about && " · "}
              {when}
            </span>
          </p>
        </div>
        <span className={cn("size-[9px] shrink-0 rounded-full", fresh && "bg-lifting")} />
      </div>
    </div>
  );
}
/* A request: a person to answer, never a line in a list. */
function Request({ who, name, when, fail, down = 0, done = 0, gone = 0, last = true }: { who: string; name: string; when: string; fail?: boolean; down?: number; done?: number; gone?: number; last?: boolean }) {
  const h = ((fail ? 162 : 134) + (last ? 0 : 1)) * (1 - gone);
  const d = Math.min(1, Math.max(0, done));
  return (
    <div className="overflow-hidden" style={{ height: h, opacity: 1 - gone }}>
      <div className={cn("p-3.5", !last && "border-b border-border")}>
        <div className="flex items-center gap-3.5">
          <Face who={who} className="size-[44px]" />
          <div className="flex-1">
            <p className="text-[17px] font-bold leading-snug">{name}</p>
            <p className={cn("text-[14px]", d > 0.5 ? "font-medium text-success-strong" : "text-muted-foreground")}>{d > 0.5 ? "Follows you now" : `Wants to follow you · ${when}`}</p>
          </div>
        </div>
        {/* Accept turns into the tick: soft green, across the row. */}
        <div className="relative mt-3 flex gap-2.5">
          <Btn className="!h-[48px] flex-1" style={{ transform: `scale(${1 - down * 0.04})`, opacity: 1 - d }}>
            Accept
          </Btn>
          <Btn kind="quiet" className="!h-[48px] flex-1" style={{ opacity: 1 - d }}>
            Decline
          </Btn>
          {d > 0 && (
            <span className="absolute left-0 top-0 flex h-[48px] items-center justify-center rounded-full bg-success/20 text-success-strong" style={{ width: `calc(50% - 5px + ${50 * d}% + ${5 * d}px)`, opacity: d }}>
              <Check className="size-[24px]" strokeWidth={3} style={{ transform: `scale(${done})` }} />
            </span>
          )}
        </div>
        {fail && <p className="mt-2 text-center text-[14px] font-medium text-warning-strong">That didn’t save. Try again.</p>}
      </div>
    </div>
  );
}
const H = ({ children, right }: { children: ReactNode; right?: string }) => (
  <div className="mb-2.5 mt-6 flex items-baseline justify-between first:mt-0">
    <h2 className="text-[19px] font-bold">{children}</h2>
    {right && <span className="text-[15px] text-muted-foreground">{right}</span>}
  </div>
);
function Tray({ children, top = 108, h = 852 }: { children: ReactNode; top?: number; h?: number }) {
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
      <StatusBar />
      <Behind />
      <TabBar active={3} />
      <div className="absolute inset-0 z-30 bg-black/65" />
      <div className="absolute inset-x-0 bottom-0 z-40 overflow-hidden rounded-t-[28px] bg-background px-4 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]" style={{ top }}>
        <span className="mx-auto mb-2.5 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="mb-4 flex items-center gap-2.5">
          <h1 className="flex-1 text-[23px] font-bold leading-[1.15]">Notifications</h1>
          {[Settings, X].map((I, i) => (
            <span key={i} className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <I className="size-[19px]" strokeWidth={2.2} />
            </span>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}
const Today = () => (
  <>
    <H>Today</H>
    <Card>
      <Item who="jo" Mark={PropsIcon} sport="run" name="Jo Mensah" say="gave you props" about="Evening run" when="26 min ago" fresh />
      <Item who="alex" Mark={MessageCircle} sport="run" name="Alex Reid" say="commented on your run" about="“How did those hills feel?”" when="29 min ago" fresh />
      <Item Mark={Medal} say="You finished 3rd in your league" when="15 h ago" last />
    </Card>
  </>
);
const Earlier = () => (
  <>
    <H>Earlier</H>
    <Card>
      <Item who="nina" Mark={PropsIcon} sport="lift" name="Nina Falk" say="gave you props" about="Push A" when="yesterday" />
      <Item who="nina" Mark={UserCheck} name="Nina Falk" say="accepted your follow request" when="Thursday" />
      <Item Mark={CalendarClock} say="A meet-up you’re in is coming up" when="Thursday" />
      <Item who="dan" Mark={UserPlus} name="Dan Costa" say="started following you" when="Tuesday" last />
    </Card>
  </>
);
const One = (p: Partial<Parameters<typeof Request>[0]>) => (
  <Card>
    <Request who="omar" name="Omar Haddad" when="6 h ago" {...p} />
  </Card>
);
export const SIask = () => (
  <Tray>
    <H right="1 request">Waiting for you</H>
    <One />
    <Today />
    <Earlier />
  </Tray>
);
export const SIfail = () => (
  <Tray>
    <H right="1 request">Waiting for you</H>
    <One fail />
    <Today />
    <Earlier />
  </Tray>
);
/* Two at most: the rest are in People, where the whole list already is. */
export const SItwo = () => (
  <Tray>
    <H right="6 requests">Waiting for you</H>
    <Card>
      <Request who="omar" name="Omar Haddad" when="6 h ago" last={false} />
      <Request who="dan" name="Dan Costa" when="2 days ago" last={false} />
      <div className="flex h-[52px] items-center px-3.5 text-[16px] font-semibold">
        <span className="flex-1">See all 6 requests</span>
        <ChevronRight className="size-5 text-muted-foreground" />
      </div>
    </Card>
    <Today />
  </Tray>
);
export const SInone = () => (
  <Tray>
    <Today />
    <Earlier />
  </Tray>
);
const Quiet = ({ I, title, sub, act }: { I: typeof Bell; title: string; sub: string; act?: string }) => (
  <div className="flex flex-col items-center px-6 pt-8 text-center">
    <span className="flex size-[64px] items-center justify-center rounded-full bg-muted">
      <I className="size-[28px] text-muted-foreground" />
    </span>
    <p className="mt-4 text-[20px] font-bold">{title}</p>
    <p className="mt-1.5 text-[16px] leading-snug text-muted-foreground">{sub}</p>
    {act && (
      <Btn kind="quiet" className="mt-5 px-7">
        <RefreshCw className="size-[18px]" /> {act}
      </Btn>
    )}
  </div>
);
export const SIempty = () => (
  <Tray top={480}>
    <Quiet I={Bell} title="Nothing new yet" sub="Props and comments on your sessions, and news from your circles and spaces, show up here." />
  </Tray>
);
export const SIerror = () => (
  <Tray top={440}>
    <Quiet I={Bell} title="Couldn’t load these" sub="Check your connection and try again." act="Try again" />
  </Tray>
);
export const SIsmall = () => (
  <Tray h={693} top={72}>
    <H right="1 request">Waiting for you</H>
    <One />
    <Today />
    <Earlier />
  </Tray>
);
/* The moving picture: Accept, saved, 1.2 seconds to read it, and closed up. */
export const SImove = () => {
  const t = useT();
  const YES = 1100,
    SAVED = 1300,
    SHUT = SAVED + 1200;
  const shut = ease(t - SHUT, 340);
  return (
    <Tray>
      <div className="overflow-hidden" style={{ height: 168 * (1 - shut), opacity: 1 - shut }}>
        <H right={t < SAVED ? "1 request" : undefined}>Waiting for you</H>
        <One down={press(t, YES - 90, YES)} done={spring(t - SAVED)} />
      </div>
      <div style={{ marginTop: 24 - 24 * shut }} className="[&>div:first-child]:mt-0">
        <Today />
        <Earlier />
      </div>
    </Tray>
  );
};
