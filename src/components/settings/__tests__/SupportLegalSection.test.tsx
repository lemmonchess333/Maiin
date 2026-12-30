import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { deleteDoc, doc } from "firebase/firestore";
import { MemoryRouter } from "react-router-dom";
import SupportLegalSection from "../SupportLegalSection";
import { db } from "@/lib/firebase";
import {
  flushSnapshots,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { reportHref } from "@/lib/reportMail";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ useUid: () => "me" }));
beforeEach(() => resetFirestore());
afterEach(() => vi.unstubAllEnvs());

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

  /* The iPhone app has no address bar, so the moderation page had no way in. */
  it("shows the owner the queue, and nobody else", async () => {
    const section = (
      <MemoryRouter>
        <SupportLegalSection inline />
      </MemoryRouter>
    );
    vi.stubEnv("VITE_ADMIN_UIDS", "someone");
    const { unmount } = render(section);
    await flushSnapshots();
    expect(screen.queryByText("Moderation queue")).toBeNull();
    unmount();

    vi.stubEnv("VITE_ADMIN_UIDS", "someone,me");
    render(section);
    expect(
      screen.getByRole("link", { name: "Moderation queue" })
    ).toHaveAttribute("href", "/admin/moderation");
  });

  it("shows it to a moderator the moment the owner adds them, until they're removed", async () => {
    render(
      <MemoryRouter>
        <SupportLegalSection inline />
      </MemoryRouter>
    );
    await flushSnapshots();
    const row = () => screen.queryByRole("link", { name: "Moderation queue" });
    expect(row()).toBeNull();

    const path = "users/me/_engine/moderator";
    seedFirestore({ [path]: { role: "moderator" } });
    await flushSnapshots();
    expect(row()).toHaveAttribute("href", "/admin/moderation");

    await act(() => deleteDoc(doc(db, path)));
    await flushSnapshots();
    expect(row()).toBeNull();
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
