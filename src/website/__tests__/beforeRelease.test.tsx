/**
 * The site before the app is on the App Store, where its address does not
 * open (`BEFORE_RELEASE`): it says so, and nothing leads there. The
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
    { default: Lifting },
    { default: Press },
    { default: Pro },
    { SharedLanding },
  ] = await Promise.all([
    import("@/website/pages/Lifting"),
    import("@/website/pages/Press"),
    import("@/website/pages/Pro"),
    import("@/components/share/SharedLanding"),
  ]);
  return render(
    <MemoryRouter>
      <Lifting />
      <Press />
      <Pro />
      <SharedLanding href={APP_STORE_URL} />
    </MemoryRouter>
  ).container;
}

/** The page a shared post or card opens on, by itself. */
async function sharedLink(beforeRelease: string) {
  vi.resetModules();
  vi.stubEnv("VITE_BEFORE_RELEASE", beforeRelease);
  const { SharedLanding } = await import("@/components/share/SharedLanding");
  return render(<SharedLanding href={APP_STORE_URL} />).container;
}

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

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("before the App Store release", () => {
  it("says so in the badge's place, and nothing leads to a page that does not open", async () => {
    const site = await pages("on");
    expect(site.querySelectorAll(`a[href="${APP_STORE_URL}"]`)).toHaveLength(0);
    expect(
      site.querySelector('img[alt="Download on the App Store"]')
    ).toBeNull();
    expect(site.querySelector('img[alt^="QR code"]')).toBeNull();
    expect(site.textContent).toContain("Not on the App Store yet");
    expect(site.textContent).toContain("Pro will be sold in the Tropos app");
    expect(site.textContent).not.toMatch(
      /is free to download|Get the app|Pro is sold in/i
    );
  });

  it("leads there once it is released", async () => {
    const site = await pages("");
    expect(
      site.querySelectorAll(`a[href="${APP_STORE_URL}"]`).length
    ).toBeGreaterThan(3);
    expect(site.querySelector('img[alt^="QR code"]')).not.toBeNull();
    expect(site.textContent).toContain("Tropos is free to download on iPhone.");
    expect(site.textContent).not.toContain("Not on the App Store yet");
  });

  it("tells someone who opened a shared link that Tropos isn’t out yet", async () => {
    const before = await sharedLink("on");
    expect(before.textContent).toContain("Tropos isn’t on the App Store yet.");
    expect(before.querySelector("a")).toHaveAttribute("href", "/");
    cleanup();
    const after = await sharedLink("");
    expect(after.textContent).toContain(
      "Your training and food, planned together."
    );
    expect(after.textContent).not.toContain("App Store yet");
    expect(after.querySelector("a")).toHaveAttribute("href", APP_STORE_URL);
  });

  it("doesn't tell someone with an invite or a Space's link to get the app now", async () => {
    const words = await invited("on");
    expect(words).toContain(
      "This Space opens in the Tropos app, which isn’t on the App Store yet."
    );
    expect(words).toContain(
      "Tropos isn’t on the App Store yet. Copy this code and keep it for when it is."
    );
    expect(words).toContain("It will be free to download. Pro is optional.");
    expect(words).not.toMatch(/get Tropos on your iPhone/i);
    expect(words).not.toContain("Installing Tropos on your iPhone?");
  });

  it("does once it is out", async () => {
    const words = await invited("");
    expect(words).toContain("Get Tropos on your iPhone to open this Space.");
    expect(words).toContain("Installing Tropos on your iPhone?");
    expect(words).toContain("Free to download. Pro is optional.");
  });
});
