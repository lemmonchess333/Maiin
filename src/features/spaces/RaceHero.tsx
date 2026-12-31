import { RaceIcon } from "@/components/icons/TroposIcons";
import { Link } from "react-router-dom";

import { useAuth } from "@/lib/auth";
import { dataColour, THEME } from "@/lib/theme";
import { localDateString } from "@/lib/dateHelpers";
import { spaceEditorialImage } from "@/lib/editorialImages";
import InlineNumerals from "@/components/ui/InlineNumerals";
import SectionLabel from "@/components/ui/SectionLabel";
import { formatRaceEventDate } from "./raceDates";
import { raceDistanceLabel } from "./raceBrowse";
import { rememberRaceCover } from "./raceCover";
import { useRaceEventOverrides } from "./raceEventOverrides";
import {
  planGroupHeroCardLine,
  planGroupRace,
  weeksToGoLine,
} from "./planGroup";
import { useRaceCohort } from "./useRaceCohort";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import { PRESS_CARD, PRESS_PHOTO } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";

/**
 * Together's hero while the person is training for a race (Soc16): the
 * race's own photo the width of the page, its name as the page's largest
 * words, the weeks to go, the race's date and place, and, from a group of
 * three, how many others on Tropos are training for it. The whole card
 * opens the race's space.
 *
 * Nothing without a goal bound to a race space, or once that race has
 * passed (`planGroupRace`); the weekly challenge's card leads instead.
 * The weeks are counted from the viewer's own today to their race day.
 *
 * The date and distance sit with the location on the photograph.
 */
/** The scrim PhotoCaption draws: full behind the words, fading out over
 *  the 2.5rem above them. */
const SCRIM = `linear-gradient(to top, ${THEME.scrim} 0%, ${THEME.scrim} calc(100% - 2.5rem), transparent 100%)`;

export default function RaceHero() {
  const { user, profile } = useAuth();
  const overrides = useRaceEventOverrides();
  const race = planGroupRace(profile?.raceGoal, overrides, localDateString());
  const cohort = useRaceCohort(race?.def.id ?? null);
  /* The group's line is read after the card is drawn. On a 320 px phone the
     words fill the banner, so the line grew it by its own height and moved
     Circles down: the card waits at the height it had last time. */
  const { measure, height } = useRememberedHeight(
    race ? `race-hero:${race.def.id}` : null,
    { keepFor: user?.uid }
  );
  if (!race) return null;
  const photo = spaceEditorialImage(race.def.id);
  const group = cohort.loading ? null : planGroupHeroCardLine(cohort.count);
  return (
    <Link
      ref={measure}
      onClick={photo ? rememberRaceCover : undefined}
      style={
        cohort.loading && height !== null ? { minHeight: height } : undefined
      }
      to={`/space/${race.def.id}`}
      className={cn(
        "relative flex min-h-[228px] flex-col justify-end overflow-hidden rounded-2xl card-shadow",
        photo ? PRESS_PHOTO : PRESS_CARD
      )}
      data-testid="race-hero"
    >
      <div
        className={cn(
          "relative flex flex-1 min-h-[190px] flex-col justify-end overflow-hidden",
          photo ? "bg-stage" : "bg-running/10"
        )}
      >
        {photo ? (
          <img
            src={photo}
            alt=""
            aria-hidden
            className="absolute inset-0 size-full object-cover"
            decoding="async"
          />
        ) : (
          <RaceIcon
            size={160}
            className="absolute -right-6 -bottom-8"
            style={{
              color: dataColour("running"),
              opacity: 0.16,
              transform: "rotate(-10deg)",
            }}
            aria-hidden
          />
        )}
        {/* On a photo the words sit on the one scrim every photo card uses,
          behind the words themselves: it grows with them, so at large
          text the kicker over a pale sky holds 4.5:1 as the name does. */}
        <div
          className={`relative space-y-1 p-[16px] ${photo ? "pt-10 text-white" : "text-foreground"}`}
          style={photo ? { background: SCRIM } : undefined}
        >
          <SectionLabel className={photo ? "text-white/85" : undefined}>
            Your race ·{" "}
            <InlineNumerals>{weeksToGoLine(race.weeksToGo)}</InlineNumerals>
          </SectionLabel>
          <p className="text-hero font-extrabold break-words text-balance">
            {race.def.name}
          </p>
          <p
            className={`text-sm font-medium ${photo ? "text-white/85" : "text-muted-foreground"}`}
          >
            <InlineNumerals>{formatRaceEventDate(race.event)}</InlineNumerals>
            {" · "}
            {race.event.city} {race.event.countryFlag}
            {" · "}
            {raceDistanceLabel(race.event)}
          </p>
          {group && (
            <p
              className={`pt-1 text-sm font-semibold ${photo ? "text-white" : "text-foreground"}`}
            >
              <InlineNumerals>{group}</InlineNumerals>
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}
