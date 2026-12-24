/**
 * The site's two parts with sound or film in them ask for their file only
 * when it is about to play, and say in words what they hold.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RouteFlight from "@/website/parts/RouteFlight";
import VoiceClip from "@/website/parts/VoiceClip";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLMediaElement
  ) {
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement
  ) {
    this.dispatchEvent(new Event("pause"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("plays one coach at a time, fetched on the press", () => {
  const made = vi.spyOn(globalThis, "Audio");
  render(
    <>
      <VoiceClip src="a.mp3" peaks={[0.2, 1]} who="Lottie" words="Rep 1." />
      <VoiceClip src="b.mp3" peaks={[0.2, 1]} who="Adam" words="Rep 1." />
    </>
  );
  expect(made).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Play Lottie: Rep 1." }));
  expect(
    screen.getByRole("button", { name: "Pause Lottie: Rep 1." })
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Play Adam: Rep 1." }));
  expect(
    screen.getByRole("button", { name: "Play Lottie: Rep 1." })
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Pause Adam: Rep 1." })
  ).toBeInTheDocument();
});

it("asks for the flight on the press, and says where in the run it is", () => {
  const { container } = render(
    <RouteFlight
      film={{
        wide: { mp4: "wide.mp4" },
        tall: { webm: "tall.webm", mp4: "tall.mp4" },
      }}
      poster={{ wide: "wide.webp", tall: "tall.webp" }}
      points={[
        { km: 0, seconds: 0, paceS: 414, climbM: 0 },
        { km: 5, seconds: 2070, paceS: 409, climbM: 20 },
        { km: 10, seconds: 4140, paceS: 411, climbM: 34 },
      ]}
      captions={[
        { km: 0, line: "The start." },
        { km: 8, line: "The end." },
      ]}
      about="A run along the river."
    />
  );
  const film = container.querySelector("video")!;
  expect(film.querySelector("source")).toBeNull();
  const line = screen.getByRole("slider", { name: "Place in the run" });
  // Unplayed, it stands at the finish, as its poster does.
  expect(line).toHaveAttribute("aria-valuetext", "10.0 km");
  fireEvent.click(screen.getByRole("button", { name: "Play the flight" }));
  expect(
    [...film.querySelectorAll("source")].map((file) => file.getAttribute("src"))
  ).toEqual(["tall.webm", "tall.mp4"]);
  fireEvent.change(line, { target: { value: "0" } });
  expect(line).toHaveAttribute("aria-valuetext", "0.0 km");
  expect(screen.getByText("The start.")).toBeInTheDocument();
  fireEvent.change(line, { target: { value: "1000" } });
  expect(screen.getByText("The end.")).toBeInTheDocument();
  expect(screen.getByText("1:09:00")).toBeInTheDocument();
});
