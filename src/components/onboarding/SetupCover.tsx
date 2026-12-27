import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import type { CoverPhoto } from "@/lib/planPhotos";
import type {
  OnboardingDraft,
  OnboardingActivity,
} from "@/lib/onboardingDraft";
import lift from "@/assets/home/home-legs-front-squat.webp";
import liftDay from "@/assets/welcome/welcome-4-pull-up.webp";
import row from "@/assets/home/home-pull-dumbbell-row.webp";
import rowDay from "@/assets/home/daylight/pull-dumbbell-row.webp";
import run from "@/assets/home/home-run-intervals.webp";
import runDay from "@/assets/welcome/welcome-5-underpass.webp";
import easy from "@/assets/home/daylight/run-city-night.webp";
import push from "@/assets/home/daylight/push-dumbbell-press.webp";
import { getFormArtCutout, formArtCutoutUrl } from "@/lib/formArtCutouts";

type Props = {
  cover: CoverPhoto;
  activity: OnboardingActivity;
  equipment: OnboardingDraft["equipment"];
  race: boolean;
};

/** The planned week and its account screen share the same photograph.
 * A particular race keeps its actual destination in both themes. */
export default function SetupCover({
  cover,
  activity,
  equipment,
  race,
}: Props) {
  const dark = useIsDarkTheme();
  const pair = !race && activity === "both";
  const simpleKit = equipment === "minimal" || equipment === "home_gym";
  const noKit = equipment === "no_equipment" && getFormArtCutout("push-ups");
  const lifting = noKit
    ? formArtCutoutUrl(noKit)
    : simpleKit
      ? dark
        ? row
        : rowDay
      : pair
        ? dark
          ? lift
          : liftDay
        : dark
          ? cover.src
          : push;
  const running = pair ? (dark ? run : runDay) : dark ? cover.src : easy;
  const sources = race
    ? [cover.src]
    : pair
      ? [lifting, running]
      : [activity === "running" ? running : lifting];
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 -z-10 flex overflow-hidden"
    >
      {sources.map((src, i) => (
        <img
          key={src}
          src={src}
          alt=""
          decoding="async"
          draggable={false}
          className={
            i === 0 && noKit && !race && activity !== "running"
              ? "min-w-0 flex-1 object-contain px-2"
              : "min-w-0 flex-1 object-cover"
          }
          style={{
            objectPosition:
              src === cover.src ? (cover.focus ?? "center") : "50% 35%",
          }}
        />
      ))}
    </div>
  );
}
