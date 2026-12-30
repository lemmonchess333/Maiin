/**
 * AdminModeration's queue read: on mount for an admin, on Refresh, and
 * when the callable fails. And its restricted accounts, each with Lift
 * (S4e), and the way back from it.
 *
 * The mount read commits only when the callable answers — the page starts
 * in its loading state, so there is nothing to clear first. Refresh clears
 * the list and any error itself, returning the page to loading until the
 * new answer lands.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const h = vi.hoisted(() => ({
  uid: "admin-1" as string | null,
  list: vi.fn(),
  resolve: vi.fn(),
  restricted: vi.fn(),
  lift: vi.fn(),
  removeIdentity: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useUid: () => h.uid }));
vi.mock("@/lib/adminAuth", () => ({
  isAdminUid: (uid: string | null) => uid === "admin-1",
}));
vi.mock("@/lib/firebase", () => ({ functions: {} }));
vi.mock("@/lib/activityMedia", async (original) =>
  (await import("@/test/activityMedia")).answeredMedia(await original())
);
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) =>
    ({
      listPendingReports: h.list,
      resolveReport: h.resolve,
      listRestrictedUsers: h.restricted,
      liftRestriction: h.lift,
      removeProfileIdentity: h.removeIdentity,
    })[name] ?? vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "@/lib/toast";
import AdminModeration from "../AdminModeration";
import { mediaServer } from "@/test/activityMedia";

function report(reportId: string, caption: string) {
  return {
    reportId,
    reporterId: "reporter",
    targetType: "activity",
    targetId: "activity-1",
    targetUid: "author",
    targetActionable: true,
    reportedTargetType: "activity",
    reportedTargetId: "activity-1",
    reason: "spam",
    details: null,
    createdAt: 1,
    target: { caption },
  };
}

/** The page links to what was reported, so it needs a router. */
const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/admin/moderation"]}>
      <Routes>
        <Route path="/admin/moderation" element={<AdminModeration />} />
        <Route path="/settings/support-legal" element={<p>Support page</p>} />
      </Routes>
    </MemoryRouter>
  );

/** Presses Remove in the question the page asks first. */
async function confirmRemove() {
  await act(async () => {
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Remove",
      })
    );
  });
}

const UNFINISHED = /older posts and comments still show the photo or name/;

const answer = (reports: unknown[]) => ({ data: { reports } });

beforeEach(() => {
  h.uid = "admin-1";
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  h.list.mockReset();
  h.restricted.mockReset();
  h.restricted.mockResolvedValue({ data: { restricted: [] } });
});
afterEach(() => cleanup());

describe("AdminModeration — the way back", () => {
  it.each([
    ["the queue loads", "admin-1", () => new Promise(() => {})],
    ["the queue is on screen", "admin-1", async () => answer([])],
    ["the queue could not be read", "admin-1", () => Promise.reject("no")],
    ["the account is no moderator's", "someone", async () => answer([])],
    ["nobody is signed in", null, async () => answer([])],
  ])("is there while %s", async (_when, uid, queue) => {
    h.uid = uid;
    h.list.mockImplementation(queue);
    renderPage();
    await act(async () => {});
    fireEvent.click(
      screen.getByRole("button", { name: "Back to Support & legal" })
    );
    expect(screen.getByText("Support page")).toBeInTheDocument();
  });
});

