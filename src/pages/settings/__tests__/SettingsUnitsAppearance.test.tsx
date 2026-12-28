// @vitest-environment jsdom
/**
 * Settings' theme switch: what a tap writes to the account, what the page
 * shows while it saves, and where a refused pick goes back to.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { makeProfile } from "@/test/nutritionFixtures";
import type { UserProfile } from "@/lib/auth";

const h = vi.hoisted(() => ({
  profile: null as unknown,
  updateProfile: vi.fn(),
}));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  useAuth: () => ({ profile: h.profile, updateProfile: h.updateProfile }),
}));

import SettingsUnitsAppearance from "../SettingsUnitsAppearance";

const root = document.documentElement;
const picked = () =>
  within(screen.getByRole("radiogroup", { name: "Theme" })).getByRole("radio", {
    checked: true,
  }).textContent;
const pick = (name: string) =>
  act(async () => {
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Theme" })).getByRole(
        "radio",
        { name }
      )
    );
  });

function open(darkMode?: boolean) {
  h.profile = { ...makeProfile(), darkMode } as UserProfile;
  render(
    <MemoryRouter>
      <SettingsUnitsAppearance />
    </MemoryRouter>
  );
}

beforeEach(() => {
  h.updateProfile.mockReset().mockResolvedValue({ ok: true });
  root.className = "";
  localStorage.clear();
  // A phone in light.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  root.className = "";
});

describe("the theme switch", () => {
  it("shows System on an account that has picked nothing", () => {
    open(undefined);
    expect(picked()).toBe("System");
  });

  it("keeps showing a theme picked before", () => {
    open(true);
    expect(picked()).toBe("Dark");
  });

  it("saves a pick, and draws it at once", async () => {
    open(undefined);
    await pick("Dark");
    expect(h.updateProfile).toHaveBeenCalledWith({ darkMode: true });
    expect(root.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("tropos-dark-mode")).toBe("true");
  });

  it("System takes the pick off the account, so every phone follows itself", async () => {
    root.className = "dark";
    open(true);
    await pick("System");
    expect(h.updateProfile).toHaveBeenCalledWith({}, { remove: ["darkMode"] });
    expect(root.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("tropos-dark-mode")).toBe("system");
  });

  it("goes back to what was saved when a pick is refused", async () => {
    root.className = "dark";
    open(true);
    h.updateProfile.mockResolvedValue({ ok: false, error: new Error("no") });
    await pick("Light");
    expect(root.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("tropos-dark-mode")).toBe("true");
    expect(picked()).toBe("Dark");
  });
});
