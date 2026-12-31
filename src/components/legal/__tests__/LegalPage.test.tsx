import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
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

afterEach(() => vi.unstubAllGlobals());

describe("LegalPage", () => {
  it("opens at its top from another page's link, and leaves Back alone", () => {
    const scrolled = vi.fn();
    vi.stubGlobal("scrollTo", scrolled);
    render(
      <MemoryRouter initialEntries={["/terms"]}>
        <Routes>
          <Route
            path="/terms"
            element={
              <LegalPage title="Terms" note="Last updated: today">
                <Link to="/support">Support page</Link>
              </LegalPage>
            }
          />
          <Route
            path="/support"
            element={
              <LegalPage title="Support" note="We read every email">
                <p>Report something</p>
              </LegalPage>
            }
          />
        </Routes>
      </MemoryRouter>
    );
    // The first page of a visit: the browser restores where it was.
    expect(scrolled).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Support page" }));
    expect(screen.getByRole("heading", { name: "Support" })).toBeVisible();
    expect(scrolled).toHaveBeenCalledExactlyOnceWith(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Terms" })).toBeVisible();
    expect(scrolled).toHaveBeenCalledOnce();
  });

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
  });

  describe("a link to one section", () => {
    const open = (at: string) => {
      const top = vi.fn();
      const intoView = vi.fn(function (this: Element) {
        return this.id;
      });
      vi.stubGlobal("scrollTo", top);
      Element.prototype.scrollIntoView = intoView;
      render(
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route
              path="/pro"
              element={
                <>
                  <Link to="/terms#pro">Details</Link>
                  <Link to="/terms#gone">Gone</Link>
                </>
              }
            />
            <Route
              path="/terms"
              element={
                <LegalPage title="Terms" note="Last updated: today">
                  <h2>1. First</h2>
                  <h2 id="pro">2. Pro</h2>
                  <Link to="/support">Support page</Link>
                </LegalPage>
              }
            />
            <Route
              path="/support"
              element={
                <LegalPage title="Support" note="We read every email">
                  <p>Report something</p>
                </LegalPage>
              }
            />
          </Routes>
        </MemoryRouter>
      );
      return { top, intoView };
    };

    it("opens at its heading, not the top, and leaves Back alone", () => {
      const { top, intoView } = open("/pro");
      fireEvent.click(screen.getByRole("link", { name: "Details" }));
      expect(screen.getByRole("heading", { name: "2. Pro" })).toHaveFocus();
      expect(intoView).toHaveReturnedWith("pro");
      expect(top).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("link", { name: "Support page" }));
      intoView.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByRole("heading", { name: "2. Pro" })).toBeVisible();
      expect(intoView).not.toHaveBeenCalled();
    });

    it("does so as the first page of a visit", () => {
      const { intoView } = open("/terms#pro");
      expect(intoView).toHaveReturnedWith("pro");
    });

    it("opens at the top when the page has no such section", () => {
      const { top, intoView } = open("/pro");
      fireEvent.click(screen.getByRole("link", { name: "Gone" }));
      expect(screen.getByRole("heading", { name: "Terms" })).toBeVisible();
      expect(intoView).not.toHaveBeenCalled();
      expect(top).toHaveBeenCalledExactlyOnceWith(0, 0);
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
