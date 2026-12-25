import {
  Sparkles,
  Flame,
  Gem,
  Lock,
  Medal,
  Trophy,
  Sunrise,
  ClipboardCheck,
  Zap,
  Target,
  Map,
  Beef,
  Crown,
  Star,
  type LucideIcon,
} from "lucide-react";
import {
  BodyWeightIcon,
  FoodIcon,
  LiftIcon,
  RunIcon,
  WaterIcon,
  type TroposIcon,
} from "@/components/icons/TroposIcons";
import { THEME } from "@/lib/theme";
import type { LiftUnit } from "@/lib/liftLoad";

export type BadgeTier = "bronze" | "silver" | "gold" | "platinum";

export const TIER_COLORS: Record<BadgeTier, string> = THEME.tier;

/**
 * Map from BadgeDef.lucideIcon (PascalCase string) to the glyph drawn for
 * it: lucide's, or Tropos's own for a sport, food, water and body weight.
 * Centralised so BadgeGrid, BadgeEarnedModal, and any future
 * surface can render the icon by looking up this table instead of doing
 * `{badge.icon}` — which prints the kebab-case string literally ("footprints",
 * "sparkles", etc.). Fall callers back to Trophy if a definition references
 * an icon that isn't in the map.
 */
export const BADGE_ICONS: Record<string, LucideIcon | TroposIcon> = {
  Footprints: RunIcon,
  Sparkles,
  Flame,
  Gem,
  Lock,
  Medal,
  Trophy,
  Sunrise,
  Dumbbell: LiftIcon,
  ClipboardCheck,
  Zap,
  Target,
  Map,
  Beef,
  Droplets: WaterIcon,
  UtensilsCrossed: FoodIcon,
  Scale: BodyWeightIcon,
  Crown,
  Star,
};

/**
 * Bespoke artwork per badge id → a committed WebP under public/badges/
 * (AI-generated via the pipeline in docs/badges/ART_BRIEF.md). BadgeHex renders
 * the image when present and falls back to the lucide metallic hex when absent,
 * so the catalogue can be illustrated incrementally and still render cleanly.
 *
 * Paths are prefixed with `import.meta.env.BASE_URL` (NOT a hardcoded `/Maiin/`)
 * so they resolve on BOTH the web build (`/Maiin/`) and the native Capacitor
 * shell (`/`) — a hardcoded base would 404 the art on iOS.
 *
 * To add/remove a badge's art: drop its `<id>.webp` in public/badges/ and add
 * its id to BADGE_ART_IDS below.
 */
const BADGE_ART_IDS = [
  "first_step",
  "three_day",
  "week_warrior",
  "two_week",
  "month_master",
  "two_month",
  "century_club",
  "year_long",
  "early_bird",
  "first_pr",
  "plate_club",
  "two_plate",
  "three_plate",
  "programme_complete",
  "tonnage_100",
  "first_5k",
  "10k_club",
  "half_marathon",
  "marathon",
  "speed_demon",
  "century_km",
  "macro_master",
  "protein_pro",
  "hydration_hero",
  "meal_prep_master",
  "hybrid_athlete",
  "iron_runner",
  "balanced",
  "triple_threat",
  "ultimate_athlete",
] as const;

export const BADGE_ART: Record<string, string> = Object.fromEntries(
  BADGE_ART_IDS.map((id) => [
    id,
    `${import.meta.env.BASE_URL}badges/${id}.webp`,
  ])
);

/** The sealed capsule a new badge arrives inside (BadgeEarnedModal), one
 *  per tier. Generated from one master and image-edited into the other
 *  three metals so the four are the same object — docs/badges/ART_BRIEF.md
 *  carries the prompts and the keying script. */
export const SEAL_ART: Record<BadgeTier, string> = {
  bronze: `${import.meta.env.BASE_URL}badges/seal_bronze.webp`,
  silver: `${import.meta.env.BASE_URL}badges/seal_silver.webp`,
  gold: `${import.meta.env.BASE_URL}badges/seal_gold.webp`,
  platinum: `${import.meta.env.BASE_URL}badges/seal_platinum.webp`,
};

export interface BadgeDef {
  id: string;
  name: string;
  description: string;
  icon: string;
  lucideIcon: string;
  tier: BadgeTier;
  category: "consistency" | "lifting" | "running" | "nutrition" | "hybrid";
  /** Streak threshold (days). When set, the server awards this badge once
   *  the streak reaches it (functions/lib/badgeRules.js STREAK_BADGES). */
  threshold?: number;
}

export interface EarnedBadge extends BadgeDef {
  earnedAt: string | null;
}

