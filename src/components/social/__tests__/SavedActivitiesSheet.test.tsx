import { afterEach, describe, it, expect, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import SavedActivitiesSheet from "../SavedActivitiesSheet";

const revoke = vi.fn();
let next: (snapshot: unknown) => void, deny: () => void;
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: () => ({}),
  onSnapshot: (
    _: unknown,
    options: unknown,
    onData: typeof next,
    onDeny: typeof deny
  ) => {
    expect(options).toMatchObject({ includeMetadataChanges: true });
    next = onData;
    deny = onDeny;
    return revoke;
  },
}));
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
afterEach(cleanup);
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
const show = (data: object, fromCache = false) =>
  act(() =>
    next({ metadata: { fromCache, hasPendingWrites: false }, data: () => data })
  );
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
  it("withholds cached photos and follows withdrawals, revocation and removal by ID", () => {
    const view = open();
    show(post, true);
    expect(screen.queryByText("Sunday 5K")).toBeNull();
    expect(view.container.querySelector("img")).toBeNull();
    show(post);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/activity/p1");
    expect(view.container.querySelector("img")).toHaveAttribute(
      "src",
      photo.url
    );
    show({ ...post, photos: [] });
    expect(view.container.querySelector("img")).toBeNull();
    act(() => deny());
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByText("Remove unavailable post"));
    expect(view.remove).toHaveBeenCalledWith("p1");
    view.unmount();
    expect(revoke).toHaveBeenCalled();
  });
  it("hides posts that become private or blocked during the visit", () => {
    const view = open();
    show({ ...post, visibility: "private" });
    expect(view.container.querySelector("img")).toBeNull();
    show(post);
    expect(screen.getByRole("link")).toBeInTheDocument();
    view.block();
    expect(screen.queryByRole("link")).toBeNull();
    expect(view.container.querySelector("img")).toBeNull();
  });
});
