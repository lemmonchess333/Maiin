/**
 * The site before the app is on the App Store, where its address answers
 * 404 (`BEFORE_RELEASE`): it says so, and nothing leads there. The
 * publishing workflow builds it so until the owner says the app is out.
 */
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_STORE_URL } from "@/lib/publicLinks";

vi.mock("@/website/inviterName", () => ({
  lookupInviterName: async () => null,
}));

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

  /** Home as a friend's invite to a Space brings someone to it. */
  async function invited(beforeRelease: string) {
    vi.resetModules();
    vi.stubEnv("VITE_BEFORE_RELEASE", beforeRelease);
    const { default: Home } = await import("@/website/pages/Home");
    const { container, findByText } = render(
      <MemoryRouter initialEntries={["/space/abc?invite=K7P49M2H"]}>
        <Home />
      </MemoryRouter>
    );
    await findByText(/invited you to Tropos/);
    return container.textContent;
  }

  it("doesn't tell someone with an invite or a Space's link to get the app now", async () => {
    const words = await invited("on");
    expect(words).toContain(
      "This Space opens in the Tropos app, which isn’t on the App Store yet."
    );
    expect(words).toContain("isn’t on the App Store yet, so keep this code");
    expect(words).not.toMatch(/get Tropos on your iPhone/i);
    expect(words).not.toContain("Got Tropos already?");
  });

  it("does once it is out", async () => {
    const words = await invited("");
    expect(words).toContain("Get Tropos on your iPhone to open this Space.");
    expect(words).toContain("Copy the code, get Tropos on your iPhone");
  });
});
