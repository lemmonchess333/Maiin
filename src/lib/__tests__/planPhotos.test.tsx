// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  GOAL_PHOTOS,
  PLAN_DISTANCE_PHOTOS,
  PLAN_GOAL_PHOTOS,
  ROLLING_GOAL_PHOTOS,
  resolveLiftCoverPhoto,
  resolvePlanRevealCover,
  resolveRaceDistancePhoto,
  resolveRunCoverPhoto,
} from "@/lib/planPhotos";
import PhotoChoiceCards from "@/components/program/PhotoChoiceCards";
import SessionHero from "@/components/home/SessionHero";
import SessionCommandCard from "@/components/program/SessionCommandCard";

afterEach(cleanup);

describe("planPhotos centralized cover resolvers", () => {
  it("resolves lift covers from the primary goal and defaults cleanly to general", () => {
    expect(resolveLiftCoverPhoto("strength").src).toBe(GOAL_PHOTOS.strength);
    expect(resolveLiftCoverPhoto("hypertrophy").src).toBe(
      GOAL_PHOTOS.hypertrophy
    );
    expect(resolveLiftCoverPhoto(undefined).src).toBe(GOAL_PHOTOS.general);
  });

  it("prefers a bound race Space editorial photo over distance fallbacks", () => {
    expect(
      resolveRunCoverPhoto({
        raceSpacePhoto: "/editorial/space-london-marathon.webp",
        runMode: "race_prep",
        raceDistance: "marathon",
      }).src
    ).toBe("/editorial/space-london-marathon.webp");

    expect(
      resolveRunCoverPhoto({
        raceSpacePhoto: null,
        runMode: "race_prep",
        raceDistance: "half",
      }).src
    ).toBe(PLAN_DISTANCE_PHOTOS.half);
  });

  it("resolves starter, rolling, ultra, and freeform running covers", () => {
    expect(resolveRunCoverPhoto({ starterActive: true }).src).toBe(
      PLAN_GOAL_PHOTOS.starter
    );
    expect(
      resolveRunCoverPhoto({
        runMode: "freeform",
        rollingGoal: "build_10k",
      }).src
    ).toBe(ROLLING_GOAL_PHOTOS.build_10k);
    expect(resolveRaceDistancePhoto("50k").src).toBe(PLAN_GOAL_PHOTOS.race_prep);
    expect(resolveRunCoverPhoto({ runMode: "freeform" }).src).toBe(
      PLAN_GOAL_PHOTOS.freeform
    );
  });

  it("resolves Setup Plan Reveal covers across race, running-only, and hybrid plans", () => {
    expect(
      resolvePlanRevealCover({
        activity: "both",
        primaryGoal: "strength",
        runMode: "race_prep",
        raceDistance: "10k",
        raceSpacePhoto: null,
      }).src
    ).toBe(PLAN_DISTANCE_PHOTOS["10k"]);

    expect(
      resolvePlanRevealCover({
        activity: "both",
        primaryGoal: "strength",
        runMode: "freeform",
        rollingGoal: null,
      }).src
    ).toBe(GOAL_PHOTOS.strength);

    expect(
      resolvePlanRevealCover({
        activity: "running",
        primaryGoal: "running",
        runMode: "starter",
      }).src
    ).toBe(PLAN_GOAL_PHOTOS.starter);
  });
});

describe("PhotoChoiceCards button-group mode", () => {
  it("supports button + aria-pressed semantics for shared setup/settings questions", () => {
    const onChange = vi.fn();
    render(
      <PhotoChoiceCards
        ariaLabel="Equipment access"
        selectionRole="button"
        tone="lifting"
        value={null}
        onChange={onChange}
        options={[
          {
            value: "full_gym",
            label: "Full gym",
            fact: "Barbells and machines",
            photo: GOAL_PHOTOS.strength,
          },
          {
            value: "home_gym",
            label: "Home gym",
            fact: "Dumbbells and a bench",
            photo: GOAL_PHOTOS.hypertrophy,
          },
        ]}
      />
    );
    expect(
      screen.getByRole("group", { name: "Equipment access" })
    ).toBeInTheDocument();
    const fullGym = screen.getByRole("button", { name: "Full gym" });
    expect(fullGym).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(fullGym);
    expect(onChange).toHaveBeenCalledWith("full_gym");
  });
});

describe("Photo-forward session heroes (Two-Layer Rule)", () => {
  it("renders SessionHero with an editorial cover photo above the anatomical figure row", () => {
    const { container } = render(
      <SessionHero
        sport="lift"
        category="Upper"
        title="Push A"
        meta={["Chest and shoulders", "about 45 min"]}
        coverPhoto={resolveLiftCoverPhoto("strength")}
        picture={{ src: "/form-art/bench-press.webp" }}
        line={{
          title: "Barbell Bench Press 80 kg × 5",
          detail: "2.5 kg more than last time",
          mark: "up",
        }}
        action={<button type="button">Start workout</button>}
      />
    );
    expect(screen.getByRole("heading", { name: "Push A" })).toHaveClass(
      "text-hero"
    );
    expect(container).toHaveTextContent("Barbell Bench Press 80 kg × 5");
    expect(container.querySelector(".photo-hero-scrim")).not.toBeNull();
    const images = [...container.querySelectorAll("img")].map((img) =>
      img.getAttribute("src")
    );
    expect(images).toEqual([GOAL_PHOTOS.strength, "/form-art/bench-press.webp"]);
  });

  it("renders SessionCommandCard with an editorial cover photo and clickable anatomical guide button", () => {
    const onFigurePress = vi.fn();
    const { container } = render(
      <SessionCommandCard
        sport="lift"
        eyebrow="Upper · Up next"
        title="Push A"
        meta={["about 45 min"]}
        coverPhoto={resolveLiftCoverPhoto("strength")}
        figure={<img src="/form-art/bench-press.webp" alt="" />}
        onFigurePress={onFigurePress}
        figureLabel="How to do Barbell Bench Press"
        line={{
          title: "Barbell Bench Press 80 kg × 5",
          detail: "2.5 kg more than last time",
          mark: "up",
        }}
        primaryActionLabel="Start workout"
        onPrimaryAction={() => {}}
      />
    );
    expect(container.querySelector(".photo-hero-scrim")).not.toBeNull();
    const guideButtons = screen.getAllByRole("button", {
      name: "How to do Barbell Bench Press",
    });
    fireEvent.click(guideButtons[1]);
    expect(onFigurePress).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Start workout" })
    ).toBeInTheDocument();
  });
});
