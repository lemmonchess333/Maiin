import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SiteHeader from "@/website/chrome/SiteHeader";

afterEach(cleanup);

function openMenu() {
  render(
    <MemoryRouter>
      <SiteHeader />
      <main>Page content</main>
    </MemoryRouter>
  );
  const summary = screen.getByLabelText("Menu");
  const menu = summary.closest("details")!;
  expect(menu.open).toBe(false);
  fireEvent.click(summary);
  expect(menu.open).toBe(true);
  const link = within(menu).getByRole("link", { name: "Running" });
  return { menu, summary, link };
}

describe("The mobile website menu", () => {
  it("closes on Escape and returns focus to the menu toggle", () => {
    const { menu, summary, link } = openMenu();
    link.focus();
    fireEvent.keyDown(link, { key: "Escape" });
    expect(menu.open).toBe(false);
    expect(summary).toHaveFocus();
  });

  it("stays open for focus within the menu and closes when focus leaves", () => {
    const { menu, summary, link } = openMenu();
    summary.focus();
    link.focus();
    expect(menu.open).toBe(true);
    const home = screen.getByRole("link", { name: "Tropos" });
    home.focus();
    expect(menu.open).toBe(false);
    expect(home).toHaveFocus();
  });

  it("dismisses on a click outside, including non-focusable content", () => {
    const { menu } = openMenu();
    fireEvent.click(screen.getByRole("main"));
    expect(menu.open).toBe(false);
  });

  it("closes after following a link and can be reopened on the new page", async () => {
    const { link } = openMenu();
    fireEvent.click(link);
    const summary = screen.getByLabelText("Menu");
    const menu = summary.closest("details")!;
    expect(menu.open).toBe(false);
    fireEvent.click(summary);
    expect(
      await within(menu).findByRole("link", { current: "page" })
    ).toHaveTextContent("Running");
    fireEvent.click(document.body);
    expect(menu.open).toBe(false);
  });
});
