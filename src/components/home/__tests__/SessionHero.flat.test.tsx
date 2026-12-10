/**
 * Home's hero frames Tropos's bespoke form art inside a directional
 * single-hue colour-bleed card on training days (purple for lift, coral for
 * run) and a calm neutral card on rest days — with the figure grounded on
 * its floor and zero inline glow/radial-gradient markup in JSX.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import SessionHero, { type HeroSport } from "../SessionHero";

afterEach(cleanup);

describe("SessionHero — directional colour-bleed card and figure framing", () => {
  for (const sport of ["lift", "run", "rest"] as HeroSport[]) {
    it(`draws only the picture and floor in its figure box on a ${sport} day`, () => {
      const { container } = render(
        <SessionHero
          sport={sport}
          title="Pull A"
          meta={["Back and biceps", "about 26 min"]}
          picture={{ src: "/form-art/barbell-row.webp" }}
        />
      );
      const hero = container.querySelector("[data-hero]")!;
      expect(hero).not.toBeNull();
      if (sport === "rest") {
        expect(hero).toHaveClass("surface-flat");
        expect(hero).not.toHaveClass("session-bleed-card");
      } else {
        expect(hero).toHaveClass(
          "session-bleed-card",
          `session-bleed-card--${sport}`
        );
        expect(hero).toHaveAttribute("data-hero-bleed", sport);
      }

      const img = container.querySelector("img")!;
      expect(img).not.toBeNull();
      const box = img.parentElement!;
      expect(box).toHaveAttribute("data-hero-figure");
      expect(box.children).toHaveLength(2);
      expect(box.querySelector(".figure-floor")).toHaveAttribute(
        "aria-hidden",
        "true"
      );
      expect(container.innerHTML).not.toMatch(/glow|radial-gradient/);
    });
  }
});
