/**
 * Home's hero: a photograph of the day's kind of session with the session
 * written on it (owner, 22 December 2026). What it says and in what order,
 * and that the words follow the photograph in both themes.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import SessionHero, { PhotoHeroFrame } from "../SessionHero";
import { DAYLIGHT, HOME_PHOTOS } from "@/lib/homePhotos";

afterEach(cleanup);

const read = (el: Element | null) =>
  (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("the photograph", () => {
  it("is decoration, and fades in once it has arrived", () => {
    const { container } = render(
      <SessionHero sport="lift" title="Pull A" photo="/pull.webp" />
    );
    const img = container.querySelector("img")!;
    expect(img).toHaveAttribute("src", "/pull.webp");
    expect(img).toHaveAttribute("alt", "");
    expect(screen.queryByRole("img")).toBeNull();
    expect(img).not.toHaveAttribute("data-shown");
    fireEvent.load(img);
    expect(img).toHaveAttribute("data-shown");
  });

  it("holds the hero's place with no photograph and no words while the plan is read", () => {
    const { container } = render(
      <PhotoHeroFrame photo={null} data-hero-pending="" />
    );
    expect(container.querySelector("[data-hero-pending]")).not.toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(read(container)).toBe("");
  });
});

/* The light theme's bright pictures (§14bd). */
describe("a photograph with a daylight partner", () => {
  const root = document.documentElement;
  const [easy] = HOME_PHOTOS.easy;
  const hero = (photo: string) =>
    render(<SessionHero sport="run" title="Easy run" photo={photo} />)
      .container;
  afterEach(() => {
    root.classList.remove("dark");
  });

  it("gives way to it in the light theme, with dark words and a dark clock", () => {
    const container = hero(easy);
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      DAYLIGHT[easy].src
    );
    expect(container.querySelector(".photo-hero__words")).not.toHaveClass(
      "dark"
    );
    expect(root).toHaveAttribute("data-cover-tone", "light");
    cleanup();
    expect(root).not.toHaveAttribute("data-cover-tone");
  });

  it("keeps its own look in the dark theme", () => {
    root.classList.add("dark");
    const container = hero(easy);
    expect(container.querySelector("img")).toHaveAttribute("src", easy);
    expect(container.querySelector(".photo-hero__words")).toHaveClass(
      "dark",
      "on-photo"
    );
    expect(root).not.toHaveAttribute("data-cover-tone");
  });

  it("only requests today's daylight photo, falling back with its header if it fails", () => {
    const container = hero(easy);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    const day = container.querySelector("img")!;
    expect(day).toHaveAttribute("src", DAYLIGHT[easy].src);
    fireEvent.error(day);
    const original = container.querySelector("img")!;
    expect(original).toHaveAttribute("src", easy);
    expect(container.querySelector(".photo-hero")).not.toHaveAttribute(
      "data-daylight"
    );
    expect(container.querySelector(".photo-hero__words")).toHaveClass(
      "dark",
      "on-photo"
    );
    expect(root).not.toHaveAttribute("data-cover-tone");
    fireEvent.error(original);
    expect(container.querySelector("img")).toBe(original);
  });

  it("keeps an unpaired photograph and its original text colour", () => {
    const container = hero("/unpaired.webp");
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/unpaired.webp"
    );
    expect(root).not.toHaveAttribute("data-cover-tone");
  });

  it.each(["card", "short", "story"] as const)(
    "leaves the original on a %s frame in the light theme",
    (kind) => {
      const { container } = render(
        <PhotoHeroFrame photo={easy} {...{ [kind]: true }} />
      );
      expect(container.querySelector("img")).toHaveAttribute("src", easy);
      expect(root).not.toHaveAttribute("data-cover-tone");
    }
  );
});

