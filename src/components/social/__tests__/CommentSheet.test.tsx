import { vi, expect, it, describe, afterEach, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import CommentSheet from "@/components/social/CommentSheet";
import { clearThread } from "@/lib/commentDrafts";
import { OBJECTIONABLE_COMMENT_MESSAGE } from "@/lib/profanityFilter";

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "me", emailVerified: true },
    profile: { displayName: "Me" },
  }),
  useUid: () => "me",
}));
vi.mock("@/hooks/useEmailVerificationGate", () => ({
  useEmailVerificationGate: () => ({
    needsVerification: false,
    recheck: vi.fn(),
  }),
}));
/* The sheet's chrome (vaul) is not what this file is about: render the
   body whenever the sheet is open. */
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({
    open,
    title,
    children,
  }: {
    open: boolean;
    title: string;
    children: ReactNode;
  }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
      </div>
    ) : null,
}));
vi.mock("@/components/social/BlockAwareAvatar", () => ({
  default: () => null,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const restriction = vi.hoisted(() => ({ isRestricted: false, loading: false }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => restriction,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

/* The block list: a set the test seeds, and an addBlocked that adds to it
   the way the real hook's cache does. */
const B = vi.hoisted(() => ({
  blocked: new Set<string>(),
  addBlocked: vi.fn(),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({
    blocked: B.blocked,
    ready: true,
    addBlocked: B.addBlocked,
    removeBlocked: vi.fn(),
  }),
}));

type Result = { comments: unknown[]; lastDoc?: unknown; hasMore: boolean };
const H = vi.hoisted(() => ({
  reads: [] as {
    resolve: (r: Result) => void;
    reject: (e: unknown) => void;
  }[],
  addComment: vi.fn(),
  deleteComment: vi.fn(),
  toggleCommentReaction: vi.fn(),
  reportContent: vi.fn(),
  blockUser: vi.fn(),
}));
vi.mock("@/lib/socialApi", () => ({
  getComments: () =>
    new Promise<Result>((resolve, reject) => {
      H.reads.push({ resolve, reject });
    }),
  addComment: H.addComment,
  readActivityComment: vi.fn(async () => null),
  deleteComment: H.deleteComment,
  toggleCommentReaction: H.toggleCommentReaction,
  isPermissionDenied: (e: { code?: string }) => e?.code === "permission-denied",
  reportContent: H.reportContent,
  blockUser: H.blockUser,
}));

import { toast } from "@/lib/toast";

afterEach(() => {
  cleanup();
  // A draft survives closing the sheet within one visit. Each test is a
  // separate visit, including tests that deliberately leave a failed send.
  for (const id of ["post-1", "reply-post", "deleted-parent"])
    clearThread(JSON.stringify(["me", id]));
});
beforeEach(() => {
  H.reads = [];
  vi.clearAllMocks();
  restriction.isRestricted = false;
  B.blocked = new Set<string>();
  B.addBlocked.mockImplementation((uid: string) => B.blocked.add(uid));
  H.reportContent.mockResolvedValue({ hidden: false, blocked: false });
  H.blockUser.mockResolvedValue(undefined);
  H.deleteComment.mockResolvedValue(undefined);
});

function openSheet(commentCount = 3, activityAuthorId = "author") {
  return render(
    <CommentSheet
      activityId="post-1"
      activityAuthorId={activityAuthorId}
      open
      onOpenChange={vi.fn()}
      commentCount={commentCount}
    />
  );
}

it("reads as loading until the comments arrive, not as none", async () => {
  openSheet();
  expect(screen.getByLabelText("Loading comments")).toBeInTheDocument();
  expect(screen.queryByText("No comments yet")).toBeNull();

  await act(async () => {
    H.reads[0].resolve({
      comments: [{ id: "c1", authorName: "Priya", text: "Strong finish" }],
      hasMore: false,
    });
  });
  expect(screen.getByText("Strong finish")).toBeInTheDocument();
  expect(screen.queryByLabelText("Loading comments")).toBeNull();
});

it("says no comments only once the read has answered empty", async () => {
  openSheet(0);
  await act(async () => {
    H.reads[0].resolve({ comments: [], hasMore: false });
  });
  expect(screen.getByText("No comments yet")).toBeInTheDocument();
});

it("says a failed read failed, and Try again reads again", async () => {
  openSheet();
  await act(async () => {
    H.reads[0].reject(new Error("offline"));
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t load comments");
  expect(screen.queryByText("No comments yet")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(H.reads).toHaveLength(2);
  expect(screen.getByLabelText("Loading comments")).toBeInTheDocument();

  await act(async () => {
    H.reads[1].resolve({
      comments: [{ id: "c1", authorName: "Priya", text: "Strong finish" }],
      hasMore: false,
    });
  });
  expect(screen.getByText("Strong finish")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

const PRIYA = {
  id: "c1",
  authorId: "priya",
  authorName: "Priya",
  text: "Strong finish",
};
const MINE = { id: "c2", authorId: "me", authorName: "Me", text: "Thanks" };

it("keeps the reply and its id across failure and reopening, then counts once", async () => {
  H.addComment
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ commentId: "reply" });
  const count = vi.fn();
  const sheet = () =>
    render(
      <CommentSheet
        activityId="reply-post"
        open
        onOpenChange={vi.fn()}
        onCountChange={count}
      />
    );
  const first = sheet();
  await act(async () =>
    H.reads[0].resolve({ comments: [PRIYA], hasMore: false })
  );
  fireEvent.click(screen.getByRole("button", { name: "Reply to Priya" }));
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Good hills!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await screen.findByText("Reply didn’t send.", undefined, { timeout: 12000 });
  expect(count).not.toHaveBeenCalled();
  first.unmount();
  sheet();
  await act(async () =>
    H.reads[1].resolve({ comments: [PRIYA], hasMore: false })
  );
  expect(screen.getByRole("textbox")).toHaveValue("Good hills!");
  expect(screen.getByText("Replying to Priya")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(count).toHaveBeenCalledWith(1), {
    timeout: 12000,
  });
  // Under the comment it answers, with nothing read again.
  expect(screen.getByText("Good hills!")).toBeInTheDocument();
  expect(screen.getByText("Reply to Priya")).toBeInTheDocument();
  expect(H.reads).toHaveLength(2);
  expect(count).toHaveBeenCalledTimes(1);
  const request = H.addComment.mock.calls[0][6];
  expect(request).toMatchObject({
    parentCommentId: "c1",
    clientId: expect.any(String),
  });
  expect(H.addComment.mock.calls[1][6]).toEqual(request);
  expect(screen.getByRole("textbox")).toHaveValue("");
});

it("never converts a reply to a deleted comment into a new post", async () => {
  const sheet = () =>
    render(
      <CommentSheet activityId="deleted-parent" open onOpenChange={vi.fn()} />
    );
  const first = sheet();
  await act(async () =>
    H.reads[0].resolve({ comments: [PRIYA], hasMore: false })
  );
  fireEvent.click(screen.getByRole("button", { name: "Reply to Priya" }));
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Keep this text" },
  });
  first.unmount();
  sheet();
  await act(async () => H.reads[1].resolve({ comments: [], hasMore: false }));
  expect(screen.getByRole("textbox")).toHaveValue("Keep this text");
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  expect(H.addComment).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Discard reply" }));
  expect(screen.getByRole("textbox")).toHaveValue("");
});

async function openWith(comments: unknown[]) {
  openSheet();
  await act(async () => {
    H.reads[0].resolve({ comments, hasMore: false });
  });
}

describe("someone else's comment — Report and Block user", () => {
  it("offers its options; your own comment offers Delete instead", async () => {
    await openWith([PRIYA, MINE]);
    expect(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "More options for Me’s comment" })
    ).toBeNull();
    // Exactly one Delete: on your own comment, not on Priya's.
    expect(
      screen.getAllByRole("button", { name: "Delete comment" })
    ).toHaveLength(1);
  });

  it("files a report on the comment, in the sheet, then shows the list again", async () => {
    await openWith([PRIYA, MINE]);
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Report comment" }));

    expect(
      screen.getByRole("heading", { name: "Report comment" })
    ).toBeInTheDocument();
    // The form replaces the list and the composer.
    expect(screen.queryByText("Strong finish")).toBeNull();
    expect(screen.queryByLabelText("Add a comment")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Other" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    });

    expect(H.reportContent).toHaveBeenCalledTimes(1);
    expect(H.reportContent).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: "comment",
        targetId: "post-1:c1",
        category: "other",
      })
    );
    // The author's uid is the server's to resolve, never the client's.
    expect(H.reportContent.mock.calls[0][0]).not.toHaveProperty("targetUid");
    // Says it arrived where the form was, and Done brings the list back.
    expect(
      screen.getByRole("heading", { name: "Thanks. We got your report." })
    ).toBeInTheDocument();
    expect(screen.queryByText("Strong finish")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
  });

  it("blocks the author after a confirmation, and their comments go", async () => {
    await openWith([PRIYA, MINE]);
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Block user" }));
    expect(
      screen.getByRole("heading", { name: "Block Priya?" })
    ).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Block" }));
    });

    expect(H.blockUser).toHaveBeenCalledWith("me", "priya");
    expect(B.addBlocked).toHaveBeenCalledWith("priya");
    expect(toast.success).toHaveBeenCalledWith("Blocked Priya");
    expect(screen.queryByText("Strong finish")).toBeNull();
    expect(screen.getByText("Thanks")).toBeInTheDocument();
  });

  it("Cancel goes back to the list without blocking", async () => {
    await openWith([PRIYA]);
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Block user" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(H.blockUser).not.toHaveBeenCalled();
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
  });

  it("leaves out the comments of someone already blocked", async () => {
    B.blocked = new Set(["priya"]);
    await openWith([PRIYA, MINE]);
    // Anchored on a comment that does show, so the absence below is not
    // just a list that has not rendered.
    expect(screen.getByText("Thanks")).toBeInTheDocument();
    expect(screen.queryByText("Strong finish")).toBeNull();
  });
});

describe("your own comment — Delete", () => {
  it("asks in the sheet and deletes on one tap", async () => {
    await openWith([PRIYA, MINE]);
    fireEvent.click(screen.getByRole("button", { name: "Delete comment" }));
    expect(
      screen.getByRole("heading", { name: "Delete comment?" })
    ).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });

    expect(H.deleteComment).toHaveBeenCalledTimes(1);
    expect(H.deleteComment).toHaveBeenCalledWith("post-1", "c2");
    // The row animates out; it is there first, so this waits for it to go.
    await waitFor(() => expect(screen.queryByText("Thanks")).toBeNull());
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
  });
});

