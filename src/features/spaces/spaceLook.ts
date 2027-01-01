/** How a Space looks where it has no photo: its icon, and its colour as the
 *  theme has it. */
import {
  Heart,
  Medal,
  Mountain,
  Plane,
  Sprout,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  LiftIcon,
  RaceIcon,
  RunIcon,
  type TroposIcon,
} from "@/components/icons/TroposIcons";
import { dataColour } from "@/lib/theme";
import type { SpaceDef } from "./spaceDefs";

export const SPACE_ICONS: Record<string, LucideIcon | TroposIcon> = {
  sprout: Sprout,
  zap: Zap,
  heart: Heart,
  footprints: RunIcon,
  mountain: Mountain,
  dumbbell: LiftIcon,
  medal: Medal,
  plane: Plane,
  flag: RaceIcon,
};

const ACCENT = {
  running: "running",
  lifting: "lifting",
  brand: "lifting",
} as const satisfies Record<SpaceDef["accent"], string>;

export const spaceColour = (def: SpaceDef, alpha?: number) =>
  dataColour(ACCENT[def.accent], alpha);