describe("AdminModeration — the pending queue", () => {
  it("reads the queue once on mount, showing loading until it answers", async () => {
    h.list.mockResolvedValue(answer([report("r1", "First caption")]));
    renderPage();
    expect(screen.getByText("Loading pending reports…")).toBeInTheDocument();
    expect(await screen.findByText("First caption")).toBeInTheDocument();
    expect(h.list).toHaveBeenCalledTimes(1);
  });

  it("Refresh returns to loading, then shows the new answer", async () => {
    h.list.mockResolvedValueOnce(answer([report("r1", "First caption")]));
    renderPage();
    // POSITIVE anchor: the first answer is on screen.
    expect(await screen.findByText("First caption")).toBeInTheDocument();

    let land!: (value: unknown) => void;
    h.list.mockReturnValueOnce(
      new Promise((resolve) => {
        land = resolve;
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByText("Loading pending reports…")).toBeInTheDocument();
    expect(screen.queryByText("First caption")).toBeNull();

    await act(async () => {
      land(answer([]));
    });
    expect(screen.getByText("No pending reports.")).toBeInTheDocument();
  });

  it("a failed read shows its message, and Refresh clears it", async () => {
    h.list.mockRejectedValueOnce(new Error("permission-denied"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "permission-denied"
    );

    h.list.mockResolvedValueOnce(answer([]));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await screen.findByText("No pending reports.")).toBeInTheDocument();
  });
});

describe("AdminModeration — a reported post's photos (Soc15 call 2)", () => {
  const BUCKET =
    "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/";
  const url = (n: number) =>
    `${BUCKET}post-photos%2Fauthor%2Factivity-1%2FPhoto0000${n}.jpg?alt=media&token=t`;

  it("shows them as thumbnails, each opening the full photo", async () => {
    const withPhotos = report("r1", "Hill reps");
    h.list.mockResolvedValue(
      answer([
        {
          ...withPhotos,
          target: { caption: "Hill reps", photos: [url(1), url(2), url(3)] },
        },
      ])
    );
    renderPage();
    const list = await screen.findByRole("list", {
      name: "Photos on the reported post",
    });
    await within(list).findAllByRole("link");
    const images = within(list).getAllByRole("img");
    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      "blob:Photo00001",
      "blob:Photo00002",
      "blob:Photo00003",
    ]);
    expect(images[1]).toHaveAccessibleName("Reported post, 2 of 3");
    expect(within(list).getAllByRole("link")[0]).toHaveAttribute(
      "href",
      "blob:Photo00001"
    );
    // Read through the report, never as a reader of the post.
    expect(mediaServer.asked.map((asked) => asked.reportId)).toEqual([
      "r1",
      "r1",
      "r1",
    ]);
  });

  it("shows none for a post without photos, or a server that sends none", async () => {
    h.list.mockResolvedValue(answer([report("r1", "No photos here")]));
    renderPage();
    // Anchor: the report itself is on screen.
    expect(await screen.findByText("No photos here")).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Photos on the reported post" })
    ).toBeNull();
  });
});

describe("AdminModeration — a reported Space post", () => {
  const photo =
    "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/space-photos%2Fposter%2F1764590000000.jpg?alt=media&token=t";

  it("shows its title and its body together, with its photo", async () => {
    h.list.mockResolvedValue(
      answer([
        {
          ...report("r1", ""),
          targetType: "space_post",
          targetId: "runners:p1",
          reportedTargetType: "space_post",
          reportedTargetId: "runners:p1",
          target: {
            authorId: "poster",
            title: "Saturday long run",
            body: "Who is in",
            spaceId: "runners",
            photos: [photo],
          },
        },
      ])
    );
    renderPage();
    expect(await screen.findByText("Saturday long run")).toBeInTheDocument();
    expect(screen.getByText("Who is in")).toBeInTheDocument();
    expect(screen.queryByText("When it was reported")).toBeNull();
    const list = screen.getByRole("list", {
      name: "Photos on the reported post",
    });
    expect(within(list).getByRole("img")).toHaveAttribute("src", photo);
  });
});

describe("a Space post reworded since it was reported", () => {
  it("shows what it says now and what it said then", async () => {
    h.list.mockResolvedValue(
      answer([
        {
          ...report("r1", ""),
          targetType: "space_post",
          targetId: "runners:p1",
          reportedTargetType: "space_post",
          reportedTargetId: "runners:p1",
          target: { authorId: "poster", body: "Lovely run", photos: [] },
          reportedBody: "Rude words",
        },
      ])
    );
    renderPage();
    expect(await screen.findByText("Lovely run")).toBeInTheDocument();
    expect(
      screen.getByText("When it was reported").nextElementSibling
    ).toHaveTextContent("Rude words");
  });
});

function spaceCommentReport() {
  return {
    reportId: "r-space",
    reporterId: "reporter",
    targetType: "space_post_comment",
    targetId: "runners:p1:c1",
    targetUid: "commenter",
    targetActionable: true,
    targetHideable: true,
    reportedTargetType: "space_post_comment",
    reportedTargetId: "runners:p1:c1",
    reason: "harassment",
    details: "Third time this week.",
    createdAt: 1,
    target: { text: "rude words", authorName: "Sam", spaceId: "runners" },
  };
}

function profileReport() {
  return {
    reportId: "r-user",
    reporterId: "reporter",
    targetType: "user",
    targetId: "u9",
    targetUid: "u9",
    targetActionable: true,
    targetHideable: false,
    reportedTargetType: "user",
    reportedTargetId: "u9",
    reason: "other",
    details: null,
    createdAt: 1,
    target: { uid: "u9", displayName: "Dana" },
  };
}

