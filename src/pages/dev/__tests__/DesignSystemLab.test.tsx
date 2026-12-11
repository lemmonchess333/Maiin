import { describe, expect, it, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import DesignSystemLab from "../DesignSystemLab";

describe("DesignSystemLab (/dev/ui)", () => {
  afterEach(() => {
    document.documentElement.classList.remove("dark");
    document.documentElement.style.fontSize = "";
  });

  function renderLab() {
    return render(
      <MotionConfig reducedMotion="always">
        <MemoryRouter>
          <DesignSystemLab />
        </MemoryRouter>
      </MotionConfig>
    );
  }

  it("renders all core sections and all 10 natural-colour food illustrations", () => {
    renderLab();
    expect(
      screen.getByRole("heading", { name: "Design system" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Colours" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Typography" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Buttons & controls" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Food art (natural-colour v2)" })
    ).toBeInTheDocument();

    for (const kind of [
      "bowl",
      "eggs",
      "bread",
      "salad",
      "fruit",
      "protein",
      "grains",
      "drink",
      "sweet",
      "plate",
    ]) {
      expect(screen.getByAltText(kind)).toHaveAttribute(
        "src",
        expect.stringMatching(new RegExp(`/food-art/${kind}\\.webp$`))
      );
    }
  });

  it("toggles dark/light mode and Dynamic Type scale cleanly and restores on unmount", () => {
    document.documentElement.classList.add("dark");
    const { unmount } = renderLab();

    fireEvent.click(
      screen.getByRole("button", { name: "Switch to light mode" })
    );
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    fireEvent.click(screen.getByRole("radio", { name: "1.35x" }));
    expect(document.documentElement.style.fontSize).toBe("22px");

    unmount();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.fontSize).toBe("");
  });

  it("opens interactive Dialog preview", () => {
    renderLab();
    fireEvent.click(screen.getByRole("button", { name: "Open Dialog" }));
    expect(
      screen.getByRole("dialog", { name: "Sample dialog" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
  });
});
