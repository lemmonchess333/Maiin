import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowUpRight, Dumbbell, Footprints, Utensils } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useHydrated } from "@/website/useLandingContext";
import AppScreen from "@/website/blocks/AppScreen";
import lift from "@/website/screens/home-today.webp";
import run from "@/website/screens/train-run.webp";
import food from "@/website/screens/food-day.webp";

const FEATURES = [
  {
    name: "Lifting",
    to: "/lifting",
    icon: Dumbbell,
    accent: "text-lifting-strong",
    title: "Pick your days. See your next lift.",
    body: "Choose 2 to 6 lifting days a week. Each workout starts from what you lifted last time. Miss a session and it moves to your next lift day.",
    screen: {
      src: lift,
      width: 786,
      height: 1520,
      alt: "Today’s Push A workout in Tropos, with a bench press guide, a start button and 2 of 7 sessions done this week.",
    },
  },
  {
    name: "Running",
    to: "/running",
    icon: Footprints,
    accent: "text-running-strong",
    title: "Fit your runs around your lifts.",
    body: "Train for a race or run without a finish date. Tropos schedules your easy runs, intervals and long runs around your lifting days, with a pace for each session.",
    screen: {
      src: run,
      width: 392,
      height: 780,
      alt: "Saturday’s easy 30-minute run, target pace and London Marathon training plan in Tropos.",
    },
  },
  {
    name: "Food",
    to: "/food",
    icon: Utensils,
    accent: "text-nutrition-strong",
    title: "See what’s left for dinner.",
    body: "Tropos sets daily calorie and protein targets for your goal. Type a meal or scan a barcode and see how much of each you have left.",
    screen: {
      src: food,
      width: 786,
      height: 1520,
      alt: "The food log in Tropos, with 410 calories left of 2,200 and the remaining protein, carbs and fat.",
    },
  },
] as const;

export default function AppTour() {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  // Back from a product page should restore the preview the visitor
  // chose. Replacing the current entry keeps each tap out of history.
  const preview = useHydrated() ? state?.preview : null;
  const feature = FEATURES.find((item) => item.name === preview) ?? FEATURES[0];
  return (
    <section id="explore" className="site-section" aria-labelledby="tour-title">
      <div className="site-container app-tour">
        <div>
          <h2 className="site-h2" id="tour-title">
            Your week in Tropos
          </h2>
          <div className="tour-options" role="group" aria-label="App previews">
            {FEATURES.map(({ name, icon: Icon, accent }) => (
              <Button
                key={name}
                variant="ghost"
                aria-pressed={name === feature.name}
                aria-controls="tour-content"
                onClick={() =>
                  navigate(
                    { pathname, search, hash },
                    {
                      replace: true,
                      state: { ...state, preview: name },
                    }
                  )
                }
              >
                <Icon className={accent} aria-hidden="true" size={20} />
                {name}
              </Button>
            ))}
          </div>
          <div id="tour-content" aria-live="polite" aria-atomic="true">
            <h3 className="text-2xl font-semibold">{feature.title}</h3>
            <p className="site-lede mt-3 text-muted-foreground">
              {feature.body}
            </p>
            <Link to={feature.to} className="site-more">
              Explore {feature.name.toLowerCase()}
              <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="tour-preview">
          <AppScreen {...feature.screen} />
        </div>
      </div>
    </section>
  );
}