export const BADGE_DEFINITIONS: BadgeDef[] = [
  // Consistency
  {
    id: "first_step",
    name: "First log",
    description: "Log your first meal or workout",
    icon: "footprints",
    lucideIcon: "Footprints",
    tier: "bronze",
    category: "consistency",
    threshold: 1,
  },
  {
    id: "three_day",
    name: "3 days in a row",
    description: "3-day streak",
    icon: "sparkles",
    lucideIcon: "Sparkles",
    tier: "bronze",
    category: "consistency",
    threshold: 3,
  },
  {
    id: "week_warrior",
    name: "7 days in a row",
    description: "7-day streak",
    icon: "flame",
    lucideIcon: "Flame",
    tier: "silver",
    category: "consistency",
    threshold: 7,
  },
  {
    id: "two_week",
    name: "14 days in a row",
    description: "14-day streak",
    icon: "flame",
    lucideIcon: "Flame",
    tier: "silver",
    category: "consistency",
    threshold: 14,
  },
  {
    id: "month_master",
    name: "30 days in a row",
    description: "30-day streak",
    icon: "gem",
    lucideIcon: "Gem",
    tier: "gold",
    category: "consistency",
    threshold: 30,
  },
  {
    id: "two_month",
    name: "60 days in a row",
    description: "60-day streak",
    icon: "lock",
    lucideIcon: "Lock",
    tier: "gold",
    category: "consistency",
    threshold: 60,
  },
  {
    id: "century_club",
    name: "100 days in a row",
    description: "100-day streak",
    icon: "medal",
    lucideIcon: "Medal",
    tier: "platinum",
    category: "consistency",
    threshold: 100,
  },
  {
    id: "year_long",
    name: "Year of Tropos",
    description: "365-day streak",
    icon: "trophy",
    lucideIcon: "Trophy",
    tier: "platinum",
    category: "consistency",
    threshold: 365,
  },
  {
    id: "early_bird",
    name: "Early bird",
    description: "Log before 07:00 for 5 days",
    icon: "sunrise",
    lucideIcon: "Sunrise",
    tier: "bronze",
    category: "consistency",
  },

  // Lifting
  {
    id: "first_pr",
    name: "First PR",
    description: "Set a personal record",
    icon: "trophy",
    lucideIcon: "Trophy",
    tier: "bronze",
    category: "lifting",
  },
  {
    id: "plate_club",
    name: "One plate",
    description: "Lift 60 kg on any compound",
    icon: "dumbbell",
    lucideIcon: "Dumbbell",
    tier: "silver",
    category: "lifting",
  },
  {
    id: "two_plate",
    name: "Two plates",
    description: "Lift 100 kg on any compound",
    icon: "dumbbell",
    lucideIcon: "Dumbbell",
    tier: "gold",
    category: "lifting",
  },
  {
    id: "three_plate",
    name: "Three plates",
    description: "Lift 140 kg on any compound",
    icon: "dumbbell",
    lucideIcon: "Dumbbell",
    tier: "platinum",
    category: "lifting",
  },
  {
    id: "programme_complete",
    name: "Programme complete",
    description: "Finish a full programme",
    icon: "clipboard-check",
    lucideIcon: "ClipboardCheck",
    tier: "silver",
    category: "lifting",
  },
  {
    id: "tonnage_100",
    name: "100 tonnes lifted",
    description: "Lift 100 tonnes total",
    icon: "zap",
    lucideIcon: "Zap",
    tier: "gold",
    category: "lifting",
  },

  // Running
  {
    id: "first_5k",
    name: "First 5K",
    description: "Complete a 5K run",
    icon: "footprints",
    lucideIcon: "Footprints",
    tier: "bronze",
    category: "running",
  },
  {
    id: "10k_club",
    name: "First 10K",
    description: "Complete a 10K run",
    icon: "target",
    lucideIcon: "Target",
    tier: "silver",
    category: "running",
  },
  {
    id: "half_marathon",
    name: "First half marathon",
    description: "Complete 21.1 km",
    icon: "medal",
    lucideIcon: "Medal",
    tier: "gold",
    category: "running",
  },
  {
    id: "marathon",
    name: "First marathon",
    description: "Complete 42.2 km",
    icon: "medal",
    lucideIcon: "Medal",
    tier: "platinum",
    category: "running",
  },
  {
    id: "speed_demon",
    name: "Under 5:00 /km",
    description: "Run a sub-5:00 /km pace",
    icon: "zap",
    lucideIcon: "Zap",
    tier: "silver",
    category: "running",
  },
  {
    id: "century_km",
    name: "100 km run",
    description: "Run 100 km lifetime",
    icon: "map",
    lucideIcon: "Map",
    tier: "gold",
    category: "running",
  },

  // Nutrition
  {
    id: "macro_master",
    name: "All macros on target",
    description: "All macros within 5% in a day",
    icon: "target",
    lucideIcon: "Target",
    tier: "silver",
    category: "nutrition",
  },
  {
    id: "protein_pro",
    name: "7-day protein streak",
    description: "Hit protein 7 days in a row",
    icon: "beef",
    lucideIcon: "Beef",
    tier: "gold",
    category: "nutrition",
  },
  {
    id: "hydration_hero",
    name: "7-day water streak",
    description: "Hit water 7 days in a row",
    icon: "droplets",
    lucideIcon: "Droplets",
    tier: "silver",
    category: "nutrition",
  },
  {
    id: "meal_prep_master",
    name: "14-day logging streak",
    description: "Log meals 14 days straight",
    icon: "utensils-crossed",
    lucideIcon: "UtensilsCrossed",
    tier: "gold",
    category: "nutrition",
  },

  // Hybrid
  {
    id: "hybrid_athlete",
    name: "Hybrid athlete",
    description: "Lift and run in one week",
    icon: "sparkles",
    lucideIcon: "Sparkles",
    tier: "bronze",
    category: "hybrid",
  },
  {
    id: "iron_runner",
    name: "3 lifts and 3 runs",
    description: "3 lifts and 3 runs in one week",
    icon: "crown",
    lucideIcon: "Crown",
    tier: "silver",
    category: "hybrid",
  },
  {
    id: "balanced",
    name: "5 lifts and 5 runs",
    description: "5 lifts and 5 runs in 14 days",
    icon: "scale",
    lucideIcon: "Scale",
    tier: "silver",
    category: "hybrid",
  },
  {
    id: "triple_threat",
    name: "Every target in one day",
    description: "Food, lift and run in one day",
    icon: "star",
    lucideIcon: "Star",
    tier: "gold",
    category: "hybrid",
  },
  {
    id: "ultimate_athlete",
    name: "Ultimate athlete",
    description: "Earn 15 badges",
    icon: "trophy",
    lucideIcon: "Trophy",
    tier: "platinum",
    category: "hybrid",
  },
];

