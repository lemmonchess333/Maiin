/**
 * Every button and section Help names is one the app has: each step of a
 * way and each word between ** is found in the app's own source, so a
 * renamed screen fails here. And the filter, and a link that opens an
 * answer.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MAX_AGE_DAYS } from "@/lib/foodPhotoStore";
import { DEFAULT_CLIP_METERS } from "@/lib/shareCard/polyline";
import { ANSWERS, matches } from "@/website/help/answers";
import HelpAnswers from "@/website/help/HelpAnswers";

/** The app's screens, as one text, their entities read. */
function appSource(): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "__tests__" || entry.name === "dev") continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (path.endsWith(".tsx")) files.push(path);
    }
  };
  walk("src/pages");
  walk("src/components");
  // "Something hurts" and "I’m ill" and their answers are said from here.
  files.push("src/lib/runPause.ts");
  return files
    .map((file) => readFileSync(file, "utf8"))
    .join("\n")
    .replaceAll("&amp;", "&")
    .replaceAll("${DEFAULT_CLIP_METERS}", String(DEFAULT_CLIP_METERS))
    .replace(/\s+/g, " ");
}

afterEach(cleanup);

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <HelpAnswers />
    </MemoryRouter>
  );

describe("Help’s answers", () => {
  it("name only what the app has", () => {
    const source = appSource();
    // A name as the app draws it: text of its own between tags, a whole
    // string, or the last of a choice of two.
    const drawn = (name: string) =>
      [`"${name}"`, `\`${name}\``, `> ${name} <`, `>${name}<`].some((as) =>
        source.includes(as)
      );
    const missing = ANSWERS.flatMap((answer) => [
      ...(answer.way ?? []),
      ...answer.a.flatMap((line) => line.split("**").filter((_, i) => i % 2)),
    ]).filter((name) => !drawn(name));
    expect(missing).toEqual([]);
  });

  it("are twenty, each with an address of its own", () => {
    expect(ANSWERS).toHaveLength(20);
    expect(new Set(ANSWERS.map((answer) => answer.id)).size).toBe(20);
  });

  it("say how long a meal photo is kept as the app keeps it", () => {
    const photos = ANSWERS.find((answer) => answer.id === "photos");
    expect(photos?.a[0]).toContain(`after ${String(MAX_AGE_DAYS)} days`);
  });

  it("are found by the words people use, and in any case", () => {
    const ids = (typed: string) =>
      ANSWERS.filter((answer) => matches(answer, typed)).map((a) => a.id);
    expect(ids("Strava")).toEqual(["import-runs"]);
    expect(ids("isnt found")).toEqual(["barcode"]);
    expect(ids("SICK")).toEqual(["ill"]);
    expect(ids("money back")).toEqual(["refund"]);
    expect(ids("  ")).toHaveLength(20);
  });
});

describe("the page", () => {
  it("leaves only the answers with your words in, and says how many", () => {
    const { container } = open("/help");
    const shown = () => container.querySelectorAll("details:not([hidden])");
    expect(shown()).toHaveLength(20);
    const field = screen.getByLabelText("Find an answer");
    fireEvent.change(field, { target: { value: "treadmill" } });
    expect(shown()).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("1 answer");
    fireEvent.change(field, { target: { value: "zebra" } });
    expect(shown()).toHaveLength(0);
    expect(screen.getByRole("link", { name: "Write to us" })).toHaveAttribute(
      "href",
      "#contact"
    );
  });

  it("opens the answer an address names", () => {
    Element.prototype.scrollIntoView = () => {};
    const { container } = open("/help#cancel");
    expect(container.querySelectorAll("details[open]")).toHaveLength(1);
    expect(container.querySelector("#cancel")).toHaveAttribute("open");
  });
});