describe("AdminModeration — Hide content", () => {
  beforeEach(() => h.resolve.mockReset());

  it("shows a Space comment report with its text, and hides it on request", async () => {
    h.list.mockResolvedValue(answer([spaceCommentReport()]));
    h.resolve.mockResolvedValue({ data: { ok: true } });
    renderPage();

    expect(await screen.findByText("rude words")).toBeInTheDocument();
    expect(screen.getByText(/Space comment/)).toBeInTheDocument();
    expect(screen.getByText("Third time this week.")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Hide content" }));
    });
    expect(h.resolve).toHaveBeenCalledWith({
      reportId: "r-space",
      hideActivity: true,
      restrictUser: false,
    });
    expect(screen.queryByText("rude words")).toBeNull();
  });

  it("says when the reported comment has since been deleted", async () => {
    h.list.mockResolvedValue(
      answer([{ ...spaceCommentReport(), targetRemoved: true }])
    );
    renderPage();
    expect(await screen.findByText("rude words")).toBeInTheDocument();
    expect(
      screen.getByText(/This comment has been deleted\./)
    ).toBeInTheDocument();
  });

  it("offers no Hide content on a profile, only Restrict user", async () => {
    h.list.mockResolvedValue(answer([profileReport()]));
    renderPage();

    expect(await screen.findByText("Dana")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hide content" })).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Restrict user/ })
    ).toBeInTheDocument();
  });

  it("still hides an activity for a server that does not say targetHideable", async () => {
    const legacy = report("r1", "First caption") as Record<string, unknown>;
    delete legacy.targetHideable;
    h.list.mockResolvedValue(answer([legacy]));
    renderPage();

    expect(await screen.findByText("First caption")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Hide content" })
    ).toBeInTheDocument();
  });
});

/* A profile was reported for its photo, and the page showed no photo, no way
   to the profile and nothing that takes the photo or the name down. */
