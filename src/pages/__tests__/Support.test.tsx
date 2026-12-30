/**
 * Support is where someone with no account reports something on Tropos, and
 * the static copy Apple opens says the same.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Support from "../Support";
import { intimateImageReportHref, reportHref } from "@/lib/reportMail";

const words = (el: Element) => el.textContent!.replace(/\s+/g, " ").trim();

/** From a heading to the next of its level, as one run of words, and the
 *  links in it. */
function part(root: Element, title: string) {
  const heading = [...root.querySelectorAll("h2")].find(
    (h) => words(h) === title
  );
  expect(heading, title).toBeTruthy();
  const text: string[] = [];
  const links: string[] = [];
  for (
    let el = heading!.nextElementSibling;
    el && el.tagName !== "H2";
    el = el.nextElementSibling
  ) {
    for (const block of el.matches("ul") ? [...el.children] : [el])
      text.push(words(block));
    for (const a of el.matches("a") ? [el] : [...el.querySelectorAll("a")])
      links.push(a.getAttribute("href")!);
  }
  return { text, links };
}

const live = () =>
  render(
    <MemoryRouter>
      <Support />
    </MemoryRouter>
  ).container;

const copy = () =>
  new DOMParser().parseFromString(
    readFileSync(resolve(process.cwd(), "public/legal/support.html"), "utf8"),
    "text/html"
  ).body;

describe("Support", () => {
  it("shows a contact address, on the domain the App Store listing points at", () => {
    // Apple refuses a bare `mailto:` Support URL: the page has to hold the
    // address itself.
    live();
    expect(
      screen
        .getByRole("link", { name: "Email support@troposfit.com" })
        .getAttribute("href")
    ).toMatch(/^mailto:support@troposfit\.com\?subject=Tropos%20support/);
  });

  it("takes a report from anyone, by an email that is already set out", () => {
    live();
    const section = screen
      .getByRole("heading", { name: "Report something on Tropos" })
      .closest("section")!;
    expect(words(section)).toContain("You don’t need an account.");
    // The address is on the page too, for someone whose browser opens no
    // mail app.
    expect(words(section)).toContain("Email support@troposfit.com with:");
    expect(
      within(section).getByRole("link", { name: "Report by email" })
    ).toHaveAttribute("href", reportHref());
    expect(
      within(section).getByRole("link", { name: "Report an intimate image" })
    ).toHaveAttribute("href", intimateImageReportHref());
  });

  it("says what a report of an intimate image must hold, and the 48 hours", () => {
    const { text } = part(live(), "Report something on Tropos");
    const said = text.join(" ");
    expect(said).toMatch(
      /we take it down, and any copies of it, as soon as we can and no later than 48 hours after your report/
    );
    for (const declared of [
      "It is an intimate image",
      "You are the person in it, or you act for them",
      "You report it in good faith and, to the best of your knowledge and belief, what you say is true",
    ])
      expect(text).toContain(declared);
    expect(said).toMatch(
      /If you disagree with what we did about a report, write to the same address and we’ll look at it again\. Intimate images go first\./
    );
  });

  it("says Apple may ask for their age before the download, and with what", () => {
    const { text } = part(live(), "Confirming your age");
    expect(text.join(" ")).toMatch(
      /Tropos is for adults\. Before it downloads, Apple may ask you to confirm that you are 18 or over/
    );
    expect(text.join(" ")).toMatch(/A debit card doesn’t count/);
  });

  it("the static copy says and links the same about reports and age", () => {
    const page = live();
    const other = copy();
    expect(part(other, "Report something on Tropos")).toEqual(
      part(page, "Report something on Tropos")
    );
    expect(words(other)).toContain(
      part(page, "Confirming your age").text.join(" ")
    );
    // Its account answer promised a month's wait the app never had.
    expect(words(other)).not.toMatch(/within 30 days/);
  });
});
