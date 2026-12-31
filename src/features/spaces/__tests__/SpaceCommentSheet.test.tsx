/**
 * Comments on a Space post: the sheet is the feed's (its title with the
 * card's count, its empty and failed states, its Send); someone else's
 * comment can be reported (as a `space_post_comment`, the id shape the
 * server validates) and its author blocked; a blocked author's comments are
 * left out; your own comment, and anyone's on your own post, is deleted
 * after a confirmation inside the sheet; the newest are listed first and
 * the ones before them come on a tap; and objectionable text is refused with the sentence the server
 * refuses it with.
 */
import { vi, expect, it, describe, afterEach, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
} from "@testing-library/react";
import type { ReactNode } from "react";
import SpaceCommentSheet from "../SpaceCommentSheet";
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
vi.mock("@/components/Avatar", () => ({ default: () => null }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const restriction = vi.hoisted(() => ({ isRestricted: false, loading: false }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => restriction,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const B = vi.hoisted(() => ({
  ready: true,
  blocked: new Set<string>(),
  addBlocked: vi.fn(),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({
    blocked: B.blocked,
    ready: B.ready,
    addBlocked: B.addBlocked,
    removeBlocked: vi.fn(),
  }),
}));

const H = vi.hoisted(() => ({
  getSpacePostComments: vi.fn(),
  addSpacePostComment: vi.fn(),
  deleteSpacePostComment: vi.fn(),
  reportContent: vi.fn(),
  blockUser: vi.fn(),
}));
vi.mock("@/lib/socialApi", () => H);

import { toast } from "@/lib/toast";

const PRIYA = {
  id: "c1",
  authorId: "priya",
  authorName: "Priya",
  text: "Strong finish",
  createdAt: null,
};
const MINE = {
  id: "c2",
  authorId: "me",
  authorName: "Me",
  text: "Thanks",
  createdAt: null,
};

/** An answer of the read: the comments oldest first, and where the ones
 *  before them start. */
const page = (comments: unknown[], earlier: unknown = null) => ({
  comments,
  earlier,
});

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  B.ready = true;
  B.blocked = new Set<string>();
  B.addBlocked.mockImplementation((uid: string) => B.blocked.add(uid));
  H.getSpacePostComments.mockResolvedValue(page([PRIYA, MINE]));
  H.reportContent.mockResolvedValue({ hidden: false, blocked: false });
  H.blockUser.mockResolvedValue(undefined);
  H.deleteSpacePostComment.mockResolvedValue(undefined);
});

async function openSheet(postAuthorId = "author") {
  const onCountChange = vi.fn();
  const sheet = () => (
    <SpaceCommentSheet
      spaceId="runners"
      postId="p1"
      postAuthorId={postAuthorId}
      open
      onOpenChange={vi.fn()}
      commentCount={2}
      onCountChange={onCountChange}
    />
  );
  let rerender!: (ui: ReactNode) => void;
  await act(async () => {
    ({ rerender } = render(sheet()));
  });
  return { onCountChange, redraw: () => act(async () => rerender(sheet())) };
}

describe("the sheet, as the feed's", () => {
  it("is titled with the count the post's card shows", async () => {
    await openSheet();
    expect(screen.getByRole("dialog", { name: "Comments (2)" })).toBeVisible();
  });

  it("says a post with no comments has none, as the feed does", async () => {
    H.getSpacePostComments.mockResolvedValue(page([]));
    await openSheet();
    expect(screen.getByText("No comments yet")).toBeInTheDocument();
    expect(
      screen.getByText("Be the first to leave a comment")
    ).toBeInTheDocument();
  });

  it("says a failed read failed, not that there are none, and reads again", async () => {
    H.getSpacePostComments.mockRejectedValueOnce(new Error("offline"));
    await openSheet();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load comments"
    );
    expect(screen.queryByText("No comments yet")).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(H.getSpacePostComments).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
  });
});

describe("a post with more comments than one read", () => {
  const EARLIER = {
    id: "c0",
    authorId: "sam",
    authorName: "Sam",
    text: "First",
    createdAt: null,
  };
  const more = () =>
    screen.getByRole("button", { name: "Show earlier comments" });
  const texts = () =>
    screen
      .getAllByText(/^(First|Strong finish|Thanks)$/)
      .map((el) => el.textContent);

  it("offers the earlier ones above, and lists them above on a tap", async () => {
    const cursor = { id: "c1" };
    H.getSpacePostComments
      .mockResolvedValueOnce(page([PRIYA, MINE], cursor))
      .mockResolvedValueOnce(page([EARLIER]));
    await openSheet();
    expect(texts()).toEqual(["Strong finish", "Thanks"]);
    expect(
      more().compareDocumentPosition(screen.getByText("Strong finish")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    await act(async () => fireEvent.click(more()));
    expect(H.getSpacePostComments).toHaveBeenLastCalledWith(
      "runners",
      "p1",
      cursor
    );
    expect(texts()).toEqual(["First", "Strong finish", "Thanks"]);
    expect(
      screen.queryByRole("button", { name: "Show earlier comments" })
    ).toBeNull();
  });

  it("offers none when the first read had them all", async () => {
    await openSheet();
    expect(
      screen.queryByRole("button", { name: "Show earlier comments" })
    ).toBeNull();
  });

  it("opens at its end, where the newest are, and a short one at its top", async () => {
    // Each row makes the list 40 px longer.
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(
      function (this: Element) {
        return this.querySelectorAll("[data-comment]").length * 40;
      }
    );
    const list = () =>
      screen.getByText("Thanks").closest("[data-comment]")!.parentElement!;
    H.getSpacePostComments.mockResolvedValueOnce(page([PRIYA, MINE], {}));
    // Until the blocks are known no comment is listed.
    B.ready = false;
    const { redraw } = await openSheet();
    expect(screen.queryByText("Thanks")).toBeNull();
    B.ready = true;
    await redraw();
    expect(list().scrollTop).toBe(80);
    // Once: it is the reader's to move from there.
    list().scrollTop = 7;
    await redraw();
    expect(list().scrollTop).toBe(7);

    cleanup();
    await openSheet();
    expect(list().scrollTop).toBe(0);
    vi.restoreAllMocks();
  });

  it("keeps the comment being read where it was as rows go in above it", async () => {
    H.getSpacePostComments
      .mockResolvedValueOnce(page([PRIYA, MINE], {}))
      .mockResolvedValueOnce(page([EARLIER]));
    await openSheet();
    const list = more().parentElement!;
    // Each row is 40 px tall, so one more above pushes Priya's down 40.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const rows = [...list.querySelectorAll("[data-comment]")];
        return { top: rows.indexOf(this) * 40 - list.scrollTop } as DOMRect;
      }
    );
    list.scrollTop = 12;
    await act(async () => fireEvent.click(more()));
    expect(list.scrollTop).toBe(52);
    vi.restoreAllMocks();
  });

  it("says it couldn’t load them, keeps the list and offers them again", async () => {
    H.getSpacePostComments
      .mockResolvedValueOnce(page([PRIYA], {}))
      .mockRejectedValueOnce(new Error("offline"));
    await openSheet();
    await act(async () => fireEvent.click(more()));
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t load earlier comments. Try again."
    );
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
    expect(more()).toBeEnabled();
  });

  it("does not say there are none when only a blocked person’s are read", async () => {
    B.blocked = new Set(["priya"]);
    H.getSpacePostComments.mockResolvedValue(page([PRIYA], {}));
    await openSheet();
    expect(screen.queryByText("No comments yet")).toBeNull();
    expect(more()).toBeInTheDocument();
  });
});

