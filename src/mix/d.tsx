/** Mockup only: the weekly print, as the picture "Share your week" makes. Height is minutes trained.
 *  The sheet is the app's own: Story or Square, four backgrounds, a switch for each figure, the public link. */
import { Eye, EyeOff, Share, X } from "lucide-react";
import photo from "@/assets/home/home-run-stone-steps.webp";
import BrandMark from "@/components/ui/BrandMark";
import { cn } from "@/lib/utils";
import { Btn, Seg, StatusBar, Switch, Title } from "./kit";
import { ease, useT } from "./motion";

type S = [day: number, minutes: number, sport: "lift" | "run"];
type Bg = "dark" | "colour" | "clear" | "photo";
/* The season account's week, as the app holds it, with Friday's lift and an easy run on one day. */
const WEEK: S[] = [[0, 52, "lift"], [1, 34, "run"], [2, 49, "lift"], [4, 52, "lift"], [4, 33, "run"], [5, 97, "run"]];
const QUIET: S[] = [[1, 45, "lift"], [5, 28, "run"]];
const W = 312,
  N = 30;
function peaks(week: S[]) {
  const d = W / 7;
  return week.map(([day, min, sport], i) => {
    const same = week.filter((s) => s[0] === day).length > 1;
    const at = same ? (week.slice(0, i).some((s) => s[0] === day) ? 0.27 : -0.27) : 0;
    return { x: (day + 0.5 + at) * d, min, sport, w: same ? 6.2 : 8.2 };
  });
}
/** Lines back to front. The back one's peak is the session's minutes, on one scale for
 *  every card (100 min is full height; a longer one is drawn to the top and says its minutes). */
