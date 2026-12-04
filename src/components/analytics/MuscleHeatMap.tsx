import { useMemo } from "react";
import Model, { type IExerciseData } from "react-body-highlighter";
import { THEME } from "@/lib/theme";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import BodyMapGlow from "@/components/BodyMapGlow";
import { getShareTier, getFrequencyForShare } from "./muscleShare";
import { CATEGORY_DISPLAY, MUSCLE_MAP } from "./muscleGroupTaxonomy";
import type { GroupRecovery } from "@/lib/muscleRecovery";
import { muscleShareReading } from "@/lib/historyReadings";
import ChartReading from "./ChartReading";

interface MuscleData {
  [group: string]: number;
}

interface MuscleHeatMapProps {
  data: MuscleData;
  accentColor?: string;
  /**
   * Per-group recovery state (Tier-2 #6 second half) — chips on the legend
   * rows. NOW-state, deliberately independent of the page's TimeRange
   * (labelled "as of today" below the legend — the Hist5c strict-range rule
   * allows explicitly-labelled carve-outs). Omitted → card renders exactly
   * as before.
   */
  recovery?: Record<string, GroupRecovery>;
  /**
   * `compact` is the Analytics overview's Muscles card (DS3): the two
   * figures small beside the four most-trained groups, with no card of
   * its own, since the caller's card is the thing you tap. `full` is the
   * Lifting page's card.
   */
  variant?: "full" | "compact";
}

const LOW_COLOR = THEME.liftingLight;
const MID_COLOR = THEME.lifting;
const HIGH_COLOR = THEME.brandStrong; // #6560C8 — darker lifting shade

/* The map's three shares of the range's sets, least to most, in the
   lifting purples. The more sets, the further the muscle stands from
   the body: darker on light's pale figure, lighter on dark's grey one.
   On dark the old order put the most-trained muscles in the darkest
   purple, 1.6:1 against the brightened body (owner, 28 November 2026). */
const TIERS_LIGHT = [LOW_COLOR, MID_COLOR, HIGH_COLOR] as const;
const TIERS_DARK = [HIGH_COLOR, MID_COLOR, LOW_COLOR] as const;

/* The untrained body. Light: a near-white figure (#e8e8f0), the calm iOS
   grouped-background grey. Dark: #4E4E57, 2.2:1 on the card, where
   #2A2A30 was 1.25:1 and the figure's head, arms and untrained muscles
   were dark on dark (owner, 28 November 2026). Each purple keeps 23 or
   more (CIEDE2000) from it in normal vision and at deutan and protan
   100, and the most-trained, now the lightest, is 2.9:1 against it. */
const BODY_LIGHT = "#e8e8f0";
const BODY_DARK = "#4E4E57";

/* Hist5c pin 8 — relative-volume share thresholds in ./muscleShare.
   Replaces the previous absolute set-count buckets which saturated
   the body diagram uniformly purple at long windows. */

function getLegendDotColor(
  sets: number,
  totalSets: number,
  tiers: readonly [string, string, string]
): string {
  const tier = getShareTier(sets, totalSets);
  if (tier === "low") return tiers[0];
  if (tier === "mid") return tiers[1];
  return tiers[2];
}

/** Legend recovery chip colours: still-loaded muscles stay in the lifting
 *  register (the map's own palette); READY gets the success token. */
function recoveryDotColor(status: GroupRecovery["status"]): string {
  if (status === "ready") return THEME.success;
  if (status === "nearly") return LOW_COLOR;
  return MID_COLOR;
}

