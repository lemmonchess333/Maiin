import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import AppStories from "@/website/home/AppStories";
import { SCREENS } from "@/website/screens";

afterEach(cleanup);

it("keeps each example, app capture and next page together as the sport changes", () => {
  render(<AppStories />, { wrapper: MemoryRouter });
  const story = within(
    screen.getByRole("region", { name: "A week in the Tropos app" })
  );
  const choices = within(story.getByRole("group", { name: "In the app" }));
  expect(choices.getByRole("radio", { name: "Lifting" })).toBeChecked();

  for (const [name, capture, example, path] of [
    ["Running", "run-detail", "Saturday’s 10 km took 69 minutes.", "/running"],
    ["Food", "food-day", "Three meals logged, 830 calories left.", "/food"],
    [
      "Lifting",
      "home-today",
      "Tropos suggests 52.5 kg for 3 sets of 8.",
      "/lifting",
    ],
  ] as const) {
    const choice = choices.getByRole("radio", { name });
    fireEvent.click(choice);
    expect(choice).toBeChecked();
    expect(story.getByText(example, { exact: false })).toBeInTheDocument();
    expect(story.getByRole("img")).toHaveAttribute("src", SCREENS[capture].src);
    expect(story.getByRole("link")).toHaveAttribute("href", path);
    if (name === "Running") {
      expect(story.getByText(/OpenFreeMap.*OpenStreetMap/)).toBeInTheDocument();
    } else {
      expect(story.queryByText(/OpenFreeMap/)).toBeNull();
    }
  }
});

it("labels example names and leads to the Pro comparison with the subscription terms", () => {
  render(<AppStories />, { wrapper: MemoryRouter });
  const circle = screen.getByRole("region", { name: "See you Saturday?" });
  expect(circle).toHaveTextContent("Example names.");
  expect(within(circle).getByRole("link")).toHaveAttribute("href", "/social");
  const pro = screen.getByRole("region", { name: "What Pro adds" });
  expect(pro).toHaveTextContent("£39.99 a year or £8.99 a month");
  expect(pro).toHaveTextContent(
    "7 days free for new subscribers. Renews until you cancel."
  );
  expect(within(pro).getByRole("link")).toHaveAttribute("href", "/pro");
});