describe("a comment on your own post", () => {
  it("can be deleted from its options, whoever wrote it", async () => {
    const { onCountChange } = await openSheet("me");
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete comment" }));
    expect(
      screen.getByText(/It comes off your post for everyone\./)
    ).toBeInTheDocument();
    expect(H.deleteSpacePostComment).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });
    expect(H.deleteSpacePostComment).toHaveBeenCalledWith(
      "runners",
      "p1",
      "c1"
    );
    expect(onCountChange).toHaveBeenCalledWith(-1);
    expect(screen.queryByText("Strong finish")).toBeNull();
  });

  it("cannot be deleted from someone else’s post", async () => {
    await openSheet();
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    );
    expect(
      screen.getByRole("button", { name: "Report comment" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete comment" })).toBeNull();
  });
});

describe("someone else's comment", () => {
  it("is reported as a space_post_comment, space:post:comment", async () => {
    await openSheet();
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Report comment" }));
    expect(
      screen.getByRole("heading", { name: "Report comment" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Other" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    });

    expect(H.reportContent).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: "space_post_comment",
        targetId: "runners:p1:c1",
        category: "other",
      })
    );
    // Says it arrived where the form was, and Done brings the list back.
    expect(
      screen.getByRole("heading", { name: "Thanks. We got your report." })
    ).toBeInTheDocument();
    expect(screen.queryByText("Strong finish")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
  });

  it("can have its author blocked, and their comments go", async () => {
    await openSheet();
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Priya’s comment" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Block user" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Block" }));
    });

    expect(H.blockUser).toHaveBeenCalledWith("me", "priya");
    expect(B.addBlocked).toHaveBeenCalledWith("priya");
    expect(screen.getByText("Thanks")).toBeInTheDocument();
    expect(screen.queryByText("Strong finish")).toBeNull();
  });

  it("is left out when its author is already blocked", async () => {
    B.blocked = new Set(["priya"]);
    await openSheet();
    expect(screen.getByText("Thanks")).toBeInTheDocument();
    expect(screen.queryByText("Strong finish")).toBeNull();
  });
});