export default function MuscleHeatMap({
  data,
  recovery,
  variant = "full",
}: MuscleHeatMapProps) {
  // Recolours when the theme flips at runtime (Settings writes .dark on
  // the root element).
  const isDark = useIsDarkTheme();
  const bodyColor = isDark ? BODY_DARK : BODY_LIGHT;
  const tiers = isDark ? TIERS_DARK : TIERS_LIGHT;
  // Normalize technical keys → friendly names and merge counts
  const normalizedData = useMemo(() => {
    const result: Record<string, number> = {};
    for (const [key, val] of Object.entries(data)) {
      // Title-case the fallthrough: a key outside the display map used
      // to render verbatim — a legend chip reading lowercase "legs"
      // beside Title-Case peers (any legacy/custom category hits this).
      const friendly =
        CATEGORY_DISPLAY[key] ||
        (key ? key.charAt(0).toUpperCase() + key.slice(1) : key);
      result[friendly] = (result[friendly] || 0) + val;
    }
    return result;
  }, [data]);

  /* Hist5c pin 8 — compute total sets ACROSS muscle groups so the
     frequency tier is a relative share of THIS window's training.
     A chest at 22% of total volume reads "high" whether the window
     is 1W with 50 total sets or 1Y with 2,500 total sets. */
  const totalSets = useMemo(
    () => Object.values(normalizedData).reduce((sum, n) => sum + n, 0),
    [normalizedData]
  );

  // Build exercise data for react-body-highlighter
  const exerciseData: IExerciseData[] = useMemo(() => {
    return Object.entries(normalizedData)
      .filter(([, sets]) => sets > 0)
      .map(([group, sets]) => ({
        name: group,
        muscles: MUSCLE_MAP[group] ?? [],
        frequency: getFrequencyForShare(sets, totalSets),
      }));
  }, [normalizedData, totalSets]);

  // Only show trained muscle groups, sorted descending
  const trainedGroups = useMemo(() => {
    return Object.entries(normalizedData)
      .filter(([, sets]) => sets > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [normalizedData]);

  /* Where the range's sets went, as a share of all of them, in the
     legend's own group names: "Most sets went to legs: 64 of 180." */
  const shareText = muscleShareReading(normalizedData);
  const reading = shareText ? { text: shareText, waiting: false } : null;

  /* Phase-2 glow (visual audit W1/W2): the flat tier fills read static —
     especially on OLED dark where they sit dead on the card. Volume becomes
     light: high-share muscles emit a brighter halo that settles first,
     mid-share a fainter one moments later (intensity stagger), and the
     single most-trained group carries one slow ambient pulse. Implemented
     as blurred overlay Models behind the base diagram (see BodyMapGlow) —
     static filter, animated opacity only. */
  const glowHigh = useMemo(
    () => exerciseData.filter((e) => e.frequency === 3),
    [exerciseData]
  );
  const glowMid = useMemo(
    () => exerciseData.filter((e) => e.frequency === 2),
    [exerciseData]
  );
  const topGroup = trainedGroups[0]?.[0];
  const glowTop = useMemo(
    () => exerciseData.filter((e) => e.name === topGroup),
    [exerciseData, topGroup]
  );

  const renderView = (type: "anterior" | "posterior", width = 140) => (
    <div className="relative">
      <BodyMapGlow
        data={glowHigh}
        type={type}
        color={MID_COLOR}
        opacity={0.55}
        delay={0.1}
        width={width}
      />
      <BodyMapGlow
        data={glowMid}
        type={type}
        color={LOW_COLOR}
        opacity={0.28}
        delay={0.4}
        width={width}
      />
      <BodyMapGlow
        data={glowTop}
        type={type}
        color={THEME.liftingLight}
        opacity={0.45}
        pulse
        width={width}
      />
      <Model
        data={exerciseData}
        style={{ width }}
        highlightedColors={[...tiers]}
        bodyColor={bodyColor}
        type={type}
      />
    </div>
  );

  if (variant === "compact") {
    return (
      /* The figures are a fixed 124px; the list beside them keeps at
         least 9em and moves under them when it cannot, rather than
         cutting "Chest" to "C" at large text. */
      <div className="space-y-3">
        <ChartReading line={reading} />
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex shrink-0 gap-1">
            {renderView("anterior", 60)}
            {renderView("posterior", 60)}
          </div>
          <ul className="min-w-[min(100%,9em)] flex-1 space-y-2">
            {trainedGroups.slice(0, 4).map(([group, sets]) => (
              <li
                key={group}
                className="flex items-baseline justify-between gap-2 text-sm"
              >
                <span className="truncate text-foreground">{group}</span>
                {/* One element, for the reason the legend below gives. */}
                <span className="shrink-0 text-muted-foreground">
                  <span className="font-mono tabular-nums">{sets}</span>{" "}
                  {sets === 1 ? "set" : "sets"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 rounded-2xl bg-card surface-flat">
      <div className="mb-3">
        <h3 className="text-base font-bold text-foreground">
          Muscle groups trained
        </h3>
        <ChartReading line={reading} className="mt-1" />
      </div>
      <div className="flex flex-col items-center">
        <div
          style={{
            display: "flex",
            gap: 8,
            justifyContent: "center",
            padding: "16px 0",
          }}
        >
          {renderView("anterior")}
          {renderView("posterior")}
        </div>

        {/* Legend: only trained groups, sorted by sets descending. When the
            recovery prop is present each row gains a readiness chip — a
            NOW-state annotation (see the footnote), not range data. */}
        {trainedGroups.length > 0 && (
          <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1.5">
            {trainedGroups.map(([group, sets]) => {
              const rec = recovery?.[group];
              return (
                <div key={group} className="flex items-center gap-1.5">
                  <div
                    className="size-2 rounded-full"
                    style={{
                      background: getLegendDotColor(sets, totalSets, tiers),
                    }}
                  />
                  <span className="text-xs text-muted-foreground font-medium">
                    {group}
                  </span>
                  {/* Two fixes on one line. The count is a NOUN phrase,
                      so a group trained once read "1 sets" — reachable
                      by anyone who does a single set of an accessory.
                      And the numeral face was painting the word as well
                      as the figure; `font-mono` / `tabular-nums` are
                      scoped to numerals, which is why the unit words in
                      the period summary do not carry them either.

                      One element, not two, for the reason the recovery
                      chip below records: the row is a `gap-1.5` flex, so
                      a bare word beside the figure becomes its own flex
                      item and the space between them doubles. */}
                  <span className="text-xs text-muted-foreground">
                    <span className="font-mono tabular-nums">{sets}</span>{" "}
                    {sets === 1 ? "set" : "sets"}
                  </span>
                  {rec &&
                    (() => {
                      const sentence =
                        rec.status === "ready"
                          ? `${group} is recovered`
                          : `${group} ready in ~${rec.readyInDays}d`;
                      return (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-muted/60 text-xs font-semibold text-muted-foreground"
                          title={sentence}
                          /* `title` is a hover affordance and this is a
                             phone surface, so the sentence would reach
                             nobody without this. Without it a reader is
                             announced "tilde one d". */
                          aria-label={sentence}
                        >
                          <span
                            className="size-1.5 rounded-full"
                            style={{ background: recoveryDotColor(rec.status) }}
                            aria-hidden
                          />
                          {rec.status === "ready" ? (
                            "ready"
                          ) : (
                            /* ONE element, not three. `gap-1` spaces every
                               flex child, and a bare `~` and `d` either
                               side of the number are two anonymous flex
                               items of their own — so the chip rendered
                               "~ 1 d", with the tilde detached from the
                               figure it qualifies. */
                            <span className="font-mono tabular-nums">
                              ~{rec.readyInDays}d
                            </span>
                          )}
                        </span>
                      );
                    })()}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
