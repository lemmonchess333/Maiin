import {
  CarbsIcon,
  FatIcon,
  ProteinIcon,
  type TroposIcon,
} from "./TroposIcons";

export type MacroIconKey = "protein" | "carbs" | "fat";

/** Each macro's mark. Draw it `filled`: an outline crowds at 14 and 16 px. */
export const MACRO_ICON: Record<MacroIconKey, TroposIcon> = {
  protein: ProteinIcon,
  carbs: CarbsIcon,
  fat: FatIcon,
};
