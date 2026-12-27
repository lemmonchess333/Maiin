// @vitest-environment jsdom
/**
 * A page's code is fetched as a finger lands on a link to it, so the page
 * is often there before its placeholder would have been.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loaded = vi.hoisted(() => vi.fn());
vi.mock("@/pages/WorkoutDetail", () => {
  loaded("workout");
  return { default: () => null };
});
vi.mock("@/pages/TrainingHistory", () => {
  loaded("sessions");
  return { default: () => null };
});

vi.mock("@/pages/settings/SettingsHealth", () => {
  loaded("health");
  return { default: () => null };
});
vi.mock("@/pages/settings/SettingsUnitsAppearance", () => {
  loaded("units");
  return { default: () => null };
});

import { preloadPressedLinks } from "../preloadTab";

const base = import.meta.env.BASE_URL.replace(/\/$/, "");
let stop: () => void;

function press(href: string) {
  document.body.innerHTML = `<a href="${href}"><span>Open</span></a>`;
  document
    .querySelector("span")!
    .dispatchEvent(new Event("pointerdown", { bubbles: true }));
}

beforeEach(() => {
  stop = preloadPressedLinks();
});
afterEach(() => {
  stop();
  document.body.innerHTML = "";
});

describe("a finger on a link", () => {
  it("fetches the page it opens, from anything inside the link", async () => {
    press(`${base}/workout/abc?from=history`);
    await vi.waitFor(() => expect(loaded).toHaveBeenCalledWith("workout"));
  });

  it("leaves another site's address alone", async () => {
    press("https://example.com/history/sessions");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(loaded).not.toHaveBeenCalledWith("sessions");
  });
});

describe("nested settings pages", () => {
  it("warms only the pressed section even if the tap lands on its icon", async () => {
    const count = loaded.mock.calls.length;
    press(`${base}/settings/health?from=profile`);
    press(`${base}/settings/health`);
    await vi.waitFor(() => expect(loaded).toHaveBeenCalledWith("health"));
    expect(loaded.mock.calls.slice(count)).toEqual([["health"]]);
  });

  it("handles keyboard focus and stops listening when detached", async () => {
    document.body.innerHTML = `<a href="${base}/settings/units-appearance">Units</a>`;
    const link = document.querySelector("a")!;
    vi.spyOn(link, "matches").mockReturnValue(true);
    stop();
    link.focus();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(loaded).not.toHaveBeenCalledWith("units");
    stop = preloadPressedLinks();
    link.blur();
    link.focus();
    await vi.waitFor(() => expect(loaded).toHaveBeenCalledWith("units"));
  });
});
