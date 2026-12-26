/** Mockup only: Share a run (study 88), ours and theirs together. */
import type { ReactNode } from "react";
import { Camera, Check, EyeOff, Globe, MailWarning, ShieldCheck, Users, WifiOff, X } from "lucide-react";
import { cn } from "@/lib/utils";
import dark from "./assets/post-dark.jpg";
import bright from "./assets/post-light.jpg";
import { Card, Seg, StatusBar } from "./kit";
import { ease, press, spring, useT } from "./motion";
import { Finish } from "./q";

const light = () => !document.documentElement.classList.contains("dark");
/* The post itself, on the map the app makes for it, with its ends cut off.
   Shown whole at every width: its credit must never be cropped. */
const Post = () => (
  <Card className="overflow-hidden">
    <img src={light() ? bright : dark} alt="" className="block aspect-[5/2] w-full" />
    <div className="px-3.5 pb-3 pt-2.5">
      <p className="text-[18px] font-bold leading-tight">Long run</p>
      <p className="mt-0.5 text-[15px] text-muted-foreground">13.5 km · 1:20:40 · 1,148 kcal</p>
      <p className="mt-2 flex items-center gap-1.5 text-[14px] text-foreground/85">
        <ShieldCheck className="size-[17px] text-success-strong" /> Your first and last 200 m are hidden
      </p>
    </div>
  </Card>
);
type Way = { every?: boolean; offline?: boolean; held?: boolean; note?: string; up?: number; chosen?: number; down?: number };
function Ask({ every, offline, held, note, up = 1, chosen = 0, down = 0 }: Way) {
  const rows = [
    [Users, "Followers", "People who follow you"],
    [Globe, "Everyone", "Also shown in Explore"],
    [EyeOff, "Don’t share", every ? "Your runs stay private from now on" : "It stays in your history"],
  ] as const;
  return (
    <>
      <div className="absolute inset-0 z-30 bg-black/65" style={{ opacity: Math.min(1, up) }} />
      <div className="absolute inset-x-0 bottom-0 z-40 rounded-t-[28px] bg-background px-4 pb-6 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]" style={{ transform: `translateY(${(1 - up) * 105}%)` }}>
        <span className="absolute inset-x-0 top-full h-10 bg-background" />
        <span className="mx-auto mb-2.5 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="mb-3 flex items-center gap-3">
          <h1 className="flex-1 text-[23px] font-bold leading-[1.15]">Share this run?</h1>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <X className="size-[19px]" strokeWidth={2.4} />
          </span>
        </div>
        <Post />
        <div className={cn("surface-flat mt-2.5 flex h-[48px] items-center rounded-[18px] bg-card px-4 text-[16px]", !note && "text-muted-foreground")}>{note ?? "Add a note about this run"}</div>
        <Seg small options={["Just this run", window.innerWidth < 360 ? "Every run" : "Every run from now on"]} on={every ? 1 : 0} className="mt-3 [&>span]:h-[38px]" />
        {every && <p className="mt-2 px-1 text-[14px] leading-snug text-muted-foreground">Your runs will do this by themselves. Change it in Settings, under Social &amp; privacy.</p>}
        {offline && (
          <p className="mt-3 flex items-center gap-2 px-1 text-[15px]">
            <WifiOff className="size-[18px] shrink-0 text-warning-strong" /> You’re offline. It posts when you’re back online.
          </p>
        )}
        {held && (
          <Card className="mt-3 p-3.5">
            <p className="flex gap-2.5 text-[15px] leading-snug">
              <MailWarning className="mt-0.5 size-[18px] shrink-0 text-warning-strong" /> Verify your email to post. The link is in your inbox.
            </p>
            <div className="mt-3 flex gap-2">
              {["Resend link", "I’ve verified"].map((x) => (
                <span key={x} className="chip-edge flex h-11 flex-1 items-center justify-center rounded-full bg-muted text-[15px] font-semibold">
                  {x}
                </span>
              ))}
            </div>
          </Card>
        )}
        <Card className="mt-3">
          {rows.map(([I, t, sub], i) => (
            <div key={t} className="flex items-center gap-3 pl-3.5" style={{ opacity: held && i < 2 ? 0.4 : i ? 1 - 0.6 * Math.min(1, chosen) : 1, transform: i ? undefined : `scale(${1 - down * 0.02})` }}>
              <span className="relative flex size-[42px] shrink-0 items-center justify-center rounded-full bg-muted">
                <I className="size-[21px]" strokeWidth={2.1} />
                {i === 0 && chosen > 0 && (
                  <span className="absolute inset-0 flex items-center justify-center rounded-full bg-success text-background" style={{ transform: `scale(${chosen})` }}>
                    <Check className="size-[23px]" strokeWidth={3} />
                  </span>
                )}
              </span>
              <div className={cn("flex min-h-[60px] flex-1 flex-col justify-center py-2 pr-3.5", i < 2 && "border-b border-border")}>
                <p className="text-[17px] font-semibold leading-snug">{t}</p>
                <p className="text-[14px] leading-snug text-muted-foreground">{sub}</p>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}
const Phone = ({ children, h = 852 }: { children: ReactNode; h?: number }) => (
  <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
    <StatusBar />
    {children}
  </div>
);
const DONE = (
  <>
    <Check className="size-[18px] text-success-strong" strokeWidth={3} /> Shared with your followers
    <span className="ml-1 border-l border-border pl-3">Undo</span>
  </>
);
const Photos = ({ show = 1 }: { show?: number }) => (
  <span className="absolute left-1/2 top-[716px] flex -translate-x-1/2 items-center gap-2 text-[15px] font-semibold text-muted-foreground" style={{ opacity: show }}>
    <Camera className="size-[18px]" /> Add photos
  </span>
);
const on = (w: Way, h?: number) => () => (
  <Phone h={h}>
    <Finish />
    <Ask {...w} />
  </Phone>
);
export const SPask = on({});
export const SPevery = on({ every: true });
export const SPoff = on({ offline: true, note: "New route through Brockwell Park" });
export const SPheld = on({ held: true });
export const SPsmall = on({}, 693);
export const SPdone = () => (
  <Phone>
    <Finish said={DONE} />
    <Photos />
  </Phone>
);
/* The moving picture: up, one tap, and the page says who it went to. */
export const SPmove = () => {
  const t = useT();
  const UP = 700,
    YES = 2500,
    AWAY = 2950;
  const up = t < AWAY ? spring(t - UP) : 1 - ease(t - AWAY, 260);
  return (
    <Phone>
      <Finish said={t > AWAY + 200 ? DONE : undefined} pop={spring(t - AWAY - 200)} />
      <Photos show={ease(t - AWAY - 350, 200)} />
      {up > 0 && <Ask up={up} down={press(t, YES - 90, YES)} chosen={spring(t - YES)} />}
    </Phone>
  );
};
