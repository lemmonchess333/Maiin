import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import LegalPage from "../LegalPage";

const show = (contents: boolean) =>
  render(
    <MemoryRouter>
      <LegalPage title="Terms" note="Last updated: today" contents={contents}>
        <section>
          <h2>1. First</h2>
        </section>
        <section>
          <h2>2. Second</h2>
        </section>
      </LegalPage>
    </MemoryRouter>
  );

describe("LegalPage", () => {
  it("lists the page's own headings and takes the reader to one", () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    show(true);
    fireEvent.click(screen.getByText("Contents"));
    const list = screen.getByRole("list");
    expect(
      within(list)
        .getAllByRole("button")
        .map((row) => row.textContent)
    ).toEqual(["1. First", "2. Second"]);
    fireEvent.click(within(list).getByRole("button", { name: "2. Second" }));
    expect(screen.getByRole("heading", { name: "2. Second" })).toHaveFocus();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(scrolled).toHaveBeenCalledWith({
      block: "start",
      behavior: "instant",
    });
  });

  it("has no list on a page that is one screen long", () => {
    show(false);
    expect(screen.queryByText("Contents")).not.toBeInTheDocument();
  });

  it("goes to the front page when nothing is behind it", () => {
    show(false);
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute(
      "href",
      "/"
    );
  });
});