describe("the word filter", () => {
  it("refuses objectionable text before sending, with the server's sentence", async () => {
    await openWith([]);
    fireEvent.change(screen.getByLabelText("Add a comment"), {
      target: { value: "this hill sucks" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(toast.error).toHaveBeenCalledWith(OBJECTIONABLE_COMMENT_MESSAGE);
    expect(H.addComment).not.toHaveBeenCalled();
  });
});

/* jsdom lays nothing out, so the room is read off the classes. At 320 px
   and 200% text the time and the two reaction chips were wider than the
   comment's column and ran past the sheet; the row's control, sized in
   rem, doubled with the text and took the column's width. */
describe("a comment's row at large text", () => {
  it("wraps its time and reactions, and keeps its control at 44 px", async () => {
    openSheet();
    await act(async () => {
      H.reads[0].resolve({
        comments: [
          {
            id: "c1",
            authorId: "priya",
            authorName: "Priya",
            text: "Strong finish",
            reactions: { fire: ["sam"] },
          },
          { id: "c2", authorId: "me", authorName: "Me", text: "Thanks" },
        ],
        hasMore: false,
      });
    });
    const reaction = screen.getAllByRole("button", {
      name: "Add fire reaction",
    })[0];
    expect(reaction.parentElement).toHaveClass("flex-wrap");
    for (const name of ["Delete comment", "More options for Priya’s comment"]) {
      expect(screen.getByRole("button", { name })).toHaveClass("size-[44px]");
    }
    expect(screen.getByText("Strong finish").closest("p")).toHaveClass(
      "break-words"
    );
  });
});

describe("a restricted account (S4e)", () => {
  it("reads the thread but cannot comment, and is told why", async () => {
    restriction.isRestricted = true;
    await openWith([{ id: "c1", authorId: "priya", text: "Strong finish" }]);
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
    expect(screen.getByText("Your account is restricted")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Contact support" })
    ).toHaveAttribute("href", expect.stringMatching(/^mailto:support@/));
    expect(screen.getByLabelText("Add a comment")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("says so when a reaction fails to save, and puts it back", async () => {
    H.toggleCommentReaction.mockRejectedValue(
      Object.assign(new Error("unavailable"), { code: "functions/unavailable" })
    );
    await openWith([
      { id: "c1", authorId: "priya", text: "Strong finish", reactions: {} },
    ]);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Add fire reaction" })
      );
    });
    expect(H.toggleCommentReaction).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t update your reaction. Try again."
    );
    expect(
      screen.getByRole("button", { name: "Add fire reaction" })
    ).toBeInTheDocument();
  });

  it("cannot add a reaction, but can take one back", async () => {
    restriction.isRestricted = true;
    H.toggleCommentReaction.mockResolvedValue({ reacted: false, count: 0 });
    await openWith([
      {
        id: "c1",
        authorId: "priya",
        text: "Strong finish",
        reactions: { muscle: ["me"] },
      },
    ]);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Add fire reaction" })
      );
    });
    expect(H.toggleCommentReaction).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      "Your account is restricted, so you can’t do this for now.",
      expect.anything()
    );

    await act(async () => {
      fireEvent.click(
        // Yours: the count leads the name, pressed says it is yours.
        screen.getByRole("button", {
          name: "1 strong reaction, remove yours",
          pressed: true,
        })
      );
    });
    expect(H.toggleCommentReaction).toHaveBeenCalledWith(
      "post-1",
      "c1",
      "muscle",
      false
    );
  });

  it("says so when the server refuses a comment for a restriction", async () => {
    // Restricted after the sheet opened: the server's refusal is the
    // first the app hears of it.
    H.addComment.mockRejectedValue(
      Object.assign(new Error("restricted"), {
        code: "functions/permission-denied",
        details: { reason: "account-restricted" },
      })
    );
    await openWith([]);
    fireEvent.change(screen.getByLabelText("Add a comment"), {
      target: { value: "Nice one" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(toast.error).toHaveBeenCalledWith(
      "Your account is restricted, so you can’t do this for now.",
      expect.anything()
    );
  });
});

describe("a comment just sent", () => {
  const send = async (text: string) => {
    fireEvent.change(screen.getByLabelText("Add a comment"), {
      target: { value: text },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };
  const bodies = () =>
    screen
      .getAllByText(/^(Strong finish|Nice one|Thanks)$/)
      .map((el) => el.textContent);

  it("shows as soon as it has landed, newest first, with nothing read again", async () => {
    H.addComment.mockResolvedValue({ commentId: "c-new" });
    await openWith([PRIYA]);
    await send("Nice one");
    expect(bodies()).toEqual(["Nice one", "Strong finish"]);
    expect(H.reads).toHaveLength(1);
    expect(screen.getByLabelText("Add a comment")).toHaveValue("");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("is listed once when a lost answer had already posted it", async () => {
    // Read since the first send landed, it is on the list already.
    H.addComment.mockResolvedValue({ commentId: "c2", alreadyPosted: true });
    await openWith([MINE, PRIYA]);
    await send("Thanks");
    expect(bodies()).toEqual(["Thanks", "Strong finish"]);
  });

  it("is listed once when the comments are read again", async () => {
    H.addComment.mockResolvedValue({ commentId: "c2" });
    const { rerender } = openSheet();
    await act(async () => H.reads[0].resolve({ comments: [], hasMore: false }));
    await send("Thanks");
    const sheet = (open: boolean) => (
      <CommentSheet
        activityId="post-1"
        activityAuthorId="author"
        open={open}
        onOpenChange={vi.fn()}
        commentCount={3}
      />
    );
    rerender(sheet(false));
    rerender(sheet(true));
    await act(async () =>
      H.reads[1].resolve({ comments: [MINE, PRIYA], hasMore: false })
    );
    expect(bodies()).toEqual(["Thanks", "Strong finish"]);
  });

  it("keeps the comments paged in, and pages on from where it was", async () => {
    H.addComment.mockResolvedValue({ commentId: "c-new" });
    openSheet();
    await act(async () =>
      H.reads[0].resolve({ comments: [PRIYA], lastDoc: {}, hasMore: true })
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Load more comments" })
      );
    });
    await send("Nice one");
    // The page asked for before the send answers after it.
    await act(async () =>
      H.reads[1].resolve({ comments: [MINE], hasMore: false })
    );
    expect(bodies()).toEqual(["Nice one", "Strong finish", "Thanks"]);
    expect(H.reads).toHaveLength(2);
  });

  it("brings the rest with it when none had loaded", async () => {
    H.addComment.mockResolvedValue({ commentId: "c2" });
    openSheet();
    await act(async () => H.reads[0].reject(new Error("offline")));
    await send("Thanks");
    // Alone, it would read as the only comment on the post.
    expect(screen.queryByText("Thanks")).toBeNull();
    await act(async () =>
      H.reads[1].resolve({ comments: [MINE, PRIYA], hasMore: false })
    );
    expect(bodies()).toEqual(["Thanks", "Strong finish"]);
  });
});

/* The server keeps what was asked for: `reacted` is the state wanted. A
   request that only turned it the other way took the reaction back when it
   was made again after a lost answer. */
describe("a reaction whose answer was lost", () => {
  it("is asked for again, not taken back", async () => {
    const lost = Object.assign(new Error("deadline"), {
      code: "functions/deadline-exceeded",
    });
    H.toggleCommentReaction
      .mockRejectedValueOnce(lost)
      .mockResolvedValue({ reacted: true, count: 1 });
    await openWith([{ ...PRIYA, reactions: {} }]);
    const tap = (name: string) =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name }));
      });
    await tap("Add fire reaction");
    await tap("Add fire reaction");
    expect(H.toggleCommentReaction.mock.calls).toEqual([
      ["post-1", "c1", "fire", true],
      ["post-1", "c1", "fire", true],
    ]);
    await tap("1 fire reaction, remove yours");
    expect(H.toggleCommentReaction).toHaveBeenLastCalledWith(
      "post-1",
      "c1",
      "fire",
      false
    );
  });
});

describe("a comment on your own post", () => {
  const optionsForPriya = () =>
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    );

  it("can be deleted from its options, whoever wrote it", async () => {
    openSheet(3, "me");
    await act(async () =>
      H.reads[0].resolve({ comments: [PRIYA], hasMore: false })
    );
    optionsForPriya();
    fireEvent.click(screen.getByRole("button", { name: "Delete comment" }));
    expect(
      screen.getByText(/It comes off your post for everyone\./)
    ).toBeInTheDocument();
    expect(H.deleteComment).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });
    expect(H.deleteComment).toHaveBeenCalledWith("post-1", "c1");
    await waitFor(() => expect(screen.queryByText("Strong finish")).toBeNull());
  });

  it("cannot be deleted from someone else’s post", async () => {
    openSheet();
    await act(async () =>
      H.reads[0].resolve({ comments: [PRIYA], hasMore: false })
    );
    optionsForPriya();
    expect(
      screen.getByRole("button", { name: "Report comment" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete comment" })).toBeNull();
  });
});