describe("AdminModeration — a reported profile", () => {
  const photo = "https://example.test/profile.jpg";
  const withPhoto = () => ({
    ...profileReport(),
    target: { uid: "u9", displayName: "Dana", photos: [photo] },
  });
  const removeButton = () =>
    screen.getByRole("button", { name: "Remove photo and name" });

  beforeEach(() => {
    h.removeIdentity.mockReset();
  });

  it("shows their photo and opens their profile", async () => {
    h.list.mockResolvedValue(answer([withPhoto()]));
    renderPage();
    const list = await screen.findByRole("list", {
      name: "The reported profile’s photo",
    });
    expect(
      within(list).getByRole("img", { name: "Reported profile photo" })
    ).toHaveAttribute("src", photo);
    expect(screen.getByRole("link", { name: "Open profile" })).toHaveAttribute(
      "href",
      "/user/u9"
    );
  });

  it("removes both once confirmed, and keeps the report to act on", async () => {
    h.list.mockResolvedValue(answer([withPhoto()]));
    h.removeIdentity.mockResolvedValue({
      data: { ok: true, removed: true, finished: true },
    });
    renderPage();
    expect(await screen.findByText("Dana")).toBeInTheDocument();
    expect(screen.queryByText(UNFINISHED)).toBeNull();
    fireEvent.click(removeButton());
    expect(h.removeIdentity).not.toHaveBeenCalled();
    await confirmRemove();
    expect(h.removeIdentity).toHaveBeenCalledWith({
      uid: "u9",
      reportId: "r-user",
    });
    expect(screen.queryByText("Dana")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    // Nothing is left to remove, and the person can still be restricted.
    expect(
      screen.queryByRole("button", { name: "Remove photo and name" })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Restrict user/ })
    ).toBeInTheDocument();
    expect(h.resolve).not.toHaveBeenCalled();
  });

  it("says older posts are left and keeps the button when the server ran out of time", async () => {
    h.list.mockResolvedValue(answer([withPhoto()]));
    h.removeIdentity.mockResolvedValueOnce({
      data: { ok: true, removed: true, finished: false },
    });
    renderPage();
    expect(await screen.findByText("Dana")).toBeInTheDocument();
    fireEvent.click(removeButton());
    await confirmRemove();
    // The profile is empty, and the page does not call it done.
    expect(screen.queryByText("Dana")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    expect(vi.mocked(toast.error).mock.calls[0][0]).toMatch(/not from all/);
    expect(screen.getByText(UNFINISHED)).toBeInTheDocument();

    h.removeIdentity.mockResolvedValueOnce({
      data: { ok: true, removed: true, finished: true },
    });
    fireEvent.click(removeButton());
    await confirmRemove();
    expect(h.removeIdentity).toHaveBeenCalledTimes(2);
    expect(toast.success).toHaveBeenCalledOnce();
    expect(screen.queryByText(UNFINISHED)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Remove photo and name" })
    ).toBeNull();
  });

  it("offers it on an empty profile whose last removal stopped part way", async () => {
    const empty = { uid: "u9", displayName: null, photos: [] };
    h.list.mockResolvedValue(
      answer([
        { ...withPhoto(), target: empty, identityUnfinished: true },
        {
          ...withPhoto(),
          reportId: "r-done",
          target: empty,
          identityUnfinished: false,
        },
      ])
    );
    renderPage();
    expect(await screen.findByText(UNFINISHED)).toBeInTheDocument();
    // On the first of the two, and not on the one that is finished.
    expect(
      screen.getAllByRole("button", { name: "Remove photo and name" })
    ).toHaveLength(1);
  });

  it.each([
    ["the call fails", null],
    ["there was no profile to change", { data: { ok: true, removed: false } }],
  ])("keeps the card as it was when %s", async (_why, reply) => {
    h.list.mockResolvedValue(answer([withPhoto()]));
    if (reply) h.removeIdentity.mockResolvedValue(reply);
    else h.removeIdentity.mockRejectedValue(new Error("unavailable"));
    renderPage();
    expect(await screen.findByText("Dana")).toBeInTheDocument();
    fireEvent.click(removeButton());
    await confirmRemove();
    expect(screen.getByText("Dana")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("offers it on a profile alone", async () => {
    h.list.mockResolvedValue(
      answer([report("r1", "First caption"), spaceCommentReport()])
    );
    renderPage();
    expect(await screen.findByText("First caption")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove photo and name" })
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "Open profile" })).toBeNull();
  });
});

function segmentReport() {
  return {
    reportId: "r-seg",
    reporterId: "reporter",
    targetType: "segment",
    targetId: "hill",
    targetUid: "maker",
    targetActionable: true,
    targetHideable: true,
    reportedTargetType: "segment",
    reportedTargetId: "hill",
    reason: "inappropriate",
    category: "inappropriate",
    subReason: "Child safety",
    details: null,
    createdAt: 1,
    target: {
      authorId: "maker",
      authorName: "Mo",
      name: "Common hill",
      segmentId: "hill",
    },
  };
}

describe("AdminModeration — a reported segment", () => {
  beforeEach(() => h.resolve.mockReset());

  it("shows its name, its maker, the reporter's reason and a link to its page", async () => {
    h.list.mockResolvedValue(answer([segmentReport()]));
    renderPage();

    expect(await screen.findByText("Common hill")).toBeInTheDocument();
    expect(
      screen.getByText("Segment · Inappropriate content: Child safety")
    ).toBeInTheDocument();
    expect(screen.getByText(/Made by Mo/)).toHaveTextContent(
      "Made by Mo maker"
    );
    expect(screen.getByRole("link", { name: "Open segment" })).toHaveAttribute(
      "href",
      "/segment/hill"
    );
  });

  it("removes it with the content action, and says what that takes", async () => {
    h.list.mockResolvedValue(answer([segmentReport()]));
    h.resolve.mockResolvedValue({ data: { ok: true } });
    renderPage();

    await screen.findByText("Common hill");
    expect(screen.queryByRole("button", { name: "Hide content" })).toBeNull();
    expect(
      screen.getByText(/deletes it for everyone, with every time anyone has/)
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove segment" }));
    });
    expect(h.resolve).toHaveBeenCalledWith({
      reportId: "r-seg",
      hideActivity: true,
      restrictUser: false,
    });
    expect(screen.queryByText("Common hill")).toBeNull();
  });

  it("restricts its maker", async () => {
    h.list.mockResolvedValue(answer([segmentReport()]));
    h.resolve.mockResolvedValue({ data: { ok: true } });
    renderPage();

    await screen.findByText("Common hill");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Restrict user/ }));
    });
    expect(h.resolve).toHaveBeenCalledWith({
      reportId: "r-seg",
      hideActivity: false,
      restrictUser: true,
    });
  });

  it("names a report from a server without the category by its reason", async () => {
    const legacy = segmentReport() as Record<string, unknown>;
    delete legacy.category;
    delete legacy.subReason;
    h.list.mockResolvedValue(answer([legacy]));
    renderPage();

    await screen.findByText("Common hill");
    expect(screen.getByText("Segment · Inappropriate")).toBeInTheDocument();
  });
});

