import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SupportLegalSection from "../SupportLegalSection";
import { reportHref } from "@/lib/reportMail";

describe("SupportLegalSection", () => {
  it("offers help, reporting and the legal pages", () => {
    render(
      <MemoryRouter>
        <SupportLegalSection inline />
      </MemoryRouter>
    );
    // The address once: the two rows that open Mail said it twice.
    expect(screen.getAllByText("support@troposfit.com")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Email support/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/^mailto:/)
    );
    // The written help page had no way in from anywhere in the app.
    expect(screen.getByRole("link", { name: "Help" })).toHaveAttribute(
      "href",
      "/support"
    );
    expect(
      screen.getByRole("link", { name: /Report objectionable content/ })
    ).toHaveAttribute("href", reportHref());
    expect(
      screen.getByRole("link", { name: "Privacy Policy" })
    ).toHaveAttribute("href", "/privacy");
    expect(
      screen.getByRole("link", { name: "Terms of Service" })
    ).toHaveAttribute("href", "/terms");
    expect(
      screen.getByRole("link", { name: "Credits and licences" })
    ).toHaveAttribute("href", "/settings/credits");
  });

  /* Its "Show me around" replayed Home's first-visit walk, which went with
     the older first-week journey (App1, whole-app grill Q27). */
  it("no longer offers a walk through Home", () => {
    render(
      <MemoryRouter>
        <SupportLegalSection inline />
      </MemoryRouter>
    );
    expect(screen.queryByRole("link", { name: /Show me around/ })).toBeNull();
  });
});
