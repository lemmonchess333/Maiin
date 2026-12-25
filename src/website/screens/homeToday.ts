import homeToday from "./home-today.webp";
import { screen } from "./screen";

/** On its own, so Home does not fetch the words of every other screen. */
export const HOME_TODAY = screen(
  homeToday,
  "Home in the Tropos app on Monday 8 February, week 6 of 10: Full Body A, about 49 minutes, opening with the barbell squat at 52.5 kg for 8, 2.5 kg more than last time. Below it, the week’s two lifts and three runs."
);
