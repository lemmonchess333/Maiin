import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import SavedActivitiesSheet from "../SavedActivitiesSheet";

import {
  failNextFirestore,
  flushSnapshots,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";

const path = "activities/p1";
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore");
vi.mock("@/lib/auth", () => ({ useUid: () => "viewer" }));
vi.mock("@/lib/activityMedia", async (original) =>
  (await import("@/test/activityMedia")).answeredMedia(await original())
);
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
afterEach(() => {
  cleanup();
  resetFirestore();
});
const photo = {
  id: "Photo00001",
  url: "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/post-photos%2Fauthor%2Fp1%2FPhoto00001.jpg?alt=media&token=t",
  w: 1600,
  h: 1200,
};
const post = {
  authorName: "Maya",
  authorId: "author",
  activityTitle: "Sunday 5K",
  type: "run",
  photos: [photo],
};
function open() {
  const remove = vi.fn();
  const sheet = (blocked = new Set<string>()) => (
    <MemoryRouter>
      <SavedActivitiesSheet
        ids={["p1"]}
        blocked={blocked}
        hidden={new Set()}
        remove={remove}
        onClose={vi.fn()}
      />
    </MemoryRouter>
  );
  const view = render(sheet());
  return {
    ...view,
    remove,
    block: () => view.rerender(sheet(new Set(["author"]))),
  };
}

describe("saved post access", () => {
  it("withholds cached photos and follows withdrawals, revocation and removal by ID", async () => {
    seedFirestore({ [path]: post });
    setSnapshotMetadata(path, { fromCache: true });
    const view = open();
    await flushSnapshots();
    expect(screen.queryByText("Sunday 5K")).toBeNull();
    expect(view.container.querySelector("img")).toBeNull();
    // Same document. Only metadata changes, so a listener without
    // includeMetadataChanges would never display this post.
    setSnapshotMetadata(path, { fromCache: false });
    await flushSnapshots();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/activity/p1");
    expect(view.container.querySelector("img")).toHaveAttribute(
      "src",
      "blob:Photo00001"
    );
    seedFirestore({ [path]: { ...post, photos: [] } });
    await flushSnapshots();
    expect(view.container.querySelector("img")).toBeNull();
    failNextFirestore("onSnapshot", { path, code: "permission-denied" });
    setSnapshotMetadata(path, { fromCache: true });
    await flushSnapshots();
    expect(unfiredFailures()).toHaveLength(0);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByText("Remove unavailable post"));
    expect(view.remove).toHaveBeenCalledWith("p1");
  });
  it("detaches the live listener when the sheet closes", async () => {
    seedFirestore({ [path]: post });
    const view = open();
    await flushSnapshots();
    expect(screen.getByRole("link")).toBeInTheDocument();
    view.unmount();
    // An existing listener would consume this error on the next write.
    failNextFirestore("onSnapshot", { path });
    seedFirestore({ [path]: { ...post, photos: [] } });
    await flushSnapshots();
    expect(unfiredFailures()).toHaveLength(1);
  });
  it("hides posts that become private or blocked during the visit", async () => {
    seedFirestore({ [path]: post });
    const view = open();
    await flushSnapshots();
    expect(screen.getByRole("link")).toBeInTheDocument();
    seedFirestore({ [path]: { ...post, visibility: "private" } });
    await flushSnapshots();
    expect(screen.queryByRole("link")).toBeNull();
    expect(view.container.querySelector("img")).toBeNull();
    seedFirestore({ [path]: post });
    await flushSnapshots();
    expect(screen.getByRole("link")).toBeInTheDocument();
    view.block();
    expect(screen.queryByRole("link")).toBeNull();
    expect(view.container.querySelector("img")).toBeNull();
  });
});
