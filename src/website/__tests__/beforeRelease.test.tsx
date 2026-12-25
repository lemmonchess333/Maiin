/**
 * The site before the app is on the App Store, where its address answers
 * 404 (`BEFORE_RELEASE`): it says so, and nothing leads there. The
 * publishing workflow builds it so until the owner says the app is out.
 */
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_STORE_URL } from "@/lib/publicLinks";

async function pages(beforeRelease: string) {
  vi.resetModules();
  vi.stubEnv("VITE_BEFORE_RELEASE", beforeRelease);
  const [
    { default: Hybrid },
    { default: Press },
    { default: AfterTheWeek },
    { SharedLanding },
  ] = await Promise.all([
    import("@/website/pages/Hybrid"),
    import("@/website/pages/Press"),
    import("@/website/home/AfterTheWeek"),
    import("@/components/share/SharedLanding"),
  ]);
  return render(
    <MemoryRouter>
      <Hybrid />
      <Press />
      <AfterTheWeek />
      <SharedLanding href={APP_STORE_URL} />
    </MemoryRouter>
  ).container;
}

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("before the App Store release", () => {
  it("says so in the badge's place, and nothing leads to a page that isn't there", async () => {
    const site = await pages("on");
    expect(site.querySelectorAll(`a[href="${APP_STORE_URL}"]`)).toHaveLength(0);
    expect(site.innerHTML).not.toContain("app-store-qr");
    expect(site.textContent).toContain("Not on the App Store yet");
    expect(site.textContent).not.toMatch(
      /is free to download|Get the app|start today/i
    );
  });

  it("leads there once it is released", async () => {
    const site = await pages("");
    expect(
      site.querySelectorAll(`a[href="${APP_STORE_URL}"]`).length
    ).toBeGreaterThan(3);
    expect(site.textContent).not.toContain("Not on the App Store yet");
  });
});
