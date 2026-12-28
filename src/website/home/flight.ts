import type { FlightFilm, FlightPoint } from "@/website/parts/RouteFlight";

/**
 * The flight's film, once `src/website/film/` holds it: `flight-wide` and
 * `flight-tall`, each as .mp4, .webm and a .webp poster of the last frame, and
 * `flight.json` with `{ about, points }` read from the run it was made
 * from. Null while any of them is missing, and the finished run is drawn
 * in its place.
 */
const FILES = import.meta.glob<string>("../film/flight-*.{mp4,webm,webp}", {
  eager: true,
  query: "?no-inline",
  import: "default",
});
const RUN = Object.values(
  import.meta.glob<{ about: string; points: FlightPoint[] }>(
    "../film/flight.json",
    { eager: true, import: "default" }
  )
).at(0);

const file = (name: string): string | undefined => FILES[`../film/${name}`];
const film = (shape: "wide" | "tall"): FlightFilm | null => {
  const mp4 = file(`flight-${shape}.mp4`);
  return mp4 ? { mp4, webm: file(`flight-${shape}.webm`) } : null;
};

const wide = film("wide");
const tall = film("tall");
const posterWide = file("flight-wide.webp");
const posterTall = file("flight-tall.webp");

export const flight =
  wide && tall && posterWide && posterTall && RUN
    ? {
        film: { wide, tall },
        poster: { wide: posterWide, tall: posterTall },
        about: RUN.about,
        points: RUN.points,
      }
    : null;
