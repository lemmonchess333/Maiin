/**
 * AdminModeration's queue read: on mount for an admin, on Refresh, and
 * when the callable fails. And its restricted accounts, each with Lift
 * (S4e), what is hidden and can be put back, and the way back from it.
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
import { deleteDoc, doc } from "firebase/firestore";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const h = vi.hoisted(() => ({
  uid: "admin-1" as string | null,
  list: vi.fn(),
  resolve: vi.fn(),
  restricted: vi.fn(),
  lift: vi.fn(),
  removeIdentity: vi.fn(),
  hidden: vi.fn(),
  decide: vi.fn(),
  moderators: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useUid: () => h.uid }));
vi.mock("@/lib/adminAuth", () => ({
  isAdminUid: (uid: string | null) => uid === "admin-1",
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ functions: {}, db: {} }));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ blocked: new Set() }),
}));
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
      listHiddenContent: h.hidden,
      decideHiddenContent: h.decide,
      listModerators: h.moderators,
    })[name] ?? vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "@/lib/toast";
import AdminModeration from "../AdminModeration";
import { mediaServer } from "@/test/activityMedia";
import { db } from "@/lib/firebase";
import {
  delayListeners,
  flushSnapshots,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";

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
  resetFirestore();
  h.moderators.mockReset();
  h.moderators.mockResolvedValue({ data: { moderators: [] } });
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  h.list.mockReset();
  h.restricted.mockReset();
  h.restricted.mockResolvedValue({ data: { restricted: [] } });
  h.decide.mockReset();
  h.hidden.mockReset();
  h.hidden.mockResolvedValue({ data: { hidden: [] } });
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

describe("AdminModeration — who it is for", () => {
  const RECORD = "users/mod-1/_engine/moderator";
  const asModerator = () => {
    h.uid = "mod-1";
    seedFirestore({ [RECORD]: { role: "moderator" } });
  };
  beforeEach(() => h.list.mockResolvedValue(answer([])));

  it("gives a moderator all of it but who the moderators are", async () => {
    asModerator();
    renderPage();
    expect(await screen.findByText("All clear.")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Restricted accounts" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Moderators" })).toBeNull();
    expect(h.moderators).not.toHaveBeenCalled();
  });

  it("gives the owner the moderators too, at the end", async () => {
    renderPage();
    expect(
      (await screen.findAllByRole("heading", { level: 2 })).at(-1)
    ).toHaveTextContent("Moderators");
    await act(async () => {});
    expect(h.moderators).toHaveBeenCalledTimes(1);
    // Refresh reads them again.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    });
    expect(h.moderators).toHaveBeenCalledTimes(2);
  });

  it("tells a moderator removed with it open that they are one no longer", async () => {
    asModerator();
    h.list.mockResolvedValue(answer([report("r1", "First caption")]));
    renderPage();
    expect(await screen.findByText("First caption")).toBeInTheDocument();

    await act(() => deleteDoc(doc(db, RECORD)));
    await flushSnapshots();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "You’re no longer a moderator"
    );
    expect(screen.queryByText("First caption")).toBeNull();
  });

  it("asks nothing for anyone else", async () => {
    h.uid = "someone";
    delayListeners();
    renderPage();
    expect(screen.getByText("Checking your account…")).toBeInTheDocument();
    expect(
      await screen.findByText("This page is for Tropos moderators only.")
    ).toBeInTheDocument();
    for (const read of [h.list, h.restricted, h.hidden, h.moderators])
      expect(read).not.toHaveBeenCalled();
  });

  it("says when it couldn't check, and not that they are no moderator", async () => {
    h.uid = "mod-1";
    setSnapshotMetadata(RECORD, { fromCache: true });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "your account couldn’t be checked"
    );
  });

  it("offers Dismiss alone on a report about the owner", async () => {
    asModerator();
    h.list.mockResolvedValue(
      answer([
        {
          ...report("r1", ""),
          targetType: "user",
          target: { displayName: "Sam", photos: [] },
          targetOwner: true,
          targetHideable: false,
        },
      ])
    );
    renderPage();
    expect(await screen.findByText(/^This is the owner’s/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeEnabled();
    for (const name of [/^Restrict user/, /^Hide/, /^Remove photo/])
      expect(screen.queryByRole("button", { name })).toBeNull();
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

describe("something changed since it was reported", () => {
  it("shows what a Space post says now and what it said then", async () => {
    h.list.mockResolvedValue(
      answer([
        {
          ...report("r1", ""),
          targetType: "space_post",
          targetId: "runners:p1",
          reportedTargetType: "space_post",
          reportedTargetId: "runners:p1",
          target: { authorId: "poster", body: "Lovely run", photos: [] },
          reportedWords: { title: null, body: "Rude words" },
        },
      ])
    );
    renderPage();
    expect(await screen.findByText("Lovely run")).toBeInTheDocument();
    expect(
      screen.getByText("When it was reported").nextElementSibling
    ).toHaveTextContent("Rude words");
  });

  it("says how many photos it had, when some are gone", async () => {
    h.list.mockResolvedValue(
      answer([
        { ...report("r1", "One photo short"), reportedPhotos: 2 },
        { ...report("r2", "Never had one"), reportedPhotos: 0 },
      ])
    );
    renderPage();
    expect(await screen.findByText("One photo short")).toBeInTheDocument();
    expect(screen.getAllByText(/^It had/)).toHaveLength(1);
    expect(
      screen.getByText("It had 2 photos when it was reported.")
    ).toBeInTheDocument();
  });
});

describe("AdminModeration — how long a report has waited", () => {
  const HOUR = 3_600_000;
  const waitedFor = (reportId: string, hours: number) => ({
    ...report(reportId, `Waited ${hours}`),
    createdAt: Date.now() - hours * HOUR,
  });

  it("says each report's age, and marks one past the day it was promised in", async () => {
    h.list.mockResolvedValue(answer([waitedFor("r1", 50), waitedFor("r2", 5)]));
    renderPage();
    expect(await screen.findByText(/2d ago/)).toHaveTextContent(
      "Over 24 hours"
    );
    expect(screen.getByText(/5h ago/)).not.toHaveTextContent("Over 24 hours");
  });

  it("says how many more are waiting than it shows", async () => {
    h.list.mockResolvedValue({
      data: { reports: [waitedFor("r1", 1)], waiting: 62 },
    });
    h.resolve.mockResolvedValue({ data: { ok: true } });
    renderPage();
    const line = await screen.findByText(/^Showing/);
    expect(line).toHaveTextContent("Showing 1 of 62 reports");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    });
    expect(line).toHaveTextContent("Showing 0 of 61 reports");
    // Nothing on the page, and it is not all clear.
    expect(screen.queryByText("All clear.")).toBeNull();
  });
});

describe("AdminModeration — what is hidden, and Put back", () => {
  const HELD = {
    id: "filter-1",
    targetType: "activity",
    targetId: "a1",
    targetUid: "writer",
    target: { caption: "Refused words", authorName: "Sam" },
    by: "filter",
    refused: ["Refused words here"],
    hiddenAt: Date.now() - 3 * 3_600_000,
    expiresAt: Date.now() + 29 * 86_400_000,
    photo: null,
    needsLift: false,
  };
  const HIDDEN = {
    ...HELD,
    id: "r9",
    targetType: "comment",
    targetId: "a1:c1",
    target: { text: "Hidden words", authorName: "Mo" },
    by: "admin",
    refused: [],
  };
  const show = (...hidden: unknown[]) => {
    h.list.mockResolvedValue(answer([]));
    h.hidden.mockResolvedValue({ data: { hidden } });
    renderPage();
  };
  const section = (name: string) => screen.findByRole("region", { name });
  const held = () => section("Held by the word filter");
  const hidden = () => section("Hidden in the last 30 days");
  const press = (name: string, within_ = document.body) =>
    act(async () => {
      fireEvent.click(within(within_).getByRole("button", { name }));
    });
  const confirmPutBack = async () =>
    press("Put back", await screen.findByRole("alertdialog"));

  it("keeps the filter's posts apart from a moderator's decisions", async () => {
    show(HELD, HIDDEN);
    expect(await held()).toHaveTextContent("Refused words");
    expect(await held()).toHaveTextContent("Held 3h ago");
    expect(await held()).not.toHaveTextContent("Hidden words");
    expect(await hidden()).toHaveTextContent("Hidden words");
    // Keep hidden is an answer to the filter, not to oneself.
    expect(screen.getAllByRole("button", { name: "Keep hidden" })).toHaveLength(
      1
    );
  });

  it("puts one back after a question, and takes it off the list", async () => {
    show(HIDDEN);
    h.decide.mockResolvedValue({ data: { ok: true } });
    await hidden();
    await press("Put back");
    expect(h.decide).not.toHaveBeenCalled();
    await confirmPutBack();
    expect(h.decide).toHaveBeenCalledWith({ id: "r9", decision: "put-back" });
    expect(await hidden()).toHaveTextContent("Nothing is hidden.");
  });

  it("agrees with the filter in one press, and the post can still go back", async () => {
    show(HELD);
    h.decide.mockResolvedValue({ data: { ok: true } });
    await held();
    h.hidden.mockResolvedValue({
      data: { hidden: [{ ...HELD, by: "admin" }] },
    });
    await press("Keep hidden");
    expect(h.decide).toHaveBeenCalledWith({
      id: "filter-1",
      decision: "keep-hidden",
    });
    expect(await held()).toHaveTextContent("The filter is holding nothing.");
    expect(
      within(await hidden()).getByRole("button", { name: "Put back" })
    ).toBeEnabled();
  });

  it("keeps the row and says why when the server refuses", async () => {
    show(HIDDEN);
    h.decide.mockRejectedValue(
      Object.assign(
        new Error("The account that wrote this has been deleted."),
        {
          code: "functions/failed-precondition",
        }
      )
    );
    await hidden();
    await press("Put back");
    await confirmPutBack();
    expect(toast.error).toHaveBeenCalledWith(
      "The account that wrote this has been deleted."
    );
    expect(await hidden()).toHaveTextContent("Hidden words");
  });

  it("does not offer to put back what a restricted account never had up", async () => {
    show({ ...HELD, needsLift: true });
    await held();
    expect(screen.getByRole("button", { name: "Put back" })).toBeDisabled();
    expect(screen.getByText(/Lift the restriction/)).toBeInTheDocument();
  });

  it.each([
    ["kept", "It has a photo, which goes back with it."],
    ["deleted", "Its photo was deleted and won’t go back."],
  ])("says what becomes of a photo that was %s", async (photo, line) => {
    show({ ...HIDDEN, targetType: "space_post", photo });
    expect(await hidden()).toHaveTextContent(line);
  });

  it("reads the list again once something in the queue is hidden", async () => {
    h.list.mockResolvedValue(answer([spaceCommentReport()]));
    h.resolve.mockResolvedValue({ data: { ok: true } });
    renderPage();
    expect(await hidden()).toHaveTextContent("Nothing is hidden.");
    h.hidden.mockResolvedValue({ data: { hidden: [HIDDEN] } });
    await press("Hide content");
    expect(await hidden()).toHaveTextContent("Hidden words");
  });
});

describe("AdminModeration — reported for child safety", () => {
  const WHAT_TO_DO =
    "Don’t download or share it. Report it to the National Crime Agency, and take it down here: it’s locked and kept for at least a year, not deleted.";
  const card = (more = {}) => ({
    ...report("r1", "Reported words"),
    targetHideable: true,
    category: "inappropriate",
    subReason: "Child safety",
    childSafety: true,
    ...more,
  });
  const KEPT = {
    id: "r7",
    targetType: "space_post",
    targetId: "runners:p1",
    targetUid: "writer",
    target: { title: "Kept words", body: null, authorName: "Sam" },
    by: "admin",
    refused: [],
    hiddenAt: Date.now() - 3 * 3_600_000,
    expiresAt: new Date(2028, 0, 30, 12).getTime(),
    photo: null,
    needsLift: false,
    kept: {
      pictures: 1,
      putBack: "owner",
      putBackAt: null,
      folder: "kept-reports/r7/",
    },
  };
  const locked = () =>
    screen.findByRole("region", { name: "Locked for child safety" });
  const show = (reports: unknown[], hidden: unknown[] = []) => {
    h.list.mockResolvedValue(answer(reports));
    h.hidden.mockResolvedValue({ data: { hidden } });
    renderPage();
  };
  const press = (name: string | RegExp, inside = document.body) =>
    act(async () => {
      fireEvent.click(within(inside).getByRole("button", { name }));
    });

  it("says what to do before the words, the photos and the buttons", async () => {
    show([card()]);
    const line = await screen.findByText(WHAT_TO_DO);
    for (const later of [
      screen.getByText("Reported words"),
      screen.getByRole("button", { name: "Dismiss" }),
    ])
      expect(
        line.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    expect(
      screen.getByText("Restrict user takes it down too.")
    ).toBeInTheDocument();
  });

  it("says so on a report filed as something else", async () => {
    show([card({ subReason: "Spam account" })]);
    expect(
      await screen.findByText(
        `Someone else reported this for child safety. ${WHAT_TO_DO}`
      )
    ).toBeInTheDocument();
  });

  it("says none of it on any other report", async () => {
    show([card({ subReason: "Spam account", childSafety: false })]);
    await screen.findByText("Reported words");
    expect(screen.queryByText(/National Crime Agency/)).toBeNull();
    expect(screen.queryByText(/takes it down too/)).toBeNull();
  });

  it.each([
    ["Hide content", "Taken down. It’s locked and kept for at least a year."],
    [
      /^Restrict user/,
      "User restricted, and this taken down. It’s locked and kept for at least a year.",
    ],
  ])("%s says it is locked, not that it can go back", async (name, said) => {
    show([card()]);
    h.resolve.mockResolvedValue({ data: { ok: true } });
    await screen.findByText("Reported words");
    await press(name);
    expect(toast.success).toHaveBeenCalledWith(said);
  });

  it("lists what is locked apart, until when, where, and with no picture", async () => {
    show([], [KEPT]);
    const section = await locked();
    expect(section).toHaveTextContent("Kept words");
    expect(section).toHaveTextContent("Taken down 3h ago");
    expect(section).toHaveTextContent("kept until 30 Jan 2028");
    expect(section).toHaveTextContent(
      "Its picture is locked, so nobody can open it in the app."
    );
    expect(section).toHaveTextContent("kept-reports/r7/");
    expect(within(section).queryByRole("img")).toBeNull();
    expect(
      screen.getByRole("region", { name: "Hidden in the last 30 days" })
    ).toHaveTextContent("Nothing is hidden.");
  });

  it("has no such part when nothing is locked", async () => {
    show([]);
    await screen.findByRole("region", { name: "Hidden in the last 30 days" });
    expect(
      screen.queryByRole("region", { name: "Locked for child safety" })
    ).toBeNull();
  });

  it("puts the words back, says the picture stays, and keeps the row", async () => {
    show([], [KEPT]);
    h.decide.mockResolvedValue({ data: { ok: true } });
    await press("Put back", await locked());
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent(
      "Its words go back where they were. Its pictures stay locked until 30 Jan 2028."
    );
    h.hidden.mockResolvedValue({
      data: {
        hidden: [
          {
            ...KEPT,
            kept: {
              ...KEPT.kept,
              putBack: null,
              putBackAt: new Date(2027, 2, 1, 12).getTime(),
            },
          },
        ],
      },
    });
    await press("Put back", question);
    expect(h.decide).toHaveBeenCalledWith({ id: "r7", decision: "put-back" });
    const section = await locked();
    expect(section).toHaveTextContent("Its words were put back on 1 Mar.");
    expect(within(section).queryByRole("button")).toBeNull();
  });

  it("offers a moderator no Put back, and says who can", async () => {
    const { folder: _, ...kept } = KEPT.kept;
    show([], [{ ...KEPT, kept }]);
    const section = await locked();
    expect(section).toHaveTextContent("Only the owner can put it back.");
    expect(within(section).queryByRole("button")).toBeNull();
  });

  it.each([
    [null, "Its pictures are being locked."],
    [4, "Its 4 pictures are locked, so nobody can open them in the app."],
  ])("with %s pictures locked", async (pictures, line) => {
    show([], [{ ...KEPT, kept: { ...KEPT.kept, pictures } }]);
    expect(await locked()).toHaveTextContent(line);
  });
});

/** What the page says, before anything is pressed, of whether the person it
 *  is about hears of it (lib/decisionNotices.js on the server). */
