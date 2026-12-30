import { useEffect, useState } from "react";
import FindingGps from "@/components/run/FindingGps";
import GpsSignalChip from "@/components/run/GpsSignalChip";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";

const phases = [
  { value: "start", label: "Search" },
  { value: "slow", label: "15 sec" },
  { value: "lost", label: "No signal" },
  { value: "off", label: "Off" },
  { value: "fix", label: "Found" },
] as const;
type Phase = (typeof phases)[number]["value"];

// A drawing in screen coordinates. No tiles, location service or cached route.
function Streets({ phase }: { phase: Phase }) {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-x-0 top-0 h-44 overflow-hidden bg-stage"
    >
      <svg
        className="absolute inset-0 size-full text-stage-foreground"
        viewBox="0 0 380 176"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <path
          className="fill-teal/20"
          d="M0 135 Q76 140 133 172 T267 175 L285 212 H0Z"
        />
        <path
          className="fill-teal/10"
          d="M221 30 257 64 331 38 305 0 228 -2Z"
        />
        <g stroke="currentColor" opacity=".12" strokeWidth="2">
          <path d="M-4 20 107 55 169 26 223 -4 M-4 49 98 81 152 57 228 140 375 65 M-8 82 90 108 159 75 M0 111 95 138 134 159 168 127 310 65 366 47 391 55" />
          <path d="M26 -14 2 137 M74 -8 28 135 M97 -9 60 142 M147 -17 102 66 125 104 98 140 M178 -5 143 38 170 82 M202 74 270 175 M245 170 316 130 360 180 M374 24 293 50 309 102 370 80 385 82 M281 121 315 180 M325 103 383 164 M351 89 391 137 M201 21 228 52 255 73 281 119 M245 -20 199 51" />
        </g>
        <path
          stroke="currentColor"
          opacity=".25"
          strokeWidth="5"
          d="M-9 175 133 117 Q190 97 208 66 L246 -9 M115 -4 Q108 53 174 93 T288 184 M182 96 392 7"
        />
        <path
          className="stroke-stage"
          strokeWidth="1.5"
          d="M-9 175 133 117 Q190 97 208 66 L246 -9 M115 -4 Q108 53 174 93 T288 184 M182 96 392 7"
        />
      </svg>
      {phase !== "off" && phase !== "lost" && (
        <div className="absolute inset-0 grid place-items-center">
          <span
            className="absolute size-36 rounded-full border border-running bg-running/15 motion-safe:transition-transform motion-safe:duration-500"
            style={{
              transform:
                phase === "fix"
                  ? "scale(0.1)"
                  : phase === "slow"
                    ? "scale(0.55)"
                    : "scale(1)",
            }}
          />
          <span className="z-10 size-3.5 rounded-full border-2 border-white bg-running" />
        </div>
      )}
    </div>
  );
}

const outcomes = {
  now: "Timing started. Distance waits for a GPS fix.",
  offline: "Time only. Add the distance after the run.",
  indoor: "Treadmill run. Add the distance from the treadmill.",
  settings: "Settings preview. Turn location on to see the signal return.",
} as const;

export default function TourGps({ onClose }: { onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>("start");
  const [outcome, setOutcome] = useState<keyof typeof outcomes>();
  const [cover, setCover] = useState(390);
  function select(value: Phase) {
    setOutcome(undefined);
    setPhase(value);
  }
  useEffect(() => {
    if (phase !== "start" || outcome) return;
    const id = window.setTimeout(() => setPhase("slow"), 15000);
    return () => window.clearTimeout(id);
  }, [phase, outcome]);
  const waiting = !outcome && phase !== "fix";
  const located = phase === "start" || phase === "slow";
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Choose a signal. This demo never uses your location, opens Settings or
        records a run.
      </p>
      <SegmentedControl<Phase>
        ariaLabel="Sample GPS signal"
        layout="fill-wrap"
        value={phase}
        options={[...phases]}
        onChange={select}
        onReselect={select}
      />
      <div
        className="dark on-photo on-stage relative isolate overflow-hidden rounded-3xl bg-background text-foreground"
        style={waiting ? { height: `calc(11rem + ${cover}px)` } : undefined}
      >
        <Streets phase={phase} />
        {waiting ? (
          <FindingGps
            native
            accuracy={located ? (phase === "start" ? 45 : 25) : null}
            quality={
              located ? (phase === "start" ? "weak" : "fair") : "searching"
            }
            located={located}
            seconds={phase === "slow" ? 15 : 0}
            denied={phase === "off"}
            failed={phase === "lost"}
            onStartNow={() => setOutcome("now")}
            onNoGps={() => setOutcome("offline")}
            onTreadmill={() => setOutcome("indoor")}
            onOpenSettings={() => setOutcome("settings")}
            onCancel={onClose}
            onCoverChange={setCover}
          />
        ) : (
          <div className="space-y-4 px-4 pb-5 pt-48">
            {outcome ? (
              <p role="status">{outcomes[outcome]}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 role="status" className="text-h2 font-extrabold">
                    GPS found
                  </h3>
                  <GpsSignalChip
                    accuracy={6}
                    signalQuality="strong"
                    isTracking
                    pointCount={1}
                  />
                </div>
                <p>Accurate to ±6 m. Your run would start automatically.</p>
              </>
            )}
            {(outcome === "now" || outcome === "settings") && (
              <Button fullWidth onClick={() => select("fix")}>
                {outcome === "settings"
                  ? "Simulate location on"
                  : "Simulate GPS fix"}
              </Button>
            )}
            <Button
              variant="secondary"
              fullWidth
              onClick={() => select("start")}
            >
              Replay search
            </Button>
            <Button fullWidth variant="ghost" onClick={onClose}>
              Finish preview
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
