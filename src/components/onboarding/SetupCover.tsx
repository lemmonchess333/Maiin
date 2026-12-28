import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { PLAN_GOAL_COVERS, type CoverPhoto } from "@/lib/planPhotos";
import type {
  OnboardingDraft,
  OnboardingActivity,
} from "@/lib/onboardingDraft";
import lift from "@/assets/home/home-legs-front-squat.webp";
import liftDay from "@/assets/welcome/welcome-4-pull-up.webp";
import row from "@/assets/home/home-pull-dumbbell-row.webp";
import rowDay from "@/assets/home/daylight/pull-dumbbell-row.webp";
import run from "@/assets/home/home-run-city-night.webp";
import runDay from "@/assets/editorial/space-womens-running.webp";
import easy from "@/assets/home/daylight/run-night-crew.webp";
import push from "@/assets/editorial/space-lifters.webp";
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
  const lifting: CoverPhoto = noKit
    ? { src: formArtCutoutUrl(noKit) }
    : simpleKit
      ? { src: dark ? row : rowDay, focus: "50% 32%" }
      : pair
        ? { src: dark ? lift : liftDay, focus: "50% 25%" }
        : dark
          ? cover
          : { src: push, focus: "96% 30%" };

  // Half-width portraits need their own framing. Follow the smiling runner
  // in the middle of the wide daylight shot.
  const running: CoverPhoto = pair
    ? dark
      ? { src: run, focus: "65% 10%" }
      : { src: runDay, focus: "56% 28%" }
    : dark || cover.src === PLAN_GOAL_COVERS.starter
      ? cover
      : { src: easy, focus: "50% 25%" };
  const sources = race
    ? [cover]
    : pair
      ? [lifting, running]
      : [activity === "running" ? running : lifting];
  return (
    <div
      aria-hidden="true"
      className="setup-photos absolute inset-0 -z-10 flex overflow-hidden"
      data-pair={(pair && !noKit) || undefined}
    >
      {sources.map(({ src, focus }, i) => (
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
          style={{ objectPosition: focus ?? "center" }}
        />
      ))}
    </div>
  );
}
