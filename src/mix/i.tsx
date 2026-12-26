/** Mockup only: the Activity inbox (study 90), ours and theirs together.
    Every line says only what a notification carries (useNotifications). */
import type { ReactNode } from "react";
import { Bell, CalendarClock, Check, Medal, MessageCircle, RefreshCw, Search, Settings, UserCheck, UserPlus, X } from "lucide-react";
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
const Lead = ({ who, Mark }: { who?: string; Mark: I }) =>
  who ? (
    <span className="relative shrink-0">
      <Face who={who} className="size-[46px]" />
      <span className="absolute -bottom-0.5 -right-1 flex size-[22px] items-center justify-center rounded-full bg-background shadow-[0_0_0_2px_hsl(var(--card))]">
        <Mark className="size-[13px]" strokeWidth={2.4} />
      </span>
    </span>
  ) : (
    <span className="flex size-[46px] shrink-0 items-center justify-center rounded-full bg-muted">
      <Mark className="size-[22px]" />
    </span>
  );
function Item({ who, Mark, name, say, when, fresh, last }: { who?: string; Mark: I; name?: string; say: string; when: string; fresh?: boolean; last?: boolean }) {
  return (
    <div className="flex items-center gap-3 pl-3">
      <Lead who={who} Mark={Mark} />
      <div className={cn("relative flex min-h-[68px] flex-1 items-center py-2.5 pr-3", !last && "border-b border-border")}>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] leading-snug">
            {name && <b className="font-bold">{name} </b>}
            {say}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[14px] text-muted-foreground">
            {fresh && <span className="size-[8px] shrink-0 rounded-full bg-lifting" />}
            {when}
          </p>
        </div>
      </div>
    </div>
  );
}
/* A request: a person to answer, never a line in a list. */
function Request({ who, name, when, fail, down = 0, done = 0, gone = 0, last = true }: { who: string; name: string; when: string; fail?: boolean; down?: number; done?: number; gone?: number; last?: boolean }) {
  const h = (fail ? 162 : 134) + (last ? 0 : 1);
  return (
    <div className="overflow-hidden" style={{ height: done ? 134 + (68 - 134) * Math.min(1, gone) : h }}>
      <div className={cn("p-3.5", !last && "border-b border-border")}>
        <div className="flex items-center gap-3.5">
          <Face who={who} className="size-[46px]" />
          <div className="flex-1">
            <p className="text-[17px] font-bold leading-snug">{name}</p>
            <p className="text-[14px] text-muted-foreground">{done > 0.5 ? "Follows you now" : `Wants to follow you · ${when}`}</p>
          </div>
          {done > 0 && (
            <span className="flex size-[30px] items-center justify-center rounded-full bg-success text-background" style={{ transform: `scale(${done})` }}>
              <Check className="size-[18px]" strokeWidth={3} />
            </span>
          )}
        </div>
        <div className="mt-3 flex gap-2.5" style={{ opacity: 1 - Math.min(1, done * 1.6) }}>
          <Btn className="!h-[48px] flex-1" style={{ transform: `scale(${1 - down * 0.04})` }}>
            Accept
          </Btn>
          <Btn kind="quiet" className="!h-[48px] flex-1">
            Decline
          </Btn>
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
      <Item who="jo" Mark={PropsIcon} name="Jo Mensah" say="gave you props" when="26 min ago" fresh />
      <Item who="alex" Mark={MessageCircle} name="Alex Reid" say="commented on your activity" when="29 min ago" fresh />
      <Item Mark={Medal} say="You finished 3rd in your league" when="15 h ago" last />
    </Card>
  </>
);
const Earlier = () => (
  <>
    <H>Earlier</H>
    <Card>
      <Item who="nina" Mark={PropsIcon} name="Nina Falk" say="gave you props" when="Yesterday" />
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
export const SItwo = () => (
  <Tray>
    <H right="2 requests">Waiting for you</H>
    <Card>
      <Request who="omar" name="Omar Haddad" when="6 h ago" last={false} />
      <Request who="dan" name="Dan Costa" when="2 weeks ago" />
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
/* The moving picture: Accept, the tick, and the list closes up. */
export const SImove = () => {
  const t = useT();
  const YES = 1100,
    SHUT = 1900,
    AWAY = 3300;
  const away = ease(t - AWAY, 320);
  return (
    <Tray>
      <div className="overflow-hidden" style={{ height: (34 + 134) * (1 - away) - (t > SHUT ? 66 * spring(t - SHUT) * (1 - away) : 0), opacity: 1 - away }}>
        <H right={t < YES ? "1 request" : undefined}>Waiting for you</H>
        <One down={press(t, YES - 90, YES)} done={spring(t - YES)} gone={spring(t - SHUT)} />
      </div>
      <div style={{ marginTop: 24 - 24 * away }} className="[&>div:first-child]:mt-0">
        <Today />
        <Earlier />
      </div>
    </Tray>
  );
};
