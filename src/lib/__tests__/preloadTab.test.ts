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
