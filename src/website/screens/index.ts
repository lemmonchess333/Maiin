/**
 * The app's screens, as `AppScreen` takes them:
 *
 *   <AppScreen {...SCREENS["set-log"]} />
 *
 * One person's app: the site's example runner in week 6, so a screen shows
 * the session, weight and pace the words beside it give. Everyone else on
 * them is made up, so a page that shows people says "Example names."
 */
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import challenge from "./challenge.webp";
import circle from "./circle.webp";
import foodDay from "./food-day.webp";
import homeToday from "./home-today.webp";
import importCount from "./import-count.webp";
import league from "./league.webp";
import muscleMap from "./muscle-map.webp";
import raceDay from "./race-day.webp";
import runDetail from "./run-detail.webp";
import setLog from "./set-log.webp";
import trainWeek from "./train-week.webp";
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenName } from "./names";

export interface SiteScreen {
  src: string;
  /** What the screen shows, for someone who cannot see it. */
  alt: string;
  width: number;
  height: number;
}

const screen = (src: string, alt: string): SiteScreen => ({
  src,
  alt,
  width: SCREEN_WIDTH,
  height: SCREEN_HEIGHT,
});

export const SCREENS: Readonly<Record<ScreenName, SiteScreen>> = {
  "home-today": screen(
    homeToday,
    "Home in the Tropos app on Monday 8 February, week 6 of 10: Full Body A, about 49 minutes, opening with the barbell squat at 52.5 kg for 8, 2.5 kg more than last time. Below it, the week’s two lifts and three runs."
  ),
  "train-week": screen(
    trainWeek,
    "The Train page: the week from Monday 8 to Sunday 14 February with its lifts and runs marked, then today’s Full Body A and its exercises."
  ),
  "set-log": screen(
    setLog,
    "A workout in progress: two sets of the barbell squat done at 52.5 kg for 8, the third ready to log, last time’s 50 kg for 12 beside each, and the bench press up next."
  ),
  "muscle-map": screen(
    muscleMap,
    "Muscles each week: a drawing of a body from the front and the back with the trained muscles filled in, under the words “All 11 muscles on target.”"
  ),
  "food-day": screen(
    foodDay,
    `The Food page on Friday 12 February: 1,007 ${CALORIE_UNIT} left of 2,122, with 47g of protein, 129g of carbs and 33g of fat to go, a line to type a meal into, and the food log.`
  ),
  "run-detail": screen(
    runDetail,
    "A saved run: a map of London with the route along both banks of the Thames, then 10.02 km in 1:07:15, 6:43 /km on average, 14 m climbed, and the first of its kilometre splits."
  ),
  "race-day": screen(
    raceDay,
    "Race pacing and fuelling for a 10K: a target of 55:00, starting a little easier, the first half in 27:46 and the second in 27:14, with a split every 2 km."
  ),
  circle: screen(
    circle,
    "A Circle called Riverside runners with five members, and its next meet-up: the Saturday long run at 08:00 on 13 February, every week, with pace groups at 6:00, 6:45 and 7:15 /km."
  ),
  challenge: screen(
    challenge,
    "The February Mileage challenge: its medal, the three people furthest along, and a bar at 35.9 km, past the 10 km and 25 km medals and on the way to 50 km."
  ),
  league: screen(
    league,
    "The Silver league, scored by the share of each person’s own plan done this week: two people on 100 points, and you fifth on 80, with four of five sessions done."
  ),
  "import-count": screen(
    importCount,
    "Settings, where runs, workouts, weigh-ins and meals from other apps are brought in, with the message “Imported 214 workouts”."
  ),
};
