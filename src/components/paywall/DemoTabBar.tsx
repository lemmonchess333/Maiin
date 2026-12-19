import { cn } from "@/lib/utils";
import {
  FoodTabIcon,
  HomeTabIcon,
  ProgressTabIcon,
  SocialTabIcon,
  TrainTabIcon,
} from "@/components/icons/TabIcons";
import type { TabBarLook } from "@/hooks/useNativeTabBar";

const TABS = [
  { label: "Home", Icon: HomeTabIcon },
  { label: "Train", Icon: TrainTabIcon },
  { label: "Food", Icon: FoodTabIcon },
  { label: "Social", Icon: SocialTabIcon },
  { label: "Progress", Icon: ProgressTabIcon },
] as const;

export type DemoTab = (typeof TABS)[number]["label"];

/**
 * The tab bar in a drawing of the app, at the phone's own size (390 by
 * 844), drawn as the person's app draws it.
 *
 * On the web it is `BottomNavigation`'s floating pill. On the iPhone it
 * is UIKit's bar (`ios/App/App/TroposTabBarPlugin.swift`), measured from
 * a 3x screenshot of build 35 (19 December 2026): a glass capsule 62 pt
 * tall, 21 pt in from each side and 20 pt above the foot of the screen;
 * five tabs 66 pt apart; the open tab in a 74 by 56 capsule of light;
 * every label and icon in the label colour, the open one's icon filled;
 * labels at 10 pt medium, drawn at the type scale's step for words (12 px),
 * as the web bar's are. The capsule's shadow is the nav token's, as the
 * web's floating bar's is, with a hairline ring for its edge.
 */
export default function DemoTabBar({
  look,
  active,
}: {
  look: TabBarLook;
  active: DemoTab;
}) {
  if (look === "iphone") {
    return (
      <div
        data-tab-bar-look="iphone"
        className="absolute inset-x-[21px] bottom-[20px] flex h-[62px] items-stretch rounded-full bg-white/80 px-2 shadow-[var(--ds-shadow-nav)] ring-1 ring-inset ring-black/[0.08] backdrop-blur-xl dark:bg-white/[0.06] dark:ring-white/[0.14]"
      >
        {TABS.map(({ label, Icon }) => {
          const open = label === active;
          return (
            <span
              key={label}
              className="relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-foreground"
            >
              {open && (
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 top-1/2 h-14 w-[74px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/[0.06] dark:bg-white/[0.14]"
                />
              )}
              <Icon active={open} className="relative size-7" />
              <span className="relative text-micro font-medium leading-3">
                {label}
              </span>
            </span>
          );
        })}
      </div>
    );
  }
  return (
    <div data-tab-bar-look="web" className="absolute inset-x-3 bottom-[34px]">
      <div
        className="flex items-stretch rounded-full border border-border/60 dark:border-0 p-1 card-shadow"
        style={{ background: "var(--surface-solid)" }}
      >
        {TABS.map(({ label, Icon }) => {
          const open = label === active;
          return (
            <span
              key={label}
              className={cn(
                "relative flex min-h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full py-1.5 text-xs font-medium",
                open
                  ? "bottom-nav-pill bottom-nav-link--active"
                  : "text-foreground"
              )}
            >
              <Icon active={open} className="size-6" />
              {label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