describe("your own comment", () => {
  it("has Delete, not Report, and deletes after one confirmation", async () => {
    const { onCountChange } = await openSheet();
    expect(
      screen.queryByRole("button", { name: "More options for Me’s comment" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete comment" }));
    expect(
      screen.getByRole("heading", { name: "Delete comment?" })
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });

    expect(H.deleteSpacePostComment).toHaveBeenCalledTimes(1);
    expect(H.deleteSpacePostComment).toHaveBeenCalledWith(
      "runners",
      "p1",
      "c2"
    );
    expect(onCountChange).toHaveBeenCalledWith(-1);
    expect(screen.queryByText("Thanks")).toBeNull();
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
  });
});

/* jsdom lays nothing out, so the room is read off the classes. At large
   text on a small phone a rem-sized control doubles with the text and
   takes the comment's width: at 320 px and 200% a comment's words ran
   past its column. */
describe("a comment's row at large text", () => {
  it("keeps each row's control at 44 px and lets a long word wrap", async () => {
    await openSheet();
    for (const name of ["Delete comment", "More options for Priya’s comment"]) {
      expect(screen.getByRole("button", { name })).toHaveClass("size-[44px]");
    }
    expect(screen.getByText("Strong finish")).toHaveClass("break-words");
  });
});

describe("the word filter", () => {
  it("refuses objectionable text before sending it", async () => {
    await openSheet();
    fireEvent.change(screen.getByPlaceholderText("Add a comment…"), {
      target: { value: "this hill sucks" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(toast.error).toHaveBeenCalledWith(OBJECTIONABLE_COMMENT_MESSAGE);
    expect(H.addSpacePostComment).not.toHaveBeenCalled();
  });

  it("shows the server's sentence when the callable refuses", async () => {
    const refusal =
      "Your display name contains objectionable language. Change it in Settings, then try again.";
    H.addSpacePostComment.mockRejectedValue(
      Object.assign(new Error(refusal), {
        code: "functions/failed-precondition",
      })
    );
    await openSheet();
    fireEvent.change(screen.getByPlaceholderText("Add a comment…"), {
      target: { value: "Nice one" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(H.addSpacePostComment).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      `Couldn’t post the comment. ${refusal}`
    );
  });
});

describe("a send whose answer was lost", () => {
  const send = async (text?: string) => {
    if (text !== undefined)
      fireEvent.change(screen.getByPlaceholderText("Add a comment…"), {
        target: { value: text },
      });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };
  const ids = () => H.addSpacePostComment.mock.calls.map((call) => call[5]);

  it("goes again as the same comment, and is listed once", async () => {
    const { onCountChange } = await openSheet();
    H.addSpacePostComment
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ commentId: "c9", alreadyPosted: true });
    await send("Nice one");
    await send();
    expect(ids()[0]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(ids()[1]).toBe(ids()[0]);
    expect(screen.getAllByText("Nice one")).toHaveLength(1);
    expect(onCountChange.mock.calls).toEqual([[1]]);
  });

  it("is a new comment when the words changed, or once one has gone", async () => {
    await openSheet();
    H.addSpacePostComment
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ commentId: "c9" })
      .mockResolvedValueOnce({ commentId: "c10" });
    await send("Nice one");
    await send("Nice one, Priya");
    await send("Nice one, Priya");
    expect(new Set(ids()).size).toBe(3);
  });
});

describe("a comment sent before the others have loaded", () => {
  const SENT = { ...MINE, id: "c9", text: "Nice one" };
  const send = async () => {
    fireEvent.change(screen.getByPlaceholderText("Add a comment…"), {
      target: { value: "Nice one" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };
  beforeEach(() => {
    H.addSpacePostComment.mockResolvedValue({ commentId: "c9" });
  });

  it("brings the ones that couldn't be read with it", async () => {
    // Alone in the list, it read as the only comment on the post.
    H.getSpacePostComments
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(page([PRIYA, MINE, SENT]));
    const { onCountChange } = await openSheet();
    await send();
    expect(H.getSpacePostComments).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
    expect(screen.getAllByText("Nice one")).toHaveLength(1);
    expect(screen.queryByText("Couldn’t load comments")).toBeNull();
    expect(onCountChange.mock.calls).toEqual([[1]]);
  });

  it("stays when the read it overtook answers without it", async () => {
    let first!: (value: unknown) => void;
    H.getSpacePostComments
      .mockImplementationOnce(() => new Promise((resolve) => (first = resolve)))
      .mockResolvedValue(page([PRIYA, MINE, SENT]));
    await openSheet();
    await send();
    await act(async () => first(page([PRIYA, MINE])));
    expect(screen.getAllByText("Nice one")).toHaveLength(1);
    expect(screen.getByText("Strong finish")).toBeInTheDocument();
  });
});

describe("SpaceCommentSheet — a restricted account (S4e)", () => {
  afterEach(() => {
    restriction.isRestricted = false;
  });

  it("shows the comments but holds a new one, and says why", async () => {
    restriction.isRestricted = true;
    await openSheet();
    expect(screen.getByText("Your account is restricted")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Add a comment…")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});
