import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Home from "@/website/pages/Home";

afterEach(cleanup);

function renderHome() {
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>
  );
}

describe("Website Home", () => {
  it("cycles through training photos in both directions", () => {
    renderHome();
    const current = screen.getByRole("status");
    expect(current).toHaveTextContent("Front squat, 1 of 3");
    fireEvent.click(screen.getByRole("button", { name: "Previous photo" }));
    expect(current).toHaveTextContent("Group run, 3 of 3");
    fireEvent.click(screen.getByRole("button", { name: "Next photo" }));
    expect(current).toHaveTextContent("Front squat, 1 of 3");
  });

  it("keeps each app preview, description and destination together", async () => {
    renderHome();
    expect(
      screen.getByRole("link", { name: "Explore the app" })
    ).toHaveAttribute("href", "#explore");
    for (const [name, image] of [
      ["Lifting", "Push A"],
      ["Running", "London Marathon"],
      ["Food", "410 calories"],
    ]) {
      const option = screen.getByRole("button", { name });
      fireEvent.click(option);
      expect(await screen.findByRole("button", { name, pressed: true })).toBe(
        option
      );
      expect(
        screen.getByRole("img", { name: new RegExp(image) })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Explore " + name.toLowerCase() })
      ).toHaveAttribute("href", "/" + name.toLowerCase());
    }
  });
});
