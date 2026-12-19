import {
  FoodTabIcon,
  HomeTabIcon,
  ProgressTabIcon,
  SocialTabIcon,
  TrainTabIcon,
  type TabIcon,
} from "./TabIcons";

/**
 * The iPhone tab bar's picture of each tab icon. The app's asset catalog
 * holds two images for each name, `TabHome` for the outline and
 * `TabHomeFilled` for the open tab, drawn from the icons here by
 * `scripts/ios/tab-icons.ts`, so the native bar and the web bar draw the
 * same five icons (DS3).
 */
export const TAB_ICON_IMAGES: ReadonlyArray<readonly [TabIcon, string]> = [
  [HomeTabIcon, "TabHome"],
  [TrainTabIcon, "TabTrain"],
  [FoodTabIcon, "TabFood"],
  [SocialTabIcon, "TabSocial"],
  [ProgressTabIcon, "TabProgress"],
];

/** The asset name for a tab's icon, or undefined for an icon the iPhone
 *  bar has no picture of. */
export function tabIconImage(icon: TabIcon): string | undefined {
  return TAB_ICON_IMAGES.find(([candidate]) => candidate === icon)?.[1];
}