describe("AdminModeration — who is told", () => {
  const TOLD =
    "They are told if you act: what you did and why, never who reported it.";
  const card = (more = {}) => ({ ...profileReport(), ...more });
  const question = () => screen.findByRole("alertdialog");
  const press = (name: string | RegExp) =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
  const show = async ({
    reports = [] as unknown[],
    hidden = [] as unknown[],
    restricted = [] as unknown[],
  }) => {
    h.list.mockResolvedValue(answer(reports));
    h.hidden.mockResolvedValue({ data: { hidden } });
    h.restricted.mockResolvedValue({ data: { restricted } });
    renderPage();
    await screen.findByText("Restricted accounts");
  };

  it.each([
    [true, TOLD],
    [false, "They are not told if you act."],
  ])("on a report (%s)", async (writerTold, line) => {
    await show({
      reports: [
        card({
          writerTold,
          target: { uid: "u9", displayName: "Dana", photos: [] },
        }),
      ],
    });
    const said = await screen.findByText(line);
    const button = screen.getByRole("button", {
      name: "Remove photo and name",
    });
    expect(
      said.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    fireEvent.click(button);
    expect(await question()).toHaveTextContent(
      writerTold ? "They are told." : "They are not told."
    );
  });

  it.each([
    ["the owner’s own", { targetOwner: true }],
    ["nothing can be done about it", { targetActionable: false }],
  ])("not on a report when it is %s", async (_name, more) => {
    await show({ reports: [card({ writerTold: true, ...more })] });
    await screen.findByRole("button", { name: "Dismiss" });
    expect(screen.queryByText(/told if you act/)).toBeNull();
  });

  const row = (more = {}) => ({
    id: "r9",
    targetType: "comment",
    targetId: "a1:c1",
    targetUid: "writer",
    target: { text: "Hidden words", authorName: "Mo" },
    by: "admin",
    refused: [],
    hiddenAt: Date.now(),
    expiresAt: Date.now() + 86_400_000,
    photo: null,
    needsLift: false,
    ...more,
  });

  it.each([
    [true, "Its writer is told, and nobody else gets a notice."],
    [false, "Nobody gets a notice about it."],
  ])("before Put back (%s)", async (writerTold, line) => {
    await show({ hidden: [row({ writerTold })] });
    await screen.findByText("Hidden words");
    await press("Put back");
    expect(await question()).toHaveTextContent(line);
  });

  it.each([
    [true, "They are told if you keep it hidden."],
    [false, "They are not told if you keep it hidden."],
  ])("beside what the filter holds (%s)", async (writerTold, line) => {
    await show({ hidden: [row({ by: "filter", writerTold })] });
    expect(await screen.findByText(line)).toBeInTheDocument();
    await press("Put back");
    expect(await question()).toHaveTextContent(
      "Nobody gets a notice about it."
    );
  });

  it.each([true, false])("before Lift and Remove (%s)", async (told) => {
    await show({
      restricted: [
        {
          uid: "sam-uid",
          displayName: "Sam",
          hasPhoto: true,
          identityUnfinished: false,
          identityTold: told,
          restrictionTold: told,
          restrictedAt: null,
          lastActionedReport: "r1",
        },
      ],
    });
    const line = told ? "They are told." : "They are not told.";
    await press("Lift the restriction on Sam");
    expect(await question()).toHaveTextContent(line);
    await press("Cancel");
    await press("Remove photo and name from Sam");
    expect(await question()).toHaveTextContent(line);
  });
});

describe("AdminModeration — without a connection", () => {
  /** What the Firebase SDK rejects with when the request never left. */
  const offline = () =>
    Object.assign(new Error("internal"), { code: "functions/internal" });
  const LINE = "That didn’t go through. Check your connection and try again.";

  it("says so on each part, and Refresh reads them again", async () => {
    h.list.mockRejectedValue(offline());
    h.hidden.mockRejectedValue(offline());
    h.restricted.mockRejectedValue(offline());
    renderPage();
    const alerts = await screen.findAllByRole("alert");
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      LINE,
      LINE,
      LINE,
    ]);
    h.list.mockResolvedValue(answer([]));
    h.hidden.mockResolvedValue({ data: { hidden: [] } });
    h.restricted.mockResolvedValue({ data: { restricted: [] } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    });
    expect(screen.queryAllByRole("alert")).toEqual([]);
    expect(screen.getByText("Nothing is hidden.")).toBeInTheDocument();
    expect(screen.getByText("No account is restricted.")).toBeInTheDocument();
  });

  it("keeps the report when hiding it did not go through", async () => {
    h.list.mockResolvedValue(answer([spaceCommentReport()]));
    h.resolve.mockRejectedValue(offline());
    renderPage();
    expect(await screen.findByText("rude words")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Hide content" }));
    });
    expect(toast.error).toHaveBeenCalledWith(LINE);
    expect(screen.getByText("rude words")).toBeInTheDocument();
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

  it.each([
    ["space_post_comment", "Space comment"],
    ["activity", "activity"],
    ["segment", "segment"],
  ])("says when the reported %s is no longer up", async (targetType, noun) => {
    h.list.mockResolvedValue(
      answer([
        {
          ...spaceCommentReport(),
          targetType,
          targetRemoved: true,
          targetHideable: false,
          target: {
            text: "rude words",
            caption: "rude words",
            name: "rude words",
          },
        },
      ])
    );
    renderPage();
    expect(await screen.findByText("rude words")).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`^This ${noun} isn’t up any more\\.`))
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
      screen.getByText(/takes it away for everyone, with every time anyone has/)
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