function Print({ week, h, up = 1, full = 100 }: { week: S[]; h: number; up?: number; full?: number }) {
  const P = peaks(week);
  const floor = h - 84,
    room = floor - 24;
  const ink = { lift: "#8f7cf7", run: "#ff5a7c" };
  const path = (k: number) => {
    const a = (1 - k / (N - 1)) ** 1.7;
    let p = "";
    for (let x = 0; x <= W; x += 1.5) {
      let y = floor + k * 2.7 + Math.sin(x / 23 + k * 0.16) * 0.9 + Math.sin(x / 9.4 - k * 0.2) * 0.3;
      for (const q of P) y -= (Math.min(q.min, full) / full) * room * a * up * Math.exp(-(((x - q.x) / (q.w * (1 + k * 0.034))) ** 2));
      p += `${p ? "L" : "M"}${x} ${y.toFixed(1)}`;
    }
    return p;
  };
  const D = Array.from({ length: N }, (_, k) => path(k));
  const base = "#77748a";
  const stops = P.flatMap((q) => {
    const r = q.w * 2.3;
    return [[q.x - r, base], [q.x - r * 0.42, ink[q.sport]], [q.x + r * 0.42, ink[q.sport]], [q.x + r, base]] as [number, string][];
  }).sort((a, b) => a[0] - b[0]);
  return (
    <svg viewBox={`0 0 ${W} ${h}`} width={W} height={h} className="block overflow-visible">
      <defs>
        <linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" x2={W} y1="0" y2="0">
          {stops.map(([x, c], i) => <stop key={i} offset={x / W} stopColor={c} />)}
        </linearGradient>
        <linearGradient id="fade" x1="0" x2="1"><stop offset="0" stopColor="#000" /><stop offset=".05" stopColor="#fff" /><stop offset=".95" stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
        <mask id="m"><rect x="0" y="-40" width={W} height={h + 40} fill="url(#fade)" /></mask>
        {/* A line is hidden where a nearer one stands before it, with no fill, so it works on a photo and on nothing. */}
        {D.map((_, k) => (
          <mask key={k} id={`k${k}`} maskUnits="userSpaceOnUse" x="0" y="-40" width={W} height={h + 60}>
            <rect x="0" y="-40" width={W} height={h + 60} fill="#fff" />
            {D.slice(k + 1, k + 5).map((d, i) => <path key={i} d={`${d}L${W} ${h + 20}L0 ${h + 20}Z`} fill="#000" />)}
          </mask>
        ))}
      </defs>
      <g mask="url(#m)">
        {D.map((d, k) => <path key={k} d={d} mask={`url(#k${k})`} fill="none" stroke="url(#g)" strokeWidth={k ? 0.95 : 1.7} strokeOpacity={k ? 0.95 - (k / N) * 0.6 : 1} />)}
      </g>
      {P.map((q, i) => (
        <text key={i} x={q.x} y={floor - (Math.min(q.min, full) / full) * room - 9} textAnchor="middle" fontSize="13.5" fontWeight="600" fill="#fff" opacity={ease((up - 0.75) * 4, 1)}>{q.min}</text>
      ))}
    </svg>
  );
}
interface Week { week: S[]; title: [string, string]; dates: string; run: string; lift: string }
const DOUBLE: Week = { week: WEEK, title: ["A double", "on Friday"], dates: "14–20 Dec", run: "32.1 km", lift: "27.9 t" };
const CALM: Week = { week: QUIET, title: ["Two", "sessions"], dates: "21–27 Dec", run: "5.2 km", lift: "6.4 t" };
/** The picture itself, 360 wide: a story is 640 tall, a square 360. */
function Poster({ w, bg = "dark", square, up }: { w: Week; bg?: Bg; square?: boolean; up?: number }) {
  const low = bg === "photo" && !square;
  return (
    <div className="relative overflow-hidden text-white" style={{ width: 360, height: square ? 360 : 640, background: bg === "colour" ? "linear-gradient(150deg,#3a2a86 0%,#17131f 52%,#5a1a35 100%)" : bg === "clear" ? "repeating-conic-gradient(#2a2a30 0% 25%,#1d1d22 0% 50%) 0 0/22px 22px" : "#0e0e11" }}>
      {bg === "photo" && <><img src={photo} alt="" className="absolute inset-0 size-full object-cover" /><span className="absolute inset-0" style={{ background: "linear-gradient(180deg,rgb(10 10 13/.12) 0%,rgb(10 10 13/.1) 26%,rgb(10 10 13/.72) 47%,rgb(10 10 13/.94) 74%)" }} /></>}
      {/* On a photo everything keeps to the lower half, clear of whoever is in it. */}
      <div className={cn("absolute inset-x-[24px]", square ? "top-[22px]" : low ? "top-[258px]" : "top-[58px]")}>
        <Title size={square ? 27 : low ? 27 : 42}>{w.title[0]}{square || low ? " " : <br />}{w.title[1]}</Title>
      </div>
      <div className={cn("absolute left-[24px]", square ? "top-[62px]" : low ? "top-[286px]" : "top-[172px]")}>
        <Print week={w.week} h={square ? 172 : low ? 186 : 292} up={up} />
        <div className="mt-1.5 grid grid-cols-7 text-center text-[13px] font-semibold" style={{ width: W }}>
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className={w.week.some((s) => s[0] === i) ? "" : "opacity-45"}>{d}</span>)}
        </div>
      </div>
      <div className={cn("absolute inset-x-[24px] flex justify-between", square ? "bottom-[50px]" : "bottom-[78px]")}>
        {([[String(w.week.length), "Sessions", ""], [w.run, "Run", "#ff7a95"], [w.lift, "Lifted", "#a596ff"]] as const).map(([v, l, c]) => (
          <span key={l}>
            <span className={cn("block font-bold leading-none", square ? "text-[19px]" : "text-[25px]")} style={c ? { color: c } : undefined}>{v}</span>
            <span className="mt-1 block text-[12.5px] opacity-70">{l}</span>
          </span>
        ))}
      </div>
      <div className={cn("absolute inset-x-[24px] flex items-center justify-between", square ? "bottom-[14px]" : "bottom-[24px]")}>
        <span className="flex items-center gap-1.5 text-[15px] font-bold"><BrandMark className="size-[18px]" /> Tropos</span>
        <span className="text-[12.5px] opacity-75">Sam Rivera · {w.dates}</span>
      </div>
    </div>
  );
}
function Sheet({ w, bg = "dark", square, up }: { w: Week; bg?: Bg; square?: boolean; up?: number }) {
  const k = square ? 1 : 0.585;
  const at = ["dark", "colour", "clear", "photo"].indexOf(bg);
  return (
    <div className="relative h-[852px] w-full overflow-hidden bg-black/70 text-foreground">
      <StatusBar />
      <div className="absolute inset-x-0 bottom-0 top-[64px] flex flex-col rounded-t-[28px] bg-background px-[16px] pt-2 shadow-[inset_0_1px_0_rgb(255_255_255/.1)]">
        <span className="mx-auto block h-[5px] w-[38px] shrink-0 rounded-full bg-foreground/30" />
        <div className="mt-3 flex items-center justify-between">
          <h1 className="text-[1.25rem] font-bold">Share</h1>
          <span className="flex size-[36px] items-center justify-center rounded-full bg-muted text-muted-foreground"><X className="size-[18px]" /></span>
        </div>
        <div className="mx-auto mt-3 shrink-0 overflow-hidden rounded-[18px] shadow-[inset_0_0_0_1px_rgb(255_255_255/.12)] outline outline-1 -outline-offset-1 outline-white/15" style={{ width: 360 * k, height: (square ? 360 : 640) * k }}>
          <div style={{ transform: `scale(${k})`, transformOrigin: "0 0" }}><Poster w={w} bg={bg} square={square} up={up} /></div>
        </div>
        <div className="mt-4"><Seg small options={["Story", "Square"]} on={square ? 1 : 0} /></div>
        <div className="mt-3"><Seg small options={["Dark", "Colour", "Clear", "Photo"]} on={at} /></div>
        <div className="mt-3 flex gap-2">
          {[["Minutes", 1], ["Sessions", 1], ["Run", 1], ["Lift", 1]].map(([t, on]) => {
            const I = on ? Eye : EyeOff;
            return <span key={t} className="chip-edge flex h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[12px] bg-muted text-[0.875rem] font-medium"><I className="size-[15px]" /> {t}</span>;
          })}
        </div>
        {<div className="mt-3 flex items-center gap-3 rounded-[16px] bg-card px-4 py-3"><span className="min-w-0 flex-1"><span className="block text-[0.9375rem] font-medium">Include a public link</span><span className="block text-[0.8125rem] leading-snug text-muted-foreground">Off shares the image only.</span></span><Switch on /></div>}
        <div className="absolute inset-x-[16px] bottom-[34px] bg-background pt-3"><Btn><Share className="size-[18px]" /> Share</Btn></div>
      </div>
    </div>
  );
}
/** The picture alone, filling the phone, as a friend sees it. */
function Story({ w, bg = "dark", up }: { w: Week; bg?: Bg; up?: number }) {
  return <div className="flex h-[852px] w-full items-center overflow-hidden bg-black"><div style={{ width: 393, height: 699 }}><div style={{ transform: `scale(${393 / 360})`, transformOrigin: "0 0" }}><Poster w={w} bg={bg} up={up} /></div></div></div>;
}
export const SDsheet = () => <Sheet w={DOUBLE} />;
export const SDstory = () => {
  const t = useT();
  return <Story w={DOUBLE} up={t < 0 ? 1 : ease(t - 350, 900)} />;
};
export const SDphoto = () => <Story w={DOUBLE} bg="photo" />;
export const SDcolour = () => <Story w={DOUBLE} bg="colour" />;
export const SDcalm = () => <Story w={CALM} />;
export const SDsquare = () => <Sheet w={DOUBLE} square bg="colour" />;
