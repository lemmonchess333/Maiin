import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PLAN_GOAL_COVERS } from "@/lib/planPhotos";
import SetupCover from "../SetupCover";

const base = {
  activity: "both",
  race: false,
  equipment: "full_gym",
  cover: { src: PLAN_GOAL_COVERS.freeform },
} as const;

const wasDark = document.documentElement.classList.contains("dark");
afterEach(() => {
  cleanup();
  document.documentElement.classList.toggle("dark", wasDark);
});

describe("SetupCover", () => {
  it.each([false, true])("keeps the race cover with dark mode %s", (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    const cover = { src: "/city.webp", focus: "33% 45%" };
    const { container } = render(<SetupCover {...base} race cover={cover} />);
    const shots = container.querySelectorAll("img");
    expect(shots).toHaveLength(1);
    expect(shots[0]).toHaveAttribute("src", cover.src);
    expect(shots[0].style.objectPosition).toBe(cover.focus);
    expect(container.querySelector("[data-pair]")).toBeNull();
  });

  it("pairs each equipment choice with the same runner", () => {
    document.documentElement.classList.remove("dark");
    const { container, rerender } = render(<SetupCover {...base} />);
    const shots = () =>
      Array.from(container.querySelectorAll("img"), (image) => image.src);
    const pair = shots();
    expect(pair).toHaveLength(2);
    expect(pair[1]).toContain("space-womens-running");
    expect(container.querySelector("[data-pair]")).toBeTruthy();
    rerender(<SetupCover {...base} equipment="minimal" />);
    expect(shots()[0]).toContain("pull-dumbbell-row");
    expect(shots()[1]).toBe(pair[1]);
    rerender(<SetupCover {...base} equipment="no_equipment" />);
    expect(container.querySelector("[data-pair]")).toBeNull();
    expect(container.querySelector("img")).toHaveClass("object-contain");
    expect(shots()[1]).toBe(pair[1]);
  });

  it("keeps one photo for a running or starter plan", () => {
    document.documentElement.classList.remove("dark");
    const cover = { src: PLAN_GOAL_COVERS.starter };
    const { container, rerender } = render(
      <SetupCover {...base} activity="running" cover={cover} />
    );
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector("img")).toHaveAttribute("src", cover.src);
    rerender(<SetupCover {...base} activity="running" />);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector("img")?.src).toContain("run-night-crew");
  });
});
