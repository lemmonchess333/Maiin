import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { m } from "framer-motion";
import { Eye, EyeOff, ImagePlus, Share } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Button } from "@/components/ui/Button";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import { Collapse } from "@/components/ui/Collapse";
import { Toggle } from "@/components/ui/Toggle";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { track } from "@/lib/socialAnalytics";
import { generateShareImage, shareImageFile } from "@/lib/shareCardGenerator";
import {
  isInstagramShareAvailable,
  shareToInstagramStories,
} from "@/lib/shareCard/instagramShare";
import { buildRoutePath } from "@/lib/shareCard/polyline";
import {
  PRINT_MINUTES,
  TOGGLEABLE_STATS,
  toggleStat,
  visibleStatCount,
} from "@/lib/shareCard/statToggles";
import ShareCardRenderer, {
  type ShareTemplate,
  type ShareFormat,
  type ShareBackground,
  type ShareCardRenderData,
} from "@/components/share/ShareCardRenderer";
import { appInviteUrl } from "@/lib/publicLinks";
import type { SharedCardSources } from "@/lib/sharedCardShare";
import type { SheetCardLinks } from "@/lib/sharedCardCalls";
import type { GPSPoint } from "@/lib/gps";
import type { ShareCardLift } from "@/lib/shareCard/liftRows";
import type { PrintSession } from "@/lib/shareCard/weekPrint";
import type { FinishTone } from "@/lib/finishMoment";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";

/**
 * ShareCardSheet (SOCIAL S1, PR3) — the customization + export surface.
 *
 * Wraps ShareCardRenderer behind a bottom sheet: a scaled live preview, a
 * format toggle (Story / Square), a background picker (Dark / Colour /
 * Clear / Photo), per-stat eye toggles, and Export, which stays in view
 * under them. A second copy of the
 * renderer is mounted offscreen at full 1080-px size as the rasterisation
 * source; html-to-image captures THAT, not the scaled preview.
 *
 * Privacy default: the route polyline is end-clipped (the abstract line,
 * never a map) — buildRoutePath(clip: true). Photo mode + route-on-map
 * opt-in land in a follow-up; the abstract clipped line is the spec's
 * preferred default anyway.
 *
 * Funnel: `share_card_opened` on open, `share_card_exported`
 * (template/format/background/outcome) on export.
 *
 * The words end with a link (Soc17 call 1): a public post's own page, or
 * else the card's own unlisted page, whose copy is kept as Share is
 * tapped (`sharedCardShare.ts`). A card whose copy cannot be kept in time
 * ends with the sharer's invite link, or the front door without one, and
 * the share never waits longer than the tap allows.
 */

type StatLabels = Record<string, string>;

export interface ShareCardSheetData {
  template: ShareTemplate;
  handle: string;
  date: string;
  /** The feed post this card is of, when the session has one (App1 Q51).
   *  While the post is public, the card's words end with its own page
   *  (`publicPostShareLink`); otherwise with the card's (Soc17). */
  postId?: string;
  /** The saved session the card shows (Soc17 call 1): its page goes when
   *  the session is deleted. A run or lift card with no session and no
   *  post gets no page, and ends with the invite link. */
  workoutId?: string;
  runId?: string;
  // RUN
  points?: GPSPoint[];
  distanceKm?: number;
  durationSec?: number;
  /** Seconds per KILOMETRE — converted at render, in the sharer's unit. */
  paceSecPerKm?: number;
  elevationM?: number;
  /** `lap` is the ordinal; the pace is sec/km. */
  splits?: { lap: number; paceSecPerKm: number }[];
  // THE FINISH (DS4): the session done, the reward's sentence, its
  // colour and the session's drawing, as the finish screen draws them.
  headline?: string;
  line?: string;
  tone?: FinishTone;
  artSrc?: string;
  /** The drawing's exercise id (Soc17): a card's page draws the same
   *  released cut-out from the website, never `artSrc` itself. */
  artId?: string;
  // LIFT
  totalVolumeKg?: number;
  totalReps?: number;
  exerciseCount?: number;
  prCount?: number;
  prExercise?: string;
  /** The session's lifts, its bests first (`shareCardLifts`). */
  lifts?: ShareCardLift[];
  // NUTRITION
  calories?: number;
  calorieTarget?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  // RECAP (weekly summary — distanceKm/totalVolumeKg carry WEEK totals)
  sessionsCount?: number;
  streakDays?: number;
  /** The recap's heading on the card; "This week" when absent. */
  recapTitle?: string;
  /** The week's sessions: the recap is drawn as the weekly print (§14bf).
   *  Drawn on the phone; a card's page is never sent them. */
  week?: readonly PrintSession[];
}