describe("AdminModeration — restricted accounts (S4e)", () => {
  beforeEach(() => {
    h.list.mockResolvedValue(answer([]));
    h.lift.mockReset();
    h.resolve.mockReset();
  });

  const sam = {
    uid: "sam-uid",
    displayName: "Sam",
    hasPhoto: true,
    identityUnfinished: false,
    restrictedAt: null,
    lastActionedReport: "r1",
  };

  it("lists the restricted accounts, and lifts one after a confirm", async () => {
    h.restricted.mockResolvedValue({ data: { restricted: [sam] } });
    h.lift.mockResolvedValue({ data: { ok: true, lifted: true } });
    renderPage();

    expect(await screen.findByText("Sam")).toBeInTheDocument();
    expect(screen.getByText("sam-uid")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Lift the restriction on Sam" })
    );
    // Nothing is lifted until the confirm.
    expect(h.lift).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Lift" }));
    });
    expect(h.lift).toHaveBeenCalledWith({ uid: "sam-uid" });
    expect(screen.queryByText("Sam")).toBeNull();
    expect(screen.getByText("No account is restricted.")).toBeInTheDocument();
  });

  it("keeps the account listed when the lift fails", async () => {
    h.restricted.mockResolvedValue({ data: { restricted: [sam] } });
    h.lift.mockRejectedValue(new Error("permission-denied"));
    renderPage();

    expect(await screen.findByText("Sam")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Lift the restriction on Sam" })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Lift" }));
    });
    expect(screen.getByText("Sam")).toBeInTheDocument();
  });

  it("opens a restricted account's profile, and takes its photo and name down", async () => {
    h.removeIdentity.mockReset();
    h.removeIdentity.mockResolvedValue({
      data: { ok: true, removed: true, finished: true },
    });
    h.restricted.mockResolvedValue({ data: { restricted: [sam] } });
    renderPage();
    expect(
      await screen.findByRole("link", { name: "Open profile" })
    ).toHaveAttribute("href", "/user/sam-uid");
    fireEvent.click(
      screen.getByRole("button", { name: "Remove photo and name from Sam" })
    );
    expect(h.removeIdentity).not.toHaveBeenCalled();
    await confirmRemove();
    // Its report is settled, so none is named.
    expect(h.removeIdentity).toHaveBeenCalledWith({ uid: "sam-uid" });
    expect(screen.queryByText("Sam")).toBeNull();
    // Still restricted, with nothing left to take down.
    expect(screen.getByText("sam-uid")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Remove photo and name/ })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Lift the restriction/ })
    ).toBeInTheDocument();
  });

  it.each([
    ["a photo alone", { displayName: null }, 1],
    ["a name alone", { hasPhoto: false }, 1],
    [
      "a removal part way",
      { displayName: null, hasPhoto: false, identityUnfinished: true },
      1,
    ],
    ["neither", { displayName: null, hasPhoto: false }, 0],
  ])("offers it for %s", async (_what, fields, buttons) => {
    h.restricted.mockResolvedValue({
      data: { restricted: [{ ...sam, ...fields }] },
    });
    renderPage();
    expect(await screen.findByText("sam-uid")).toBeInTheDocument();
    expect(
      screen.queryAllByRole("button", { name: /^Remove photo and name/ })
    ).toHaveLength(buttons);
    expect(screen.queryAllByText(UNFINISHED)).toHaveLength(
      "identityUnfinished" in fields ? 1 : 0
    );
  });

  it("reads the list again after Restrict user, so the account shows", async () => {
    h.list.mockResolvedValue(answer([profileReport()]));
    h.resolve.mockResolvedValue({ data: { ok: true } });
    renderPage();

    expect(await screen.findByText("Dana")).toBeInTheDocument();
    expect(h.restricted).toHaveBeenCalledTimes(1);
    h.restricted.mockResolvedValue({
      data: {
        restricted: [{ ...sam, uid: "u9", displayName: "Dana R." }],
      },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Restrict user/ }));
    });
    expect(h.resolve).toHaveBeenCalledWith({
      reportId: "r-user",
      hideActivity: false,
      restrictUser: true,
    });
    expect(h.restricted).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("Dana R.")).toBeInTheDocument();
  });
});
