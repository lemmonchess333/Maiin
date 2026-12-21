import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { MARK_BAR, MARK_STEM } from "@/lib/brandMark";
import {
  FORM_SCALE,
  MARK_CENTRE,
  TOTAL_MS,
  dotAt,
  fuseAt,
  sampleMark,
  sizeAt,
  type DotPoint,
} from "@/lib/launchDots";
import { THEME } from "@/lib/theme";

/*
 * DEV/TEST-ONLY launch lab (owner, 5 December 2026). Not in production
 * builds; see the route gating in App.tsx.
 *
 * The Tropos mark forming from dots, on the launch's ground at the launch
 * image's size, for the owner to judge before it goes near the real
 * launch (`LaunchSplash`, whose motion runs off the main thread while the
 * app boots; this draws on a canvas, so the real one would play it as a
 * rendered clip). `window.__launchDots.seek(ms)` draws one moment, so a
 * script can film it frame by frame; `?still=1` holds the first frame.
 */

declare global {
  interface Window {
    __launchDots?: { seek: (ms: number) => void; total: number };
  }
}

/** The mark's height as a share of the screen's longer side, as on the
 *  launch image (brandMark.ts LAUNCH_MARK_SHARE, at 22% of a 2732 square). */
const MARK_SHARE = (0.22 * 518) / 1024;

/** A dot's radius, in points, while the mark forms. */
const DOT_PT = 1.7;

export default function LaunchDotsLab() {
  const reduce = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [run, setRun] = useState(0);
  const still = new URLSearchParams(window.location.search).has("still");

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const bar = new Path2D(MARK_BAR);
    const stem = new Path2D(MARK_STEM);
    const points: DotPoint[] = sampleMark((x, y) =>
      ctx.isPointInPath(bar, x, y)
        ? 0
        : ctx.isPointInPath(stem, x, y)
          ? 1
          : null
    );

    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const size = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      return { w, h };
    };
    let view = size();

    const draw = (ms: number) => {
      const { w, h } = view;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = THEME.bg;
      ctx.fillRect(0, 0, w, h);
      const launchUnit = (Math.max(w, h) * MARK_SHARE) / 518;
      const unit = launchUnit * (reduce ? 1 : sizeAt(ms));
      const cx = w / 2;
      const cy = h / 2;
      const fuse = reduce ? 1 : fuseAt(ms);

      if (fuse < 1) {
        for (const p of points) {
          const d = dotAt(p, ms);
          // A dot's size is in points, at the size the mark forms at;
          // nearer dots are larger and lighter, so the depth reads.
          const r =
            DOT_PT * (unit / (launchUnit * FORM_SCALE)) * d.scale * p.size;
          ctx.fillStyle = d.scale > 1.04 ? THEME.brandLight : THEME.brand;
          ctx.globalAlpha =
            d.alpha * (1 - fuse) * Math.min(1, 0.55 + 0.45 * d.scale);
          ctx.beginPath();
          ctx.arc(cx + d.x * unit, cy + d.y * unit, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (fuse > 0) {
        ctx.globalAlpha = fuse;
        ctx.setTransform(
          dpr * unit,
          0,
          0,
          dpr * unit,
          dpr * (cx - MARK_CENTRE.x * unit),
          dpr * (cy - MARK_CENTRE.y * unit)
        );
        ctx.fillStyle = THEME.brand;
        ctx.fill(bar);
        ctx.fill(stem);
      }
      ctx.globalAlpha = 1;
    };

    window.__launchDots = {
      seek: (ms) => {
        view = size();
        draw(ms);
      },
      total: TOTAL_MS,
    };

    if (still || reduce) {
      draw(reduce ? TOTAL_MS : 0);
      return;
    }
    let raf = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const ms = now - started;
      draw(ms);
      if (ms < TOTAL_MS) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const onResize = () => {
      view = size();
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [run, reduce, still]);

  return (
    <main className="fixed inset-0 bg-background pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)]">
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 size-full"
      />
      {!still && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center pb-[calc(var(--safe-bottom,0px)+24px)]">
          <Button variant="secondary" onClick={() => setRun((n) => n + 1)}>
            Replay
          </Button>
        </div>
      )}
    </main>
  );
}
