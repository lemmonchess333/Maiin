import { useRef, type Ref } from "react";
import { Play } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  SettingsGroup,
  SettingsItem,
  SettingsRow,
} from "@/components/settings/SettingsList";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import {
  SIGNATURES,
  type HapticName,
  type HapticShape,
} from "@/lib/hapticPatterns";
import { useHapticsLevel, type HapticsLevel } from "@/lib/hapticsPreference";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";
import { cn } from "@/lib/utils";

const LEVELS: { value: HapticsLevel; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "key", label: "Key moments" },
  { value: "all", label: "All" },
];

const FELT: Record<HapticsLevel, string> = {
  all: "Buttons, sets, rests and rewards",
  key: "Sets, rests, splits and new bests, and when something goes wrong",
  off: "Nothing is felt on this phone",
};

/** What the phone plays for a value moving is UIKit's own tick, which has no
 *  shape of ours to draw: one light tap. */
const ONE_TICK: HapticShape = {
  events: [{ kind: "tap", at: 0, intensity: 0.45, sharpness: 0.8 }],
};

const SAMPLES: {
  name: HapticName;
  shape: HapticShape;
  label: string;
  words: string;
  /** Purple is lifting's and gold a new best's; a tick is neither. */
  colour: string;
}[] = [
  {
    name: "select",
    shape: ONE_TICK,
    label: "Option picked",
    words: "One tick",
    colour: "text-foreground",
  },
  {
    name: "setLogged",
    shape: SIGNATURES.setLogged,
    label: "Set logged",
    words: "A knock and its echo",
    colour: "text-lifting-strong",
  },
  {
    name: "restOver",
    shape: SIGNATURES.restOver,
    label: "Rest over",
    words: "Two firm pulses",
    colour: "text-lifting-strong",
  },
  {
    name: "newBest",
    shape: SIGNATURES.newBest,
    label: "New best",
    words: "Three taps and a fade",
    colour: "text-achievement",
  },
];

/** The picture's scale: px to a second along, and px tall at full strength. */
const PX_PER_SECOND = 100;
const TALL = 28;
const TAP_WIDE = 5;

/** Where each bar stands, px from the first: as it is timed, and 3 px clear
 *  of the one before where two come closer than they are wide. */
function barsOf(shape: HapticShape) {
  const fades = shape.curve?.at(-1)?.value === 0;
  const bars: {
    at: number;
    wide: number;
    tall: number;
    gap: number;
    pale: boolean;
  }[] = [];
  let end = -3;
  for (const { kind, at, duration = 0, intensity } of shape.events) {
    const wide =
      kind === "tap" ? TAP_WIDE : Math.round(duration * PX_PER_SECOND);
    const left = Math.max(end + 3, Math.round(at * PX_PER_SECOND));
    bars.push({
      at,
      wide,
      tall: Math.max(8, Math.round(intensity * TALL)),
      gap: left - Math.max(end, 0),
      pale: fades && kind === "buzz",
    });
    end = left + wide;
  }
  return bars;
}

/**
 * A haptic drawn from the shape the phone plays (`hapticPatterns.ts`), so
 * the two cannot part: a bar a tap, a wider one a buzz, as tall as it is
 * strong, spaced as it is timed. A buzz that fades is drawn paler.
 */
function ShapeBars({
  shape,
  className,
  ref,
}: {
  shape: HapticShape;
  className: string;
  ref: Ref<HTMLSpanElement>;
}) {
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn("flex shrink-0 items-center", className)}
      style={{ height: TALL }}
    >
      {barsOf(shape).map((bar) => (
        <span
          key={bar.at}
          data-at={bar.at}
          className={cn("rounded-[3px] bg-current", bar.pale && "opacity-45")}
          style={{ width: bar.wide, height: bar.tall, marginLeft: bar.gap }}
        />
      ))}
    </span>
  );
}

function SampleRow({
  name,
  shape,
  label,
  words,
  colour,
}: (typeof SAMPLES)[number]) {
  const bars = useRef<HTMLSpanElement>(null);
  const reducedMotion = useReducedMotion();
  /* The bars beat with it, so there is something to see on a browser that
     cannot buzz, which is every one on an iPhone. */
  const feel = () => {
    haptic(name, { sample: true });
    if (reducedMotion) return;
    for (const bar of bars.current?.children ?? [])
      bar.animate(
        [
          { transform: "scaleY(1)" },
          { transform: "scaleY(1.4)", offset: 0.3 },
          { transform: "scaleY(1)" },
        ],
        {
          duration: 240,
          delay: Number((bar as HTMLElement).dataset.at) * 1000,
          easing: "ease-out",
        }
      );
  };
  return (
    <SettingsRow
      label={label}
      description={words}
      trailing={
        <span className="flex items-center gap-3">
          <ShapeBars ref={bars} shape={shape} className={colour} />
          <IconButton
            variant="secondary"
            aria-label={`Feel it: ${label}`}
            icon={<Play className="size-[15px] fill-current" />}
            onClick={feel}
          />
        </span>
      }
    />
  );
}

/**
 * How much of the app is felt, and what four of its haptics feel like
 * (§14az). Kept on this phone, like the sound switches: an iPhone and an
 * iPad on one account can differ. A sample plays whatever the choice, so a
 * person can find out what they would be turning on.
 */
export default function HapticsGroup() {
  const [level, setLevel] = useHapticsLevel();
  return (
    <SettingsGroup title="Haptics" footer="Kept on this phone.">
      <SettingsItem className="space-y-2.5">
        <SegmentedControl
          ariaLabel="Haptics"
          layout="fill-wrap"
          options={LEVELS}
          value={level}
          onChange={(next) => {
            setLevel(next);
            trackSettingsEvent("settings_toggle_changed", {
              toggle: "haptics",
              value: next,
            });
          }}
        />
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {FELT[level]}
        </p>
      </SettingsItem>
      {SAMPLES.map((sample) => (
        <SampleRow key={sample.name} {...sample} />
      ))}
    </SettingsGroup>
  );
}
