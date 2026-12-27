import { EASE_OUT, SPRING_SNAP } from "@/lib/motion";
import { useState, type PointerEvent, type ReactNode } from "react";
import { m } from "framer-motion";
import { cn } from "@/lib/utils";

const MAX_TILT_DEG = 14;

interface TiltState {
  rotateX: number;
  rotateY: number;
  sheenX: number;
  sheenY: number;
  active: boolean;
}

const REST: TiltState = {
  rotateX: 0,
  rotateY: 0,
  sheenX: 50,
  sheenY: 50,
  active: false,
};

/**
 * Interactive physical 3D tilt wrapper for earned badges and challenge medals
 * (Apple Fitness Awards inspection feel).
 *
 * - Inactive until `enabled` is true (so pre-reveal seal-break taps pass
 *   straight through and Reduce Motion users get a still medal).
 * - While dragging across the medal, tilts smoothly up to ±14° around X/Y
 *   with a shifting specular highlight sweep, then snaps back on release via
 *   `SPRING_SNAP`.
 */
export function TiltMedallion({
  enabled,
  className,
  children,
}: {
  enabled: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [tilt, setTilt] = useState<TiltState>(REST);

  if (!enabled) return <>{children}</>;

  const updateFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(
      -1,
      Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1)
    );
    const ny = Math.max(
      -1,
      Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1)
    );
    setTilt({
      rotateX: -ny * MAX_TILT_DEG,
      rotateY: nx * MAX_TILT_DEG,
      sheenX: Math.round(50 + nx * 32),
      sheenY: Math.round(50 + ny * 32),
      active: true,
    });
  };

  const reset = () => setTilt(REST);

  return (
    <div
      data-testid="tilt-medallion"
      data-tilting={tilt.active ? "true" : undefined}
      className={cn(
        "relative touch-none select-none cursor-grab active:cursor-grabbing",
        className
      )}
      style={{ perspective: 600 }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        updateFromPointer(e);
      }}
      onPointerMove={(e) => {
        if (!tilt.active) return;
        updateFromPointer(e);
      }}
      onPointerUp={reset}
      onPointerCancel={reset}
      onPointerLeave={reset}
    >
      <m.div
        animate={{ rotateX: tilt.rotateX, rotateY: tilt.rotateY }}
        transition={
          tilt.active ? { duration: 0.06, ease: EASE_OUT } : SPRING_SNAP
        }
        style={{ transformStyle: "preserve-3d" }}
        className="relative"
      >
        {children}
        {/* Specular highlight sweep — opacity-only GPU transition while tilting. */}
        <span
          aria-hidden="true"
          data-testid="tilt-medallion-sheen"
          className={cn(
            "pointer-events-none absolute inset-0 rounded-3xl transition-opacity duration-200",
            tilt.active ? "opacity-100" : "opacity-0"
          )}
          style={{
            background: `radial-gradient(circle at ${tilt.sheenX}% ${tilt.sheenY}%, hsl(var(--stage-foreground) / 0.28), transparent 62%)`,
          }}
        />
      </m.div>
    </div>
  );
}

export default TiltMedallion;
