import type { ComponentType, SVGProps } from "react";
import { Activity } from "lucide-react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { dataColour, THEME } from "@/lib/theme";

/**
 * Which sport a challenge belongs to, read from its metric, and the colour
 * that follows from it. A challenge card wears its sport: coral for a
 * running challenge, purple for a lifting one, and the brand purple for a
 * mixed or time challenge, which counts either sport. That colour is the
 * hero band, the sport tag and the progress bar's fill.
 *
 * Join is not in the sport's colour. The Together page has one filled
 * button, and a list of challenges each with a coloured Join read as many
 * competing calls; the tag on the card says which sport it is instead.
 *
 * The tier metals (bronze, silver, gold) are never the fill. A bronze bar
 * beside purple and coral read as the food orange, and silver and gold
 * all but vanish on a light card. The metal belongs to the tier's marker
 * and badge, as a ring, the way the leaderboard rings its ranks.
 */
export type ChallengeSport = "running" | "lifting" | "mixed";

/** Every metric the challenges use, placed. `challengeSport.test.tsx`
 *  checks the server's challenge definitions against it. */
export const METRIC_SPORT: Readonly<Record<string, ChallengeSport>> = {
  total_km: "running",
  fastest_effort: "running",
  total_volume: "lifting",
  workout_count: "lifting",
  hybrid_score: "mixed",
  active_days: "mixed",
  training_minutes: "mixed",
};

/** The challenge's sport. A metric this table does not know counts as
 *  mixed, so a new one draws in the brand purple until it is placed. */
export function challengeSport(metric: string): ChallengeSport {
  return Object.hasOwn(METRIC_SPORT, metric) ? METRIC_SPORT[metric] : "mixed";
}

/** The sport's colour as a hex, for what is drawn the same in both
 *  themes: a medal's ribbon and the reveal it lands in. Lifting and the
 *  brand are one purple. */
export const SPORT_ACCENT: Readonly<Record<ChallengeSport, string>> = {
  running: THEME.running,
  lifting: THEME.lifting,
  mixed: THEME.brand,
};

/** The sport's colour on the page and its 12% tint, each as the theme on
 *  screen has it, where a class cannot say it. */
export const SPORT_INK: Readonly<
  Record<ChallengeSport, { solid: string; tint: string }>
> = {
  running: { solid: dataColour("running"), tint: dataColour("running", 0.12) },
  lifting: { solid: dataColour("lifting"), tint: dataColour("lifting", 0.12) },
  mixed: { solid: dataColour("lifting"), tint: dataColour("lifting", 0.12) },
};

/** The progress bar's fill, as a token class. Each clears 3:1 against the
 *  bar's `bg-muted` track in both themes (`tokenContrast.test.ts`). */
export const SPORT_BAR_FILL: Readonly<Record<ChallengeSport, string>> = {
  running: "bg-running",
  lifting: "bg-lifting",
  mixed: "bg-primary",
};

/** The small tag a challenge card wears to say its sport: a word and an
 *  icon, on a 10% tint of the sport's colour with its AA text step. */
export const SPORT_TAG: Readonly<
  Record<
    ChallengeSport,
    {
      label: string;
      Icon: ComponentType<SVGProps<SVGSVGElement>>;
      tint: string;
    }
  >
> = {
  running: {
    label: "Running",
    Icon: RunIcon,
    tint: "bg-running/10 text-running-strong",
  },
  lifting: {
    label: "Lifting",
    Icon: LiftIcon,
    tint: "bg-lifting/10 text-lifting-strong",
  },
  mixed: {
    label: "Run or lift",
    Icon: Activity,
    tint: "bg-primary/10 text-primary-strong",
  },
};
