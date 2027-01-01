/**
 * SpacePostCard — the author badge and the like toggle.
 *
 * The weekly coach posts are retired and pages drop them before they
 * reach this card (`isMemberFacing`), so the card has no coach variant.
 * The last block pins that filter, and pins the retired author id to the
 * value the server still checks: the old posts are in Firestore under
 * it, and a drifted id on either side would show them again or notify a
 * user who does not exist.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "viewer-1" } }),
  useUid: () => ({ user: { uid: "viewer-1" } }).user?.uid ?? null,
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ blocked: new Set(), addBlocked: vi.fn() }),
}));
vi.mock("@/lib/socialApi", () => ({ blockUser: vi.fn() }));
// The drawing left out; the numbers the card puts under it kept.
vi.mock("@/components/social/RouteScene", () => ({
  default: ({ footer }: { footer?: React.ReactNode }) => footer ?? null,
}));
vi.mock("@/components/social/MiniMuscleFigure", () => ({
  default: () => null,
  hasMuscleFigure: () => false,
}));
vi.mock("@/components/social/ReportModal", () => ({ default: () => null }));
// The sheet itself is SpacePostComposer.test.tsx.
const composer = vi.hoisted(() => ({
  props: null as null | {
    editing?: { onEdited: (now: { body: string; edited: boolean }) => void };
  },
}));
vi.mock("../SpacePostComposer", () => ({
  default: (props: NonNullable<typeof composer.props>) => {
    composer.props = props;
    return null;
  },
}));

import { createRequire } from "node:module";
import SpacePostCard from "../SpacePostCard";
import { COACH_AUTHOR_ID, isMemberFacing } from "../spaceTypes";
import type { SpacePostDoc } from "../spaceTypes";

const require = createRequire(import.meta.url);
const server = require("../../../../functions/lib/spacePostEngagement.js") as {
  COACH_AUTHOR_ID: string;
};

function makePost(overrides: Partial<SpacePostDoc> = {}): SpacePostDoc {
  return {
    authorId: "member-uid-28-chars-long-abcd",
    authorName: "Priya S.",
    body: "First 10K done this morning.",
    likeCount: 0,
    commentCount: 0,
    createdAt: { toDate: () => new Date() } as SpacePostDoc["createdAt"],
    ...overrides,
  };
}

function renderCard(post: SpacePostDoc) {
  return render(
    <SpacePostCard
      spaceId="runners"
      postId="p1"
      post={post}
      onRemoved={() => {}}
    />
  );
}

it("shows a duration-only run without blank distance or pace", () => {
  renderCard(makePost({ activity: { type: "run", duration: 3678 } }));
  expect(screen.getByText("1:01:18")).toBeVisible();
  expect(screen.queryByText("Avg pace")).toBeNull();
  expect(screen.queryByText("Distance")).toBeNull();
});
describe("SpacePostCard — author badge", () => {
  it("is an article headed by its author, a step under the heading it follows", () => {
    const view = renderCard(makePost());
    expect(screen.getByRole("article", { name: "Priya S." })).toContainElement(
      screen.getByRole("heading", { level: 2, name: "Priya S." })
    );
    view.unmount();
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost({ official: true, authorName: "Tropos Team" })}
        onRemoved={() => {}}
        headingLevel={3}
      />
    );
    expect(
      screen.getByRole("heading", { level: 3, name: "Tropos Team" })
    ).toBeInTheDocument();
  });

  it("marks an official post as Tropos Team", () => {
    renderCard(makePost({ official: true, authorName: "Ops" }));
    expect(screen.getByText("Tropos Team")).toBeInTheDocument();
  });

  it("says Pinned on the time line, leaving the name row to the name", () => {
    renderCard(
      makePost({ official: true, pinned: true, authorName: "Tropos Team" })
    );
    const line = screen.getByText(/ · Pinned$/);
    expect(line.textContent).not.toContain("Tropos Team");
    expect(screen.getByText("Tropos Team", { selector: "span" })).toBeVisible();
  });

  it("shows a member's post with no badge and no reply prompt", () => {
    renderCard(makePost());
    expect(screen.getByText("Priya S.")).toBeInTheDocument();
    expect(screen.queryByText("Tropos Team")).toBeNull();
    expect(screen.queryByText("Coach")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /share your take/i })
    ).toBeNull();
  });
});

describe("SpacePostCard — like toggle (SOC-P2c)", () => {
  it("renders an interactive hand when onToggleLike is provided", () => {
    const onToggleLike = vi.fn();
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost({ likeCount: 2 })}
        onRemoved={() => {}}
        onToggleLike={onToggleLike}
      />
    );
    // Named by the count it shows (WCAG 2.5.3).
    const btn = screen.getByRole("button", { name: "2 props, give props" });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    expect(btn.querySelector("[data-props-halo]")).toBeNull();
    // As small as the comment icon beside it.
    expect(btn.querySelector("svg")).toHaveClass("size-4");
    fireEvent.click(btn);
    expect(onToggleLike).toHaveBeenCalledTimes(1);
    expect(btn.querySelector("[data-props-halo]")).not.toBeNull();
    expect(btn.querySelector(".ds-props-pop")).not.toBeNull();
  });

  it("shows the stored count plus the optimistic delta in the text colour, not gold", () => {
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost({ likeCount: 2 })}
        onRemoved={() => {}}
        liked
        likeDelta={1}
        onToggleLike={() => {}}
      />
    );
    const btn = screen.getByRole("button", { name: "3 props, remove yours" });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(btn.textContent).toContain("3");
    // Given is the filled hand in the page's ink; gold is for a best.
    expect(btn).toHaveClass("text-foreground");
    expect(
      btn.querySelector('[data-icon="PropsIcon"] [fill="currentColor"]')
    ).not.toBeNull();
  });

  it("stays read-only without onToggleLike (no button, count still shows)", () => {
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost({ likeCount: 4 })}
        onRemoved={() => {}}
      />
    );
    expect(screen.queryByRole("button", { name: /props/i })).toBeNull();
    expect(screen.getByText("4")).toBeInTheDocument();
  });

  it("does not give props when the card body is double-tapped", () => {
    const onToggleLike = vi.fn();
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost({ likeCount: 2 })}
        onRemoved={() => {}}
        liked={false}
        onToggleLike={onToggleLike}
      />
    );
    fireEvent.doubleClick(screen.getByText("First 10K done this morning."));
    expect(onToggleLike).not.toHaveBeenCalled();
  });
});

describe("retired coach posts", () => {
  it("drops the coach's posts and keeps members' and the team's", () => {
    expect(isMemberFacing(makePost({ authorId: COACH_AUTHOR_ID }))).toBe(false);
    expect(isMemberFacing(makePost())).toBe(true);
    expect(
      isMemberFacing(makePost({ authorId: "ops-uid", official: true }))
    ).toBe(true);
  });

  it("uses the author id the old posts were written with, on both sides", () => {
    expect(COACH_AUTHOR_ID).toBe("tropos-coach");
    expect(server.COACH_AUTHOR_ID).toBe(COACH_AUTHOR_ID);
  });
});

describe("SpacePostCard — an attached workout's picture", () => {
  it("draws the lead lift the post names", () => {
    const { container } = renderCard(
      makePost({
        activity: {
          type: "workout",
          exerciseCount: 4,
          muscleGroups: ["quads"],
          leadExerciseId: "squat",
        },
      })
    );
    const img = container.querySelector("img[data-lead-drawing]");
    expect(img?.getAttribute("src")).toMatch(/form-art\/squat\.webp$/);
  });

  it("keeps the muscle figure on an older post with no lead lift", () => {
    const { container } = renderCard(
      makePost({
        activity: {
          type: "workout",
          exerciseCount: 4,
          muscleGroups: ["quads"],
        },
      })
    );
    expect(container.querySelector("img[data-lead-drawing]")).toBeNull();
  });
});

describe("SpacePostCard — an attached circuit (Circ1)", () => {
  it("counts its moves as moves, as the feed does", () => {
    renderCard(
      makePost({
        activity: {
          type: "workout",
          totalVolume: 0,
          exerciseCount: 5,
          muscleGroups: [],
          leadExerciseId: "plank",
          circuit: true,
        },
      })
    );
    expect(screen.getByText("moves").previousElementSibling).toHaveTextContent(
      "5"
    );
    expect(screen.queryByText("exercises")).toBeNull();
  });

  it("keeps a lift's count as exercises", () => {
    renderCard(
      makePost({
        activity: {
          type: "workout",
          exerciseCount: 1,
          muscleGroups: ["quads"],
          leadExerciseId: "squat",
        },
      })
    );
    expect(screen.getByText("exercise")).toBeInTheDocument();
    expect(screen.queryByText(/^moves?$/)).toBeNull();
  });
});

describe("SpacePostCard — an edited post", () => {
  const editedAt = { toDate: () => new Date() } as SpacePostDoc["createdAt"];

  it("says Edited on the time line, before Pinned", () => {
    renderCard(makePost({ editedAt }));
    expect(screen.getByText(/ · Edited$/)).toBeVisible();
    renderCard(makePost({ editedAt, pinned: true }));
    expect(screen.getByText(/ · Edited · Pinned$/)).toBeVisible();
  });

  it("says nothing on a post never edited", () => {
    renderCard(makePost());
    expect(screen.queryByText(/Edited/)).toBeNull();
  });
});

describe("SpacePostCard — overflow menu", () => {
  const openMenu = () =>
    fireEvent.click(screen.getByRole("button", { name: "Post options" }));

  it("offers the author Edit, which opens with the post's words", () => {
    const onEdited = vi.fn();
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost({ authorId: "viewer-1" })}
        onRemoved={() => {}}
        onEdited={onEdited}
        onStale={() => {}}
      />
    );
    openMenu();
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["Edit post", "Delete post"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit post" }));
    expect(composer.props).toMatchObject({
      spaceId: "runners",
      open: true,
      editing: { postId: "p1", body: "First 10K done this morning." },
    });
    composer.props!.editing!.onEdited({ body: "New.", edited: true });
    expect(onEdited).toHaveBeenCalledWith("p1", { body: "New.", edited: true });
  });

  it("offers nobody else Edit", () => {
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost()}
        onRemoved={() => {}}
        onEdited={() => {}}
        onStale={() => {}}
      />
    );
    openMenu();
    expect(screen.queryByRole("menuitem", { name: "Edit post" })).toBeNull();
  });

  it("omits Block user on an official Tropos Team post while keeping Report post", () => {
    renderCard(
      makePost({ official: true, authorId: "ops-uid", authorName: "Ops" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Post options" }));
    expect(
      screen.getByRole("menuitem", { name: "Report post" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Block user" })).toBeNull();
  });

  it("offers both Report post and Block user on another member's post", () => {
    renderCard(makePost());
    fireEvent.click(screen.getByRole("button", { name: "Post options" }));
    expect(
      screen.getByRole("menuitem", { name: "Report post" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Block user" })
    ).toBeInTheDocument();
  });
});

describe("SpacePostCard — reading order", () => {
  it("keeps the author and caption before an attached workout and engagement", () => {
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost({
          activity: { type: "workout", exerciseCount: 4, totalVolume: 1200 },
        })}
        onRemoved={() => {}}
        onToggleLike={() => {}}
        spaceContext={<span>Runners</span>}
        onOpenComments={() => {}}
        openPost={<a href="/space/runners/post/p1">Open post</a>}
      />
    );
    const author = screen.getByText("Priya S.");
    const context = screen.getByText("Runners");
    const body = screen.getByText("First 10K done this morning.");
    const activity = screen.getByText("exercises");
    const props = screen.getByRole("button", { name: /give props/i });
    for (const [first, second] of [
      [author, context],
      [context, body],
      [body, activity],
      [activity, props],
      [screen.getByText("Props"), screen.getByText("Comment")],
      [
        screen.getByText("Comment"),
        screen.getByRole("link", { name: "Open post" }),
      ],
    ]) {
      expect(
        first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it("keeps the Space's line out of the author's row", () => {
    // A third line beside the picture centred the picture and the menu
    // below the name (1 January 2027).
    render(
      <SpacePostCard
        spaceId="runners"
        postId="p1"
        post={makePost()}
        onRemoved={() => {}}
        spaceContext={<span>Runners</span>}
      />
    );
    const row = screen.getByRole("heading", { name: "Priya S." }).parentElement!
      .parentElement!.parentElement!;
    expect(row).toContainElement(
      screen.getByRole("button", { name: "Post options" })
    );
    expect(row).not.toContainElement(screen.getByText("Runners"));
  });
});
