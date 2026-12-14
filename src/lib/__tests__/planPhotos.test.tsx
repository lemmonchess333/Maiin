// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  LIFT_COVER,
  PLAN_DISTANCE_COVERS,
  PLAN_DISTANCE_PHOTOS,
  PLAN_GOAL_COVERS,
  PLAN_GOAL_PHOTOS,
  ROLLING_GOAL_COVERS,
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
  it("resolves lifting covers to the single dark-lit barbell editorial cover", () => {
    expect(resolveLiftCoverPhoto("strength").src).toBe(LIFT_COVER);
    expect(resolveLiftCoverPhoto("hypertrophy").src).toBe(LIFT_COVER);
    expect(resolveLiftCoverPhoto(undefined).src).toBe(LIFT_COVER);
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
    ).toBe(PLAN_DISTANCE_COVERS.half);
  });

  it("resolves starter, rolling, ultra, and freeform running covers", () => {
    expect(resolveRunCoverPhoto({ starterActive: true }).src).toBe(
      PLAN_GOAL_COVERS.starter
    );
    expect(
      resolveRunCoverPhoto({
        runMode: "freeform",
        rollingGoal: "build_10k",
      }).src
    ).toBe(ROLLING_GOAL_COVERS.build_10k);
    expect(resolveRaceDistancePhoto("50k").src).toBe(
      PLAN_GOAL_COVERS.race_prep
    );
    expect(resolveRunCoverPhoto({ runMode: "freeform" }).src).toBe(
      PLAN_GOAL_COVERS.freeform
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
    ).toBe(PLAN_DISTANCE_COVERS["10k"]);

    expect(
      resolvePlanRevealCover({
        activity: "both",
        primaryGoal: "strength",
        runMode: "freeform",
        rollingGoal: null,
      }).src
    ).toBe(LIFT_COVER);

    expect(
      resolvePlanRevealCover({
        activity: "running",
        primaryGoal: "running",
        runMode: "starter",
      }).src
    ).toBe(PLAN_GOAL_COVERS.starter);
  });
});

/** A WebP file's pixel size, read from its header (lossy `VP8 `, lossless
 *  `VP8L` or extended `VP8X`). */
function webpSize(src: string): [number, number] {
  const b = readFileSync(
    resolve(__dirname, "../../assets/plan", basename(src))
  );
  expect(b.toString("ascii", 0, 4)).toBe("RIFF");
  expect(b.toString("ascii", 8, 12)).toBe("WEBP");
  const chunk = b.toString("ascii", 12, 16);
  if (chunk === "VP8 ") {
    return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  }
  if (chunk === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  expect(chunk).toBe("VP8X");
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
}

describe("the photographs' two cuts", () => {
  const cards = [
    ...Object.values(PLAN_GOAL_PHOTOS),
    ...Object.values(PLAN_DISTANCE_PHOTOS),
    ...Object.values(ROLLING_GOAL_PHOTOS),
  ];
  const covers = [
    ...Object.values(PLAN_GOAL_COVERS),
    ...Object.values(PLAN_DISTANCE_COVERS),
    ...Object.values(ROLLING_GOAL_COVERS),
    LIFT_COVER,
  ];

  it("cuts a card's photograph small and a cover's at the screen's full width", () => {
    for (const src of cards)
      expect([src, webpSize(src)]).toEqual([src, [640, 356]]);
    for (const src of covers) {
      expect([src, webpSize(src)]).toEqual([src, [1200, 667]]);
    }
  });

  it("draws every cover from a cover's cut, never a card's", () => {
    const resolved = [
      ...(
        ["hypertrophy", "strength", "fat_loss", "general", "running"] as const
      ).map((goal) => resolveLiftCoverPhoto(goal).src),
      ...(
        ["5k", "10k", "half", "marathon", "50k", "Half marathon"] as const
      ).map((d) => resolveRaceDistancePhoto(d).src),
      ...(["keep_fit", "build_5k", "faster_5k", "build_10k"] as const).map(
        (rollingGoal) =>
          resolveRunCoverPhoto({ runMode: "freeform", rollingGoal }).src
      ),
      resolveRunCoverPhoto({ starterActive: true }).src,
      resolveRunCoverPhoto({ runMode: "freeform" }).src,
    ];
    for (const src of resolved) {
      expect(covers).toContain(src);
      expect(cards).not.toContain(src);
    }
  });

  it("gives Keep fit and Get faster at 5K photographs of their own", () => {
    expect(new Set(Object.values(ROLLING_GOAL_PHOTOS)).size).toBe(4);
    expect(ROLLING_GOAL_PHOTOS.keep_fit).not.toBe(PLAN_GOAL_PHOTOS.freeform);
  });
});

describe("PhotoChoiceCards button-group mode", () => {
  it("supports button + aria-pressed semantics for shared setup/settings questions", () => {
    const onChange = vi.fn();
    render(
      <PhotoChoiceCards
        ariaLabel="Run plan type"
        selectionRole="button"
        tone="running"
        value={null}
        onChange={onChange}
        options={[
          {
            value: "race_prep",
            label: "Race prep",
            fact: "Structured build to race day",
            photo: PLAN_GOAL_PHOTOS.race_prep,
          },
          {
            value: "freeform",
            label: "No race",
            fact: "Keep running on your own schedule",
            photo: PLAN_GOAL_PHOTOS.freeform,
          },
        ]}
      />
    );
    expect(
      screen.getByRole("group", { name: "Run plan type" })
    ).toBeInTheDocument();
    const racePrep = screen.getByRole("button", { name: "Race prep" });
    expect(racePrep).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(racePrep);
    expect(onChange).toHaveBeenCalledWith("race_prep");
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
    expect(images).toEqual([LIFT_COVER, "/form-art/bench-press.webp"]);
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
