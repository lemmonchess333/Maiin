import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SettingsCredits from "../SettingsCredits";
import { ELEVATION_CREDITS } from "@/lib/credits";
import { OPEN_SOURCE_FILE } from "../../../../scripts/open-source-licences";

const answer = (body: string, type = "text/plain", status = 200) =>
  new Response(body, { status, headers: { "content-type": type } });

/** A tap on the list's name; the toggle it causes comes after, as in a
 *  browser. */
const open = () => fireEvent.click(screen.getByText("Open-source licences"));

const show = () =>
  render(
    <MemoryRouter>
      <SettingsCredits />
    </MemoryRouter>
  );

afterEach(() => vi.unstubAllGlobals());

describe("Credits and licences", () => {
  it("credits the maps, the food and the weather, each with a way to its source", () => {
    show();
    for (const [name, href] of [
      [/^OpenFreeMap/, "https://openfreemap.org"],
      [
        /^OpenStreetMap.*Open Database Licence/,
        "https://www.openstreetmap.org/copyright",
      ],
      [
        /^Open Food Facts.*Open Database Licence/,
        "https://world.openfoodfacts.org",
      ],
      [/^MET Norway/, "https://www.met.no/en"],
    ] as const)
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
  });

  it("gives every elevation credit the tiles ask for", () => {
    show();
    // The tiles cover the world. Two of the eleven are the ones a UK run
    // stands on; the rest are owed too.
    expect(ELEVATION_CREDITS).toHaveLength(11);
    for (const source of [
      "ArcticDEM",
      "Australia",
      "Austria",
      "Canada",
      "Europe",
      "Global ETOPO1",
      "Mexico",
      "New Zealand",
      "Norway",
      "United Kingdom",
      "United States",
    ])
      expect(
        ELEVATION_CREDITS.some((credit) => credit.startsWith(source)),
        source
      ).toBe(true);
    for (const credit of ELEVATION_CREDITS)
      expect(screen.getByText(credit)).toBeInTheDocument();
  });

  it("reads the licences when their list is opened, and not before", async () => {
    const fetched = vi.fn(async () => answer("MIT\n\nreact"));
    vi.stubGlobal("fetch", fetched);
    show();
    expect(fetched).not.toHaveBeenCalled();
    open();
    expect(await screen.findByText(/react/)).toBeInTheDocument();
    expect(fetched).toHaveBeenCalledExactlyOnceWith(`/${OPEN_SOURCE_FILE}`);
    // Closed and opened again, it has them already.
    open();
    open();
    await new Promise((done) => setTimeout(done, 20));
    expect(fetched).toHaveBeenCalledOnce();
  });

  it.each([
    ["the app's own page, sent for a missing file", "text/html", 200],
    ["a refusal", "text/plain", 404],
  ])("says so and tries again after %s", async (_, type, status) => {
    const fetched = vi
      .fn()
      .mockResolvedValueOnce(answer("<!doctype html>", type, status))
      .mockResolvedValueOnce(answer("MIT\n\nreact"));
    vi.stubGlobal("fetch", fetched);
    show();
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t load the licences."
    );
    expect(screen.queryByText(/doctype/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/react/)).toBeInTheDocument();
  });
});