const STAT_LABELS: StatLabels = {
  distance: "Distance",
  duration: "Time",
  pace: "Pace",
  splits: "Splits",
  elevation: "Elev",
  volume: "Volume",
  exercises: "Exercises",
  prs: "Bests",
  liftVolume: "Lift",
  runDistance: "Run",
  totalTime: "Time",
  calories: "Calories",
  macros: "Macros",
  sessions: "Sessions",
  streak: "Streak",
  [PRINT_MINUTES]: "Minutes",
};

/** Stats with no data for this run/session aren't offered as toggles. */
function statHasData(key: string, data: ShareCardSheetData): boolean {
  switch (key) {
    case "elevation":
      return data.elevationM != null;
    case "splits":
      return (data.splits?.length ?? 0) > 0;
    case "prs":
      return (data.prCount ?? 0) > 0;
    case "streak":
      return (data.streakDays ?? 0) > 0;
    // The print leaves out a sport the week had none of.
    case "runDistance":
      return !data.week || (data.distanceKm ?? 0) > 0;
    case "liftVolume":
      return !data.week || (data.totalVolumeKg ?? 0) > 0;
    default:
      return true;
  }
}

export function ShareCardSheet({
  open,
  onOpenChange,
  data,
  extras,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ShareCardSheetData;
  /** Other ways to share the same thing, under the card's own Share: a
   *  run's GPX file, say, or its Circle. */
  extras?: ReactNode;
}) {
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const reducedMotion = useReducedMotion();
  const [format, setFormat] = useState<ShareFormat>("story");
  const [background, setBackground] = useState<ShareBackground>("brand");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [photoPosition, setPhotoPosition] = useState<
    "top" | "center" | "bottom"
  >("center");
  const [includePublicLink, setIncludePublicLink] = useState(true);
  const [exporting, setExporting] = useState(false);
  const captureRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // A public post's card links to the post's own page (App1 Q51), read as
  // the sheet opens. Until it is known, or for any other card, the words
  // end with the front door.
  const [postLink, setPostLink] = useState<{
    postId: string;
    link: string | undefined;
  } | null>(null);
  useEffect(() => {
    const postId = data.postId;
    if (!open || !postId) return;
    let live = true;
    void import("@/lib/postShareLink")
      .then(({ publicPostShareLink }) => publicPostShareLink(postId))
      .then((link) => {
        if (live) setPostLink({ postId, link });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, data.postId]);
  const link =
    postLink && postLink.postId === data.postId ? postLink.link : undefined;

  // Any other card's page (Soc17 call 1): a token for each sheet, made as
  // it opens, and the sharer's invite code for the words when a card's
  // copy cannot be kept. Fetched as the sheet opens, so the sheet itself
  // carries none of it, and the first call starts the function the Share
  // tap will use. A tap before it has arrived shares the invite link.
  const cardLinks = useRef<SheetCardLinks | null>(null);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    let links: SheetCardLinks | null = null;
    void import("@/lib/sharedCardCalls")
      .then((calls) => {
        if (!live) return;
        links = calls.startCardLinks();
        cardLinks.current = links;
        return calls.prepareSharedCards().then((code) => {
          if (live && code) setInviteCode(code);
        });
      })
      .catch(() => {});
    return () => {
      live = false;
      links?.close();
      if (cardLinks.current === links) cardLinks.current = null;
    };
  }, [open]);

  // Photo background: read the picked image as a data URL. A same-origin
  // data: URI rasterises cleanly (no cross-origin canvas taint, unlike a
  // remote map tile), and a <input type=file accept=image/*> opens the
  // photo library in both the browser and the iOS WKWebView — no
  // Capacitor Camera plugin needed.
  const onPickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPhotoUrl(reader.result as string);
      setBackground("photo");
    };
    reader.readAsDataURL(file);
  };

  const onBackgroundChange = (bg: ShareBackground) => {
    // "Photo" opens the picker when no photo is loaded yet; once one is
    // loaded, switching back to Photo restores it immediately and tapping
    // Photo again (or "Change photo") picks a new one.
    if (bg === "photo" && !photoUrl) {
      fileInputRef.current?.click();
      return;
    }
    setBackground(bg);
  };

  // Top of the funnel — once per open.
  useEffect(() => {
    if (open) track("share_card_opened", { template: data.template });
  }, [open, data.template]);

  // Abstract route polyline (privacy-clipped) — RUN only, when GPS exists.
  const routePath = useMemo(() => {
    if (data.template !== "run" || !data.points || data.points.length < 2) {
      return undefined;
    }
    const { d } = buildRoutePath(data.points, { clip: true });
    return d || undefined;
  }, [data.template, data.points]);

  const renderData: ShareCardRenderData = {
    /* The SHARER's unit — the card is a fixed image, so it cannot depend
       on who opens it. */
    unit,
    liftUnit,
    template: data.template,
    format,
    background,
    handle: data.handle,
    date: data.date,
    hiddenStats: hidden,
    photoUrl,
    photoPosition,
    routePath,
    distanceKm: data.distanceKm,
    durationSec: data.durationSec,
    paceSecPerKm: data.paceSecPerKm,
    elevationM: data.elevationM,
    splits: data.splits,
    headline: data.headline,
    line: data.line,
    tone: data.tone,
    artSrc: data.artSrc,
    totalVolumeKg: data.totalVolumeKg,
    totalReps: data.totalReps,
    exerciseCount: data.exerciseCount,
    prCount: data.prCount,
    prExercise: data.prExercise,
    lifts: data.lifts,
    calories: data.calories,
    calorieTarget: data.calorieTarget,
    protein: data.protein,
    carbs: data.carbs,
    fat: data.fat,
    sessionsCount: data.sessionsCount,
    streakDays: data.streakDays,
    recapTitle: data.recapTitle,
    week: data.week,
  };

  const figureKeys = TOGGLEABLE_STATS[data.template].filter((k) =>
    statHasData(k, data)
  );
  const toggleKeys = data.week?.some((session) => session.minutes !== null)
    ? [PRINT_MINUTES, ...figureKeys]
    : figureKeys;

  const previewW = format === "story" ? 208 : 240;
  const cardW = 1080;
  const cardH = format === "story" ? 1920 : 1080;
  const scale = previewW / cardW;

  const handleToggle = (key: string) => {
    // Don't let the user hide the last visible stat (card would be empty).
    if (
      key !== PRINT_MINUTES &&
      !hidden.has(key) &&
      visibleStatCount(data.template, hidden, figureKeys) <= 1
    )
      return;
    haptic();
    setHidden((h) => toggleStat(h, key));
  };

  const handleExport = async () => {
    if (!captureRef.current || exporting) return;
    setExporting(true);
    haptic();
    // Kept from the tap, beside the drawing, so its wait is the drawing's.
    // Where an Instagram story can take the card, or the user turned off
    // public links, nothing is stored on the server.
    const tap = { art: data.artId, at: Date.now() };
    const sources: SharedCardSources = {};
    if (data.postId) sources.postId = data.postId;
    if (data.workoutId) sources.workoutId = data.workoutId;
    if (data.runId) sources.runId = data.runId;
    const begin = () =>
      link || !includePublicLink
        ? null
        : (cardLinks.current?.begin(renderData, sources, tap) ?? null);
    let card = isInstagramShareAvailable() ? null : begin();
    try {
      const file = await generateShareImage(captureRef.current, {
        format,
        background,
      });
      if (!file) {
        toast.error("Couldn’t create the share image. Try again.");
        track("share_card_exported", {
          template: data.template,
          format,
          background,
          outcome: "failed",
        });
        return;
      }
      // S2: try a direct Instagram-Stories handoff first (native only —
      // the seam returns false on web / before the plugin lands), then
      // fall back to the generic OS share sheet.
      const toIg = await shareToInstagramStories({
        file,
        asTransparentSticker: background === "transparent",
      });
      if (toIg) {
        track("share_card_exported", {
          template: data.template,
          format,
          background,
          destination: "instagram",
          outcome: "shared",
        });
        onOpenChange(false);
        return;
      }
      card ??= begin();
      const fallback = inviteCode ? appInviteUrl(inviteCode) : undefined;
      const words = !includePublicLink
        ? undefined
        : card
          ? await card.link(fallback)
          : (link ?? fallback);
      const outcome = await shareImageFile(
        file,
        `My ${data.template} on Tropos`,
        words
      );
      // Before the sheet closes, which takes back a copy no one was sent.
      const revoke = card?.finish(outcome) ?? null;
      track("share_card_exported", {
        template: data.template,
        format,
        background,
        destination: "sheet",
        outcome,
      });
      if (outcome === "shared" || outcome === "downloaded") {
        haptic("success");
        if (revoke) {
          toast.success("Shared with a public link", {
            duration: 6000,
            action: {
              label: "Remove link",
              onClick: () => {
                void revoke().then(() => {
                  toast.success("Public link removed");
                });
              },
            },
          });
        }
        onOpenChange(false);
      } else if (outcome === "failed") {
        haptic("error");
        toast.error("Couldn’t share. Try again.");
      }
    } finally {
      // No image, or the sheet refused: the copy waits for the next tap,
      // and goes if the sheet closes first. A share already finished
      // ignores this.
      card?.finish("failed");
      setExporting(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Share"
      overlayClassName="z-[60]"
      className="z-[70]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-[16px] pb-4 space-y-4">
        {/* Scaled live preview (the offscreen capture node is separate) */}
        <div className="flex justify-center">
          <m.div
            data-testid="share-preview-frame"
            data-transparent={background === "transparent" ? "true" : undefined}
            className="rounded-2xl overflow-hidden card-shadow dark:ring-1 dark:ring-white/12"
            animate={{ height: cardH * scale }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { duration: DURATION_BASE, ease: EASE_OUT }
            }
            style={{
              width: previewW,
              ...(background === "transparent"
                ? {
                    backgroundImage:
                      "repeating-conic-gradient(hsl(var(--muted-foreground) / 0.14) 0% 25%, hsl(var(--muted) / 0.6) 0% 50%)",
                    backgroundSize: "16px 16px",
                  }
                : {}),
            }}
          >
            <div
              style={{
                transform: `scale(${scale})`,
                transformOrigin: "top left",
                width: cardW,
                height: cardH,
              }}
            >
              <ShareCardRenderer data={renderData} offscreen={false} />
            </div>
          </m.div>
        </div>

        {/* Format */}
        <SegmentedControl
          ariaLabel="Share format"
          size="sm"
          value={format}
          onChange={(v) => setFormat(v as ShareFormat)}
          options={[
            { value: "story", label: "Story" },
            { value: "square", label: "Square" },
          ]}
        />

        {/* Background */}
        <SegmentedControl
          ariaLabel="Card background"
          size="sm"
          value={background}
          onChange={(v) => onBackgroundChange(v as ShareBackground)}
          onReselect={(v) => {
            if (v === "photo") fileInputRef.current?.click();
          }}
          options={[
            { value: "brand", label: "Dark" },
            { value: "colour", label: "Colour" },
            { value: "transparent", label: "Clear" },
            { value: "photo", label: "Photo" },
          ]}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-hidden="true"
          onChange={onPickPhoto}
        />

        {/* Photo framing & quick swap once a photo is active */}
        <Collapse open={background === "photo" && Boolean(photoUrl)}>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <SegmentedControl
              ariaLabel="Photo framing"
              size="sm"
              className="min-w-[180px] flex-1"
              value={photoPosition}
              onChange={(v) =>
                setPhotoPosition(v as "top" | "center" | "bottom")
              }
              options={[
                { value: "top", label: "Top" },
                { value: "center", label: "Centre" },
                { value: "bottom", label: "Bottom" },
              ]}
            />
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<ImagePlus className="size-4" aria-hidden="true" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Change photo
            </Button>
          </div>
        </Collapse>

        {/* Per-stat eye toggles */}
        {toggleKeys.length > 0 && (
          <div className="flex flex-wrap gap-[6px]">
            {toggleKeys.map((key) => {
              const visible = !hidden.has(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleToggle(key)}
                  aria-pressed={visible}
                  className={cn(
                    "flex items-center gap-1.5 min-h-[44px] px-[10px] rounded-xl text-sm font-medium chip-edge",
                    PRESS_BUTTON,
                    visible
                      ? "bg-segment-selected text-segment-selected-foreground"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {visible ? (
                    <Eye className="size-4" aria-hidden="true" />
                  ) : (
                    <EyeOff className="size-4" aria-hidden="true" />
                  )}
                  {STAT_LABELS[key] ?? key}
                </button>
              );
            })}
          </div>
        )}

        {/* Public link disclosure (Soc17): make explicit that sharing creates
            an unlisted web page anyone with the link can open, and allow
            image-only sharing without creating a link. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl bg-card p-3 surface-flat dark:bg-muted dark:chip-edge">
          <div className="min-w-[min(100%,10em)] flex-1">
            <p className="text-sm font-medium text-foreground">
              Include a public link
            </p>
            <p className="text-xs text-muted-foreground">
              {link
                ? "Links to your public post. Off shares the image only."
                : "Creates an unlisted page anyone with the link can open. Off shares the image only."}
            </p>
          </div>
          <Toggle
            checked={includePublicLink}
            label="Include a public link when sharing"
            onChange={() => {
              haptic("light");
              setIncludePublicLink((on) => !on);
            }}
          />
        </div>

        {extras && (
          <div className="space-y-2 border-t border-border/50 pt-4">
            {extras}
          </div>
        )}
      </div>

      {/* Under the choices and always in view: a card is good to send as it
          opens, and Share was a screen's scroll below it. */}
      <div className="shrink-0 px-[16px] pt-2 pb-4">
        <Button
          variant="primary"
          fullWidth
          loading={exporting}
          onClick={handleExport}
          leftIcon={<Share className="size-4" aria-hidden="true" />}
        >
          {exporting ? "Preparing…" : "Share"}
        </Button>
      </div>

      {/* Offscreen full-size rasterisation source */}
      <ShareCardRenderer data={renderData} ref={captureRef} offscreen />
    </BottomSheet>
  );
}

export default ShareCardSheet;
