import { useEffect, useState } from "react";
import { m } from "framer-motion";
import {
  Activity,
  Bell,
  Dumbbell,
  EyeOff,
  Info,
  Moon,
  Play,
  Plus,
  Search,
  Settings,
  Smartphone,
  Sun,
  Trash2,
} from "lucide-react";
import { StreakIcon } from "@/components/icons/TroposIcons";
import Button from "@/components/ui/Button";
import BackButton from "@/components/ui/BackButton";
import IconButton from "@/components/ui/IconButton";
import RunControlButton from "@/components/ui/RunControlButton";
import Card from "@/components/ui/Card";
import { Banner } from "@/components/ui/Banner";
import { Toggle } from "@/components/ui/Toggle";
import { Select } from "@/components/ui/Select";
import RangeInput from "@/components/ui/RangeInput";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Dialog } from "@/components/ui/Dialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ChoiceSheet } from "@/components/ui/ChoiceSheet";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/LoadingSkeleton";
import SectionHeading from "@/components/ui/SectionHeading";
import OptionMark from "@/components/ui/OptionMark";
import SectionLabel from "@/components/ui/SectionLabel";
import ProgressRing from "@/components/ui/ProgressRing";
import { Spinner } from "@/components/ui/Spinner";
import Tooltip from "@/components/ui/Tooltip";
import ScanDemo from "@/components/paywall/ScanDemo";
import BrandMark from "@/components/ui/BrandMark";
import { FOOD_ART, type FoodArtKind } from "@/lib/foodArt.data";
import { foodArtUrl } from "@/lib/foodArt";
import {
  DURATION_BASE,
  DURATION_FAST,
  DURATION_SLOW,
  EASE_OUT,
  SPRING_POP,
  SPRING_SNAP,
} from "@/lib/motion";
import { THEME } from "@/lib/theme";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { optionTile } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";

/*
 * DEV/TEST-ONLY design system gallery (`/dev/ui`). Stripped from production
 * builds via `import.meta.env.MODE !== "production"` in App.tsx.
 *
 * Shows every core stateful primitive, token swatch, typography tier, motion
 * curve/duration, and the natural-colour food art set in live light/dark mode,
 * enlarged Dynamic Type scales up to 2x, Reduce Transparency, and 320px width.
 */

const TEXT_SCALES = [
  { value: "1", label: "1x" },
  { value: "1.35", label: "1.35x" },
  { value: "1.75", label: "1.75x" },
  { value: "2", label: "2x" },
] as const;

const FOOD_KINDS = Object.keys(FOOD_ART) as FoodArtKind[];