describe("the words", () => {
  it("says the facts, the name, the numbers, then the action", () => {
    const { container } = render(
      <SessionHero
        sport="run"
        title="Long 16K"
        meta={["16 km", "about 100 min"]}
        photo="/long.webp"
        line={{
          title: "About 6:11 /km",
          detail: "Your confirmed easy pace",
          mark: "run",
        }}
        action={<button type="button">Start run</button>}
      />
    );
    expect(read(container)).toBe(
      "Run · 16 km · about 100 minLong 16KAbout 6:11 /km · Your confirmed easy paceStart run"
    );
    expect(screen.getByRole("heading", { name: "Long 16K" })).toHaveClass(
      "photo-hero__title"
    );
  });

  it("keeps a short figure whole, and lets one wider than its line break", () => {
    render(
      <SessionHero
        sport="run"
        title="5K time trial"
        meta={["about 50 min", "Z5 166–184 bpm"]}
      />
    );
    const fact = (text: string) =>
      screen.getByText(
        (_, el) =>
          el?.tagName === "SPAN" &&
          el.textContent === text &&
          !el.querySelector("[data-meta-separator]")
      );
    expect(fact("about 50 min")).toHaveClass("whitespace-nowrap");
    expect(fact("Z5 166–184 bpm")).toHaveClass("min-w-0");
    expect(fact("Z5 166–184 bpm")).not.toHaveClass("whitespace-nowrap");
    // After the zone, never inside the range.
    expect(
      screen.getAllByText((_, el) => el?.textContent === "166–184 bpm")[0]
    ).toHaveClass("whitespace-nowrap");
  });

  it("always has a line above the name", () => {
    const { container, rerender } = render(
      <SessionHero sport="rest" title="Rest day" />
    );
    expect(read(container)).toBe("TodayRest day");
    rerender(<SessionHero sport="lift" title="Pull A" />);
    expect(read(container)).toBe("StrengthPull A");
  });

  it("sizes a name by its length, and never past the line", () => {
    const size = (title: string) => {
      const { unmount } = render(<SessionHero sport="lift" title={title} />);
      const style = screen.getByRole("heading").style;
      const at = {
        size: Number.parseFloat(style.getPropertyValue("--title-size")),
        fit: Number.parseFloat(style.getPropertyValue("--title-fit")),
      };
      unmount();
      return at;
    };
    expect(size("Pull A").size).toBeGreaterThan(size("Free run").size);
    expect(size("Free run").size).toBeGreaterThan(
      size("6×800m at 5K pace").size
    );
    // One long word takes the size its width allows (a letter is 0.76 em).
    expect(size("Schulterdrücken").fit * 0.76 * 15).toBeCloseTo(100, 0);
  });

  it("opens the session from anywhere but the action", () => {
    const onOpen = vi.fn();
    const onStart = vi.fn();
    render(
      <SessionHero
        sport="lift"
        title="Pull A"
        preview={{ label: "Look over Pull A", onOpen }}
        action={
          <button type="button" onClick={onStart}>
            Start workout
          </button>
        }
      />
    );
    const preview = screen.getByRole("button", { name: "Look over Pull A" });
    expect(within(preview).queryByRole("button")).toBeNull();
    fireEvent.click(preview);
    expect(onOpen).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Start workout" }));
    expect(onStart).toHaveBeenCalledOnce();
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("is a small card with a small picture for a day's second session", () => {
    const { container } = render(
      <SessionHero sport="run" variant="compact" title="Easy 30" photo="/a" />
    );
    expect(container.querySelector(".photo-hero")).toBeNull();
    const img = container.querySelector("img")!;
    expect(img).toHaveAttribute("src", "/a");
    expect(img).toHaveAttribute("alt", "");
    expect(img).toHaveClass("size-[52px]");
    expect(read(container)).toContain("Also today");
  });
});

describe("words on a dark photograph are dark-theme words in both themes", () => {
  const css = (path: string) =>
    readFileSync(resolve(process.cwd(), path), "utf8");
  const colours = (block: string) =>
    [...block.matchAll(/^\s*(--color-[\w-]+): hsl\(var\(--[\w-]+\)\);/gm)].map(
      (m) => m[1]
    );

  it("works out every theme colour again, bar the workout stage's", () => {
    const index = css("src/index.css");
    const theme = index.slice(index.indexOf("@theme"));
    const all = colours(theme.slice(0, theme.indexOf("\n}"))).filter(
      (name) => !name.startsWith("--color-stage")
    );
    const styles = css("src/styles/components.css");
    const onPhoto = styles.slice(styles.indexOf("\n.dark.on-photo {"));
    expect(all.length).toBeGreaterThan(20);
    expect(colours(onPhoto.slice(0, onPhoto.indexOf("\n}"))).sort()).toEqual(
      all.sort()
    );
  });

  it("the words carry both classes", () => {
    const { container } = render(
      <SessionHero sport="lift" title="Push A" photo="/unpaired-push.webp" />
    );
    expect(container.querySelector(".photo-hero__words")).toHaveClass(
      "dark",
      "on-photo"
    );
  });
});

/* Reduce Motion gives every element a 0.01 ms transition of every property,
   so a value written just before the paint is drawn once at its old one. */
describe("with Reduce Motion on, the photograph is in its place at once", () => {
  const css = (path: string) =>
    readFileSync(resolve(process.cwd(), path), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      ""
    );
  /** Each rule's selectors and declarations, innermost braces only. */
  const rules = (text: string) =>
    [...text.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
      parts: selectors.split(",").map((s) =>
        s
          .trim()
          .split(/[\s>]+/)
          .at(-1)!
      ),
      body,
    }));

  /* A selector less what only narrows it (`:not()`, a variant, a session's
     sport): the still rule names the element, and holds every form of it. */
  it("moves nothing that usePhotoCover's measurements place", () => {
    const placed = new Set(
      rules(css("src/styles/components.css"))
        .filter(({ body }) =>
          /:[^;]*var\(--cover-(top|left|right|words)\b/.test(body)
        )
        .flatMap(({ parts }) => parts)
        .map((part) =>
          part.replace(
            /^:root|:not\([^)]*\)|\[data-[^\]]*\]|--short|--card/g,
            ""
          )
        )
    );
    expect(placed).toContain(".photo-hero::after");
    expect(placed).toContain(".photo-hero__photo::before");
    const animations = css("src/styles/animations.css");
    const still = rules(
      animations.slice(
        animations.indexOf("@media (prefers-reduced-motion: reduce)")
      )
    )
      .filter(({ body }) =>
        body.includes("transition-property: none !important")
      )
      .flatMap(({ parts }) => parts);
    for (const part of placed) expect(still).toContain(part);
  });
});

describe("a distance in the name", () => {
  it("stays with its unit when the name takes two lines", () => {
    render(
      <SessionHero sport="run" title="Long 12.4 mi with half marathon pace" />
    );
    expect(screen.getByRole("heading").textContent).toBe(
      "Long 12.4\u00a0mi with half marathon pace"
    );
  });
});