export const CATEGORY_LABELS: Record<BadgeDef["category"], string> = {
  consistency: "Consistency",
  lifting: "Lifting",
  running: "Running",
  nutrition: "Nutrition",
  hybrid: "Hybrid",
};

/** The plate clubs in an lb lifter's plates (Lift18). They are earned at
 *  60, 100 and 140 kg (the server's LIFT_WEIGHT_MILESTONES,
 *  functions/lib/badgeRules.js), and 135, 225 and 315 lb are each at or
 *  above those, so the lb copy never asks for less than the badge does. */
const LB_DESCRIPTIONS: Readonly<Record<string, string>> = {
  plate_club: "Lift 135 lb on any compound",
  two_plate: "Lift 225 lb on any compound",
  three_plate: "Lift 315 lb on any compound",
};

/** Distance and pace badges for mile runners. Thresholds match or slightly
 *  clear the server's metric cutoffs (21097 m, 42195 m, <300 s/km = 8:03/mi,
 *  100000 m = 62.14 mi) so the mile copy never asks for less than the badge. */
const MI_DESCRIPTIONS: Readonly<Record<string, string>> = {
  half_marathon: "Complete 13.1 mi",
  marathon: "Complete 26.2 mi",
  speed_demon: "Run a sub-8:00 /mi pace",
  century_km: "Run 62.2 mi lifetime",
};

const MI_NAMES: Readonly<Record<string, string>> = {
  speed_demon: "Under 8:00 /mi",
  century_km: "62.2 mi run",
};

/** What a badge is called, in the reader's distance unit. */
export function badgeName(
  badge: { id: string; name: string },
  distanceUnit: "km" | "mi" = "km"
): string {
  return (distanceUnit === "mi" && MI_NAMES[badge.id]) || badge.name;
}

/** What a badge asks for, in the reader's lifting and distance units. */
export function badgeDescription(
  badge: { id: string; description: string },
  unit: LiftUnit,
  distanceUnit: "km" | "mi" = "km"
): string {
  return (
    (unit === "lbs" && LB_DESCRIPTIONS[badge.id]) ||
    (distanceUnit === "mi" && MI_DESCRIPTIONS[badge.id]) ||
    badge.description
  );
}

export function initBadges(): EarnedBadge[] {
  return BADGE_DEFINITIONS.map((b) => ({ ...b, earnedAt: null }));
}