export default function DesignSystemLab() {
  const [dark, setDark] = useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.classList.contains("dark")
      : true
  );
  const [textScale, setTextScale] = useState<string>("1");
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const [narrowFrame, setNarrowFrame] = useState(false);
  const [segTrack, setSegTrack] = useState("lift");
  const [option, setOption] = useState("Build muscle");
  const [segTab, setSegTab] = useState("following");
  const [toggleOn, setToggleOn] = useState(true);
  const [toggleOff, setToggleOff] = useState(false);
  const [selectVal, setSelectVal] = useState("4");
  const [inputVal, setInputVal] = useState("Bench press");
  const [rangeVal, setRangeVal] = useState(65);
  const [bannerOpen, setBannerOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [choiceOpen, setChoiceOpen] = useState(false);
  const [motionTick, setMotionTick] = useState(0);

  const macroPalette = useMacroPalette();

  useEffect(() => {
    const root = document.documentElement;
    const hadDark = root.classList.contains("dark");
    const prevFontSize = root.style.fontSize;
    const prevTrans = root.dataset.reducedTransparency;
    return () => {
      root.classList.toggle("dark", hadDark);
      root.style.fontSize = prevFontSize;
      if (prevTrans === undefined) delete root.dataset.reducedTransparency;
      else root.dataset.reducedTransparency = prevTrans;
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    const scale = Number(textScale);
    document.documentElement.style.fontSize =
      scale === 1 ? "" : `${Math.round(scale * 16)}px`;
  }, [textScale]);

  useEffect(() => {
    if (reduceTransparency) {
      document.documentElement.dataset.reducedTransparency = "true";
    } else {
      delete document.documentElement.dataset.reducedTransparency;
    }
  }, [reduceTransparency]);

  return (
    <div className="min-h-dvh bg-background text-foreground pb-16">
      {/* Sticky dev toolbar */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/92 backdrop-blur-md transparency-reduce:backdrop-blur-none transparency-reduce:bg-background px-4 py-3">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BrandMark className="size-6" />
            <h1 className="text-h3 font-bold tracking-tight text-foreground">
              Design system
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl<string>
              ariaLabel="Dynamic Type scale"
              layout="wrap"
              value={textScale}
              onChange={(v) => {
                haptic("select");
                setTextScale(v);
              }}
              options={TEXT_SCALES.map((s) => ({
                value: s.value,
                label: s.label,
              }))}
            />
            <IconButton
              aria-label="Toggle 320px narrow frame"
              aria-pressed={narrowFrame}
              variant={narrowFrame ? "primary" : "secondary"}
              icon={<Smartphone />}
              onClick={() => {
                haptic("select");
                setNarrowFrame((n) => !n);
              }}
            />
            <IconButton
              aria-label="Toggle Reduce Transparency"
              aria-pressed={reduceTransparency}
              variant={reduceTransparency ? "primary" : "secondary"}
              icon={<EyeOff />}
              onClick={() => {
                haptic("select");
                setReduceTransparency((r) => !r);
              }}
            />
            <IconButton
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              variant="secondary"
              icon={dark ? <Sun /> : <Moon />}
              onClick={() => {
                haptic("select");
                setDark((d) => !d);
              }}
            />
          </div>
        </div>
      </header>

      <main
        className={cn(
          "mx-auto space-y-8 px-4 pt-6",
          narrowFrame
            ? "max-w-[320px] border-x border-dashed border-border"
            : "max-w-2xl"
        )}
      >
        {/* 1. Colours */}
        <section className="space-y-3" aria-labelledby="ds-colours">
          <SectionHeading id="ds-colours">Colours</SectionHeading>
          <Card size="hero" tone="flat" className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                {
                  name: "Chrome primary",
                  cls: "bg-primary text-primary-foreground",
                },
                { name: "Lifting", cls: "bg-lifting-fill text-white" },
                { name: "Running", cls: "bg-running-fill text-white" },
                { name: "Nutrition", cls: "bg-nutrition-fill text-white" },
                { name: "Hydration", cls: "bg-teal text-teal-foreground" },
                {
                  name: "Achievement",
                  cls: "bg-achievement-bg text-achievement-strong ring-1 ring-inset ring-achievement/40",
                },
                { name: "Success", cls: "bg-success-bg text-success-strong" },
                { name: "Warning", cls: "bg-warning-bg text-warning-strong" },
                {
                  name: "Destructive",
                  cls: "bg-destructive text-destructive-foreground",
                },
              ].map((swatch) => (
                <div
                  key={swatch.name}
                  className={cn(
                    "flex min-h-11 items-center justify-center rounded-xl px-3 py-2 text-xs font-semibold",
                    swatch.cls
                  )}
                >
                  {swatch.name}
                </div>
              ))}
            </div>

            <div className="space-y-2 pt-1">
              <SectionLabel>Macro palette (theme-aware)</SectionLabel>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    [
                      "Protein",
                      macroPalette.accent.protein,
                      macroPalette.text.protein,
                    ],
                    [
                      "Carbs",
                      macroPalette.accent.carbs,
                      macroPalette.text.carbs,
                    ],
                    ["Fat", macroPalette.accent.fat, macroPalette.text.fat],
                  ] as const
                ).map(([label, fill, text]) => (
                  <div key={label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span style={{ color: text }}>{label}</span>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        75%
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full track-cut">
                      <div
                        className="h-full w-3/4 rounded-full"
                        style={{ backgroundColor: fill }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </section>

        {/* 2. Typography */}
        <section className="space-y-3" aria-labelledby="ds-type">
          <SectionHeading id="ds-type">Typography</SectionHeading>
          <Card size="hero" tone="flat" className="space-y-3">
            <div className="space-y-1">
              <SectionLabel>
                Scale (Barlow 400 to 700, additive Dynamic Type)
              </SectionLabel>
              <p className="text-display font-bold font-figure tabular-nums">
                2,340
              </p>
              <p className="text-hero font-bold">Hero title (36 px)</p>
              <p className="text-h1 font-bold">Page title h1 (32 px)</p>
              <p className="text-h2 font-bold">Section hero h2 (25 px)</p>
              <p className="text-h3 font-semibold">Page heading h3 (20 px)</p>
              <p className="text-body">
                Body text (17 px) with an inline number{" "}
                <span className="font-mono">3 sets x 8 reps</span>.
              </p>
              <p className="text-small text-muted-foreground">
                Secondary text (15 px) for descriptions and metadata.
              </p>
              <p className="text-micro text-muted-foreground">
                Micro label (13 px) sentence case.
              </p>
              <p className="text-caption font-mono tabular-nums text-muted-foreground">
                11 px floor (dense numerals only)
              </p>
            </div>
            <div className="border-t border-border pt-3 overflow-hidden">
              <SectionLabel>Display figure (clocks and finishes)</SectionLabel>
              <p className="ds-display-figure text-lifting break-words">
                2,340
                <span className="ml-2 font-sans not-italic text-h3 font-medium text-muted-foreground">
                  kg
                </span>
              </p>
            </div>
          </Card>
        </section>

        {/* 3. Radii, Elevation & Motion */}
        <section className="space-y-3" aria-labelledby="ds-surfaces">
          <SectionHeading
            id="ds-surfaces"
            action={
              <Button
                variant="ghost"
                size="md"
                onClick={() => {
                  haptic("select");
                  setMotionTick((t) => t + 1);
                }}
              >
                Replay motion
              </Button>
            }
          >
            Surfaces &amp; motion
          </SectionHeading>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card size="hero" tone="card">
              <SectionLabel>Hero card</SectionLabel>
              <p className="mt-1 text-small font-semibold">
                rounded-2xl · card-shadow
              </p>
            </Card>
            <Card size="compact" tone="flat">
              <SectionLabel>Compact flat</SectionLabel>
              <p className="mt-1 text-small font-semibold">
                rounded-xl · surface-flat
              </p>
            </Card>
            <Card size="compact" tone="muted">
              <SectionLabel>Muted inset</SectionLabel>
              <p className="mt-1 text-small font-semibold">
                rounded-xl · bg-muted
              </p>
            </Card>
          </div>
          <Card size="compact" tone="flat" className="space-y-2">
            <SectionLabel>Duration scale &amp; springs</SectionLabel>
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  label: "FAST (150ms)",
                  transition: { duration: DURATION_FAST, ease: EASE_OUT },
                },
                {
                  label: "BASE (250ms)",
                  transition: { duration: DURATION_BASE, ease: EASE_OUT },
                },
                {
                  label: "SLOW (350ms)",
                  transition: { duration: DURATION_SLOW, ease: EASE_OUT },
                },
              ].map((item) => (
                <m.div
                  key={`${item.label}-${motionTick}`}
                  initial={{ opacity: 0.25, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={item.transition}
                  className="rounded-xl bg-muted px-2.5 py-2 text-center text-xs font-semibold text-foreground"
                >
                  {item.label}
                </m.div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "SPRING_SNAP", transition: SPRING_SNAP },
                { label: "SPRING_POP", transition: SPRING_POP },
              ].map((item) => (
                <m.div
                  key={`${item.label}-${motionTick}`}
                  initial={{ scale: 0.9 }}
                  animate={{ scale: 1 }}
                  transition={item.transition}
                  className="rounded-full bg-muted px-3 py-2 text-center text-xs font-semibold text-foreground chip-edge"
                >
                  {item.label}
                </m.div>
              ))}
            </div>
          </Card>
        </section>

        {/* 4. Buttons & Actions */}
        <section className="space-y-3" aria-labelledby="ds-buttons">
          <SectionHeading id="ds-buttons">
            Buttons &amp; controls
          </SectionHeading>
          <Card size="hero" tone="flat" className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button variant="primary">Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button
                variant="destructive"
                leftIcon={<Trash2 className="size-4" />}
              >
                Delete
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="sport" leftIcon={<Play className="size-4" />}>
                Start run
              </Button>
              <Button variant="sport-tinted">Run tinted</Button>
              <Button
                variant="lifting-tinted"
                leftIcon={<Dumbbell className="size-4" />}
              >
                Lift tinted
              </Button>
              <Button variant="nutrition">Log food</Button>
              <Button variant="nutrition-tinted">Food tinted</Button>
              <Button variant="destructive-tinted">Remove</Button>
              <a
                href="#ds-colours"
                className="link-standalone inline-flex min-h-11 items-center px-2 text-sm font-medium"
              >
                Standalone link
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm">Small (36 px)</Button>
              <Button size="md">Default (44 px)</Button>
              <Button size="lg">Large (52 px)</Button>
              <Button variant="neutral" disabled>
                Disabled
              </Button>
              <Button variant="neutral" loading>
                Saving
              </Button>
            </div>
            <div className="flex items-center gap-6 border-t border-border pt-3">
              <BackButton onClick={() => haptic("light")} />
              <BackButton
                label="Progress"
                quiet
                onClick={() => haptic("light")}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
              <IconButton
                aria-label="Settings"
                variant="secondary"
                icon={<Settings />}
              />
              <IconButton
                aria-label="Add item"
                variant="primary"
                icon={<Plus />}
              />
              <IconButton
                aria-label="Notifications"
                variant="ghost"
                icon={<Bell />}
              />
              <RunControlButton
                variant="primary"
                size="sm"
                aria-label="Start run control"
                icon={<Play className="size-5" />}
                onClick={() => haptic("medium")}
              />
              <Tooltip content="Tooltip opens on tap and closes on outside tap.">
                <Button
                  variant="secondary"
                  size="md"
                  leftIcon={<Info className="size-4" />}
                >
                  Tooltip
                </Button>
              </Tooltip>
              <Spinner size="sm" label="Loading preview" />
              <ProgressRing
                value={0.72}
                size={48}
                stroke={4}
                color={THEME.lifting}
              >
                <span className="text-caption font-bold font-figure tabular-nums">
                  72%
                </span>
              </ProgressRing>
            </div>
          </Card>
        </section>

        {/* 5. Form controls & Navigation */}
        <section className="space-y-3" aria-labelledby="ds-inputs">
          <SectionHeading id="ds-inputs">Inputs &amp; segments</SectionHeading>
          <Card size="hero" tone="flat" className="space-y-4">
            <div className="space-y-2">
              <SectionLabel>Track segmented control</SectionLabel>
              <SegmentedControl<string>
                ariaLabel="Training mode"
                value={segTrack}
                onChange={setSegTrack}
                options={[
                  { value: "lift", label: "Lift" },
                  { value: "run", label: "Run" },
                  { value: "circuit", label: "Circuit" },
                ]}
              />
            </div>
            <div className="space-y-2">
              <SectionLabel>Underline tabs</SectionLabel>
              <SegmentedControl<string>
                ariaLabel="Feed view"
                emphasis="tabs"
                value={segTab}
                onChange={setSegTab}
                options={[
                  { value: "following", label: "Following" },
                  { value: "spaces", label: "Spaces" },
                  { value: "explore", label: "Explore" },
                ]}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <SectionLabel>Text field (.ds-input)</SectionLabel>
                <input
                  type="text"
                  className="ds-input"
                  value={inputVal}
                  onChange={(e) => setInputVal(e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <SectionLabel>Select primitive</SectionLabel>
                <Select
                  value={selectVal}
                  onChange={(e) => setSelectVal(e.target.value)}
                >
                  <option value="3">3 days a week</option>
                  <option value="4">4 days a week</option>
                  <option value="5">5 days a week</option>
                </Select>
              </label>
            </div>
            <div className="space-y-2">
              <SectionLabel>
                Options in a list (optionTile, OptionMark)
              </SectionLabel>
              <div role="radiogroup" aria-label="Goal" className="space-y-2">
                {["Build muscle", "Run a race"].map((goal) => (
                  <button
                    key={goal}
                    type="button"
                    role="radio"
                    aria-checked={option === goal}
                    onClick={() => setOption(goal)}
                    className={cn(
                      optionTile(option === goal, "card"),
                      "flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-[14px] text-left text-base font-semibold"
                    )}
                  >
                    {goal}
                    <OptionMark picked={option === goal} />
                  </button>
                ))}
              </div>
            </div>
            <div>
              <SectionLabel>Rows (row-divider)</SectionLabel>
              {["Body weight", "Lifting weight", "Height"].map((row) => (
                <p key={row} className="row-divider py-3 text-base">
                  {row}
                </p>
              ))}
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <SectionLabel>Range input</SectionLabel>
                <span className="text-xs font-mono tabular-nums text-muted-foreground">
                  {rangeVal}%
                </span>
              </div>
              <RangeInput
                aria-label="Sample intensity"
                min={0}
                max={100}
                value={rangeVal}
                onChange={(e) => setRangeVal(Number(e.target.value))}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-3">
              <div className="flex items-center gap-2">
                <Toggle
                  checked={toggleOn}
                  onChange={() => setToggleOn((v) => !v)}
                  label="Enabled toggle"
                />
                <span className="text-small">On</span>
              </div>
              <div className="flex items-center gap-2">
                <Toggle
                  checked={toggleOff}
                  onChange={() => setToggleOff((v) => !v)}
                  label="Off toggle"
                />
                <span className="text-small">Off</span>
              </div>
              <div className="flex items-center gap-2">
                <Toggle
                  checked={true}
                  disabled
                  onChange={() => {}}
                  label="Disabled toggle"
                />
                <span className="text-small text-muted-foreground">
                  Disabled
                </span>
              </div>
            </div>
          </Card>
        </section>

        {/* 6. Banners, Overlays & States */}
        <section className="space-y-3" aria-labelledby="ds-feedback">
          <SectionHeading id="ds-feedback">
            Banners, sheets &amp; states
          </SectionHeading>
          <div className="space-y-2">
            {bannerOpen ? (
              <Banner
                variant="info"
                title="Info banner"
                description="Inline state notice using coral 6% wash."
                onDismiss={() => setBannerOpen(false)}
                dismissLabel="Dismiss info banner"
              />
            ) : (
              <Button
                variant="ghost"
                size="md"
                onClick={() => {
                  haptic("select");
                  setBannerOpen(true);
                }}
              >
                Restore info banner
              </Button>
            )}
            <Banner
              variant="warning"
              title="Warning banner"
              description="Amber surface for cautions and schedule adjustments."
            />
            <Banner
              variant="neutral"
              description="Offline: saved on this device and queued to sync."
            />
          </div>
          <Card size="compact" tone="flat" className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setSheetOpen(true)}>
              Open BottomSheet
            </Button>
            <Button variant="secondary" onClick={() => setDialogOpen(true)}>
              Open Dialog
            </Button>
            <Button variant="secondary" onClick={() => setConfirmOpen(true)}>
              Open ConfirmDialog
            </Button>
            <Button variant="secondary" onClick={() => setChoiceOpen(true)}>
              Open ChoiceSheet
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                haptic("success");
                toast.success("Sample success toast");
              }}
            >
              Success toast
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                haptic("error");
                toast.error("Sample error toast");
              }}
            >
              Error toast
            </Button>
          </Card>
          <Card size="compact" tone="flat" className="space-y-2">
            <SectionLabel>Loading skeleton (soft opacity pulse)</SectionLabel>
            <div className="flex items-center gap-3">
              <Skeleton className="size-11 rounded-full shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          </Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card size="compact" tone="flat">
              <EmptyState
                compact
                drawIn={false}
                icon={Search}
                accent={THEME.lifting}
                headline="No matching lifts"
                sub="Try a broader term or add a custom exercise."
                action={{
                  label: "Clear filter",
                  onClick: () => haptic("light"),
                }}
              />
            </Card>
            <Card size="compact" tone="flat">
              <ErrorState
                title="Could not sync workout"
                description="Your logged sets are saved on this device."
                retry={{ label: "Try again", onClick: () => haptic("light") }}
              />
            </Card>
          </div>
        </section>

        {/* 7. Natural-colour food illustrations */}
        <section className="space-y-3" aria-labelledby="ds-food-art">
          <SectionHeading id="ds-food-art">
            Food art (natural-colour v2)
          </SectionHeading>
          <Card size="hero" tone="flat">
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {FOOD_KINDS.map((kind) => (
                <div
                  key={kind}
                  className="flex flex-col items-center gap-1 text-center"
                >
                  <img
                    src={foodArtUrl(kind)}
                    alt={kind}
                    className="size-14 object-contain"
                  />
                  <span className="text-micro text-muted-foreground capitalize">
                    {kind}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </section>

        {/* 8. The Pro offer's demo, with each tab bar it can draw: the
            web's, and the iPhone's (UIKit's, drawn), which a browser
            never shows on its own. */}
        <section className="space-y-3" aria-labelledby="ds-pro-demo">
          <SectionHeading id="ds-pro-demo">Pro offer demo</SectionHeading>
          <div className="grid gap-3 sm:grid-cols-2">
            <div data-pro-demo-look="web" className="space-y-2">
              <SectionLabel>Web tab bar</SectionLabel>
              <ScanDemo tabBar="web" />
            </div>
            <div data-pro-demo-look="iphone" className="space-y-2">
              <SectionLabel>iPhone tab bar</SectionLabel>
              <ScanDemo tabBar="iphone" />
            </div>
          </div>
        </section>

        {/* Secondary heading/label preview */}
        <section className="space-y-2" aria-labelledby="ds-meta">
          <SectionHeading size="compact" id="ds-meta">
            Compact heading (16 px)
          </SectionHeading>
          <div className="flex items-center gap-2 text-small text-muted-foreground">
            <Activity className="size-4 text-running" aria-hidden="true" />
            <span>Running coral</span>
            <StreakIcon className="ml-2 size-4 text-streak" />
            <span>Streak orange</span>
          </div>
        </section>
      </main>

      {/* Live interactive overlays */}
      <BottomSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Sample bottom sheet"
      >
        <div className="space-y-3 p-4">
          <p className="text-small text-muted-foreground">
            Sheets are the standard surface for editing values and picking
            options.
          </p>
          <Button
            variant="neutral"
            fullWidth
            onClick={() => setSheetOpen(false)}
          >
            Done
          </Button>
        </div>
      </BottomSheet>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Sample dialog"
        description="Portaled to document.body with focus trap and viewport scroll bounds."
      >
        <div className="mt-4 flex justify-end">
          <Button variant="neutral" onClick={() => setDialogOpen(false)}>
            Close
          </Button>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        title="Delete sample item?"
        description="This tests destructive confirmation styling and haptics."
        confirmLabel="Delete"
        destructive
        onConfirm={() => setConfirmOpen(false)}
        onCancel={() => setConfirmOpen(false)}
      />

      <ChoiceSheet
        open={choiceOpen}
        onClose={() => setChoiceOpen(false)}
        title="Pick a session action"
        choices={[
          {
            id: "primary",
            label: "Keep today's lift",
            sublabel: "Standard choice row",
            variant: "primary",
            onSelect: async () => {},
          },
          {
            id: "sport",
            label: "Switch to easy run",
            variant: "sport",
            onSelect: async () => {},
          },
          {
            id: "ghost",
            label: "Skip for today",
            variant: "ghost",
            onSelect: async () => {},
          },
        ]}
      />
    </div>
  );
}
