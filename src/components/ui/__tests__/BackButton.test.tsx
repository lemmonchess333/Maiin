import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BackButton } from "../BackButton";

afterEach(cleanup);

describe("BackButton", () => {
  it("is a button named Back when it stands alone", () => {
    const onClick = vi.fn();
    render(<BackButton onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("shows where it goes, and says so with the same word", () => {
    render(<BackButton label="Progress" />);
    const button = screen.getByRole("button", { name: "Back to Progress" });
    expect(button).toHaveTextContent(/^Progress$/);
  });

  it("is a link when it has an address", () => {
    render(
      <MemoryRouter>
        <BackButton label="Your plan" to="/program/plan" />
      </MemoryRouter>
    );
    expect(
      screen.getByRole("link", { name: "Back to Your plan" })
    ).toHaveAttribute("href", "/program/plan");
  });

  it("keeps a 44px target and puts the chevron's edge on the margin", () => {
    render(<BackButton />);
    const { className } = screen.getByRole("button");
    expect(className).toContain("min-h-[44px]");
    expect(className).toContain("min-w-[44px]");
    // -12 of margin, 4.5 of padding, 7.5 into the chevron's own box.
    expect(className).toContain("-ml-[12px]");
    expect(className).toContain("pl-[4.5px]");
  });
});
