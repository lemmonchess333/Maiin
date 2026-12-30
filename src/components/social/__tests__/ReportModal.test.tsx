/**
 * ReportModal — S4 two-tier picker + three-checkbox contract tests.
 *
 * Pins:
 *   - Top-level categories surfaced as a radiogroup
 *   - Sub-reasons only render after a category that has them is picked
 *   - Three action checkboxes with the locked defaults (Report on,
 *     Hide on, Block off)
 *   - Submit is disabled until a category is picked AND at least one
 *     action checkbox is on AND the sub-reason (when required) is set
 *   - On submit: report is queued, block fires when checked, hide
 *     fires for activity targets when checked
 *   - Block checkbox only renders when targetAuthorUid is supplied
 *     and isn't the current user
 *   - Freeform note enforces the 500-char cap
 *   - A report that went through hands its receipt on, for App to show
 *     (what it says is ReportReceived.test.tsx)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// What the server did beside filing the report; nothing, unless a test says.
const reportContentMock = vi.fn(async () => ({
  hidden: false,
  blocked: false,
}));
const blockUserMock = vi.fn(async () => undefined);
vi.mock("../../../lib/socialApi", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/socialApi")>(
    "../../../lib/socialApi"
  );
  return {
    ...actual,
    reportContent: (...args: unknown[]) =>
      reportContentMock(...(args as Parameters<typeof reportContentMock>)),
    blockUser: (...args: unknown[]) =>
      blockUserMock(...(args as Parameters<typeof blockUserMock>)),
  };
});

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: toastMock }));

const hideMock = vi.fn();
vi.mock("@/hooks/useHiddenActivities", () => ({
  useHiddenActivities: () => ({
    hidden: new Set<string>(),
    hide: hideMock,
    unhide: vi.fn(),
  }),
}));

vi.mock("../../../lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u-self" } }),
  useUid: () => ({ user: { uid: "u-self" } }).user?.uid ?? null,
}));

const addBlockedMock = vi.fn();
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({
    blocked: new Set<string>(),
    ready: true,
    addBlocked: addBlockedMock,
    removeBlocked: vi.fn(),
  }),
}));

import ReportModal from "../ReportModal";
import { closeReportReceipt, useReportReceipt } from "@/lib/reportReceipt";

/** What App would be drawing, for the account in the test. */
function Receipt() {
  const receipt = useReportReceipt("u-self");
  return <output data-testid="receipt">{JSON.stringify(receipt)}</output>;
}
const receipt = () =>
  JSON.parse(screen.getByTestId("receipt").textContent ?? "null");

function renderWith(node: React.ReactElement) {
  return render(
    <MemoryRouter>
      {node}
      <Receipt />
    </MemoryRouter>
  );
}

beforeEach(() => {
  closeReportReceipt();
  reportContentMock.mockClear();
  blockUserMock.mockClear();
  hideMock.mockClear();
  addBlockedMock.mockClear();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
});

describe("ReportModal — what it calls the thing being reported", () => {
  it.each([
    ["activity", "activity"],
    ["comment", "comment"],
    ["user", "user"],
    ["space_post", "post"],
    ["space_post_comment", "comment"],
    ["segment", "segment"],
  ] as const)("a %s report says %s", (targetType, noun) => {
    renderWith(
      <ReportModal
        targetType={targetType}
        targetId="t-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    // The dialog is named by the heading, and neither shows a storage key.
    expect(
      screen.getByRole("dialog", { name: `Report ${noun}` })
    ).toBeInTheDocument();
    expect(
      screen.getByText(`Why are you reporting this ${noun}?`)
    ).toBeInTheDocument();
    expect(screen.queryByText(/space_post/)).toBeNull();
  });
});

describe("ReportModal — category picker", () => {
  it("renders the 5 top-level categories as a radiogroup", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    const group = screen.getByRole("radiogroup", { name: /Report category/i });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(5);
  });

  it("sub-reason picker only appears once a category with sub-reasons is selected", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    expect(
      screen.queryByRole("radiogroup", { name: /Sub-reason/i })
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("radio", { name: /Harassment or bullying/i })
    );
    expect(
      screen.getByRole("radiogroup", { name: /Sub-reason/i })
    ).toBeInTheDocument();
  });

  it("'Other' category has no sub-reasons", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    expect(
      screen.queryByRole("radiogroup", { name: /Sub-reason/i })
    ).not.toBeInTheDocument();
  });
});

describe("ReportModal — action checkboxes", () => {
  it("locked defaults: Report ON, Hide ON, Block OFF", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    expect(
      screen
        .getByRole("checkbox", { name: /Send to review team/i })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(
      screen
        .getByRole("checkbox", { name: /Hide from my feed/i })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(
      screen
        .getByRole("checkbox", { name: /Block this user/i })
        .getAttribute("aria-checked")
    ).toBe("false");
  });

  it("Block checkbox is hidden when targetAuthorUid is missing", () => {
    renderWith(
      <ReportModal targetType="activity" targetId="act-1" onClose={() => {}} />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    expect(
      screen.queryByRole("checkbox", { name: /Block this user/i })
    ).not.toBeInTheDocument();
  });

  it("Block checkbox is hidden when targetAuthorUid is the current user (self-report)", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-self"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    expect(
      screen.queryByRole("checkbox", { name: /Block this user/i })
    ).not.toBeInTheDocument();
  });

  it("Hide checkbox is hidden for user targets (only meaningful on activities)", () => {
    renderWith(
      <ReportModal
        targetType="user"
        targetId="u-other"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    expect(
      screen.queryByRole("checkbox", { name: /Hide from my feed/i })
    ).not.toBeInTheDocument();
  });
});

describe("ReportModal — submit gating", () => {
  it("Submit disabled until a category is picked", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    const submit = screen.getByRole("button", {
      name: /^Submit$/i,
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
  });

  it("Submit disabled when a category with sub-reasons is picked but no sub-reason chosen", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /Harassment/i }));
    const submit = screen.getByRole("button", {
      name: /^Submit$/i,
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
  });

  it("Submit disabled when all three action checkboxes are unchecked", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    // Toggle off all three.
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Send to review team/i })
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Hide from my feed/i })
    );
    // Block is already off by default.
    const submit = screen.getByRole("button", {
      name: /^Submit$/i,
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
  });

  it("Submit enabled once a sub-reason-free category is picked + at least one action is on", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    const submit = screen.getByRole("button", {
      name: /^Submit$/i,
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
  });
});

describe("ReportModal — submit orchestration", () => {
  it("fires reportContent + hide for an activity report with defaults", async () => {
    const onClose = vi.fn();
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={onClose}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    });
    expect(reportContentMock).toHaveBeenCalledTimes(1);
    expect(blockUserMock).not.toHaveBeenCalled();
    expect(hideMock).toHaveBeenCalledWith("act-1", "u-other");
    expect(onClose).toHaveBeenCalled();
    expect(receipt()).toEqual({
      targetType: "activity",
      category: "other",
      subReason: null,
      alsoDone: "Hidden from your feed.",
    });
    // One answer, not a toast as well.
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("fires blockUser when Block-author is toggled on", async () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Block this user/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    });
    expect(blockUserMock).toHaveBeenCalledWith("u-self", "u-other");
    // The block applies on the next render everywhere the list is read,
    // not after a reload (S4a pin 5).
    expect(addBlockedMock).toHaveBeenCalledWith("u-other");
  });

  it("does not mark the author blocked when the block write fails", async () => {
    blockUserMock.mockRejectedValueOnce(new Error("offline"));
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Block this user/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    });
    expect(blockUserMock).toHaveBeenCalledTimes(1);
    expect(addBlockedMock).not.toHaveBeenCalled();
  });

  describe("a report that did not all go through", () => {
    const submitAll = async (onClose = vi.fn()) => {
      renderWith(
        <ReportModal
          targetType="activity"
          targetId="act-1"
          targetAuthorUid="u-other"
          onClose={onClose}
        />
      );
      fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
      fireEvent.click(
        screen.getByRole("checkbox", { name: /Block this user/i })
      );
      await submit();
      return onClose;
    };
    const submit = () =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
      });

    it("does not repeat what the server did with the report", async () => {
      reportContentMock.mockResolvedValueOnce({ hidden: true, blocked: true });
      const onClose = await submitAll();
      expect(blockUserMock).not.toHaveBeenCalled();
      expect(hideMock).not.toHaveBeenCalled();
      expect(addBlockedMock).toHaveBeenCalledWith("u-other");
      expect(receipt().alsoDone).toBe("User blocked · hidden from your feed.");
      expect(onClose).toHaveBeenCalled();
    });

    it("a lost connection leaves the form open and does neither alone", async () => {
      // A block would end the follow a followers-only post is reported by.
      reportContentMock.mockRejectedValueOnce(
        Object.assign(new Error(), { code: "functions/unavailable" })
      );
      const onClose = await submitAll();
      expect(blockUserMock).not.toHaveBeenCalled();
      expect(hideMock).not.toHaveBeenCalled();
      expect(toastMock.error).toHaveBeenCalledWith(
        "Couldn’t complete that. Try again."
      );
      expect(onClose).not.toHaveBeenCalled();
      expect(receipt()).toBeNull();

      // The same again, word for word, so the server can tell.
      reportContentMock.mockResolvedValueOnce({ hidden: true, blocked: true });
      await submit();
      const [first, second] = reportContentMock.mock.calls as unknown[][];
      expect(second).toEqual(first);
      expect(onClose).toHaveBeenCalled();
    });

    it("a refused report still blocks and hides, and says which", async () => {
      reportContentMock.mockRejectedValueOnce(
        Object.assign(new Error(), { code: "functions/resource-exhausted" })
      );
      const onClose = await submitAll();
      expect(blockUserMock).toHaveBeenCalledWith("u-self", "u-other");
      expect(hideMock).toHaveBeenCalledWith("act-1", "u-other");
      expect(toastMock.error).toHaveBeenCalledWith(
        "User blocked · hidden from your feed. Too many reports. Try again later."
      );
      expect(toastMock.success).not.toHaveBeenCalled();
      expect(receipt()).toBeNull();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("skips reportContent when only Hide is checked (informant-free fast path)", async () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Send to review team/i })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    });
    expect(reportContentMock).not.toHaveBeenCalled();
    expect(hideMock).toHaveBeenCalledWith("act-1", "u-other");
    // No report went, so none is said to have arrived.
    expect(receipt()).toBeNull();
    expect(toastMock.success).toHaveBeenCalledWith("Hidden from your feed.");
  });

  it("includes the chosen category + sub-reason in the report payload", async () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /Harassment/i }));
    fireEvent.click(
      screen.getByRole("radio", { name: /Targeted insults or threats/i })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    });
    // Packet 14: callable-only — ONE payload arg, NO reporterId, and
    // targetUid is never sent (the server resolves the author).
    expect(reportContentMock).toHaveBeenCalledTimes(1);
    const call = reportContentMock.mock.calls[0] as unknown[];
    // ONE payload arg — no reporterId (the old first arg is gone).
    expect(call).toHaveLength(1);
    const payload = call[0];
    expect(payload).toEqual(
      expect.objectContaining({
        category: "harassment",
        subReason: "Targeted insults or threats",
        hideFromFeed: true,
        blockAuthor: false,
      })
    );
    expect(payload).not.toHaveProperty("targetUid");
  });
});

describe("ReportModal — the reasons the legal audit asked for", () => {
  const subReasons = () =>
    screen
      .getAllByRole("radio")
      .filter((r) => r.closest('[aria-label="Sub-reason"]'))
      .map((r) => r.textContent);

  it("offers the harms the server and the help lines go by under Inappropriate content", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "Inappropriate content" })
    );
    expect(subReasons()).toEqual([
      "Sexual or explicit",
      "Intimate image shared without consent",
      "Child safety",
      "Someone in danger",
      "Suicide or self-harm",
      "Hateful symbols or slurs",
      "Violent or graphic",
      "Promotes eating disorders",
      "Illegal content",
    ]);
  });

  it("offers Copyright under Impersonation, beside Brand or organisation", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: "Impersonation" }));
    expect(subReasons()).toEqual([
      "Pretending to be someone else",
      "Brand or organisation",
      "Copyright",
    ]);
  });
});

describe("ReportModal — a segment", () => {
  it("sends it to the review team with its reason, and offers no block or hide", async () => {
    const onClose = vi.fn();
    // The page knows no maker: the owner record is the maker's alone.
    renderWith(
      <ReportModal targetType="segment" targetId="hill" onClose={onClose} />
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "Inappropriate content" })
    );
    fireEvent.click(screen.getByRole("radio", { name: "Child safety" }));
    expect(
      screen.getByRole("checkbox", { name: /Send to review team/ })
    ).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("checkbox", { name: /Block/ })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Hide/ })).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    });
    expect(reportContentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: "segment",
        targetId: "hill",
        category: "inappropriate",
        subReason: "Child safety",
        blockAuthor: false,
      })
    );
    expect(hideMock).not.toHaveBeenCalled();
    expect(blockUserMock).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});

describe("ReportModal — freeform note cap", () => {
  it("clips input at 500 chars", () => {
    renderWith(
      <ReportModal
        targetType="activity"
        targetId="act-1"
        targetAuthorUid="u-other"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
    const textarea = screen.getByLabelText(
      /Anything else/i
    ) as HTMLTextAreaElement;
    const longText = "x".repeat(600);
    fireEvent.change(textarea, { target: { value: longText } });
    expect(textarea.value.length).toBe(500);
  });
});

describe("ReportModal — non-activity targets ignore hidden Hide default", () => {
  it.each(["user", "comment"] as const)(
    "disables Submit when Report is unchecked on a %s target and sends hideFromFeed: false",
    async (targetType) => {
      const onClose = vi.fn();
      renderWith(
        <ReportModal
          targetType={targetType}
          targetId="t-1"
          targetAuthorUid="u-other"
          onClose={onClose}
        />
      );
      fireEvent.click(screen.getByRole("radio", { name: /^Other$/i }));
      const reportBox = screen.getByRole("checkbox", {
        name: /Send to review team/i,
      });
      const submit = screen.getByRole("button", {
        name: /^Submit$/i,
      }) as HTMLButtonElement;

      // Unchecking the only enabled action disables Submit (no hidden Hide fallback).
      fireEvent.click(reportBox);
      expect(submit.disabled).toBe(true);

      // Re-checking enables Submit and sends hideFromFeed: false.
      fireEvent.click(reportBox);
      expect(submit.disabled).toBe(false);
      await act(async () => {
        fireEvent.click(submit);
      });
      expect(reportContentMock).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType,
          hideFromFeed: false,
        })
      );
      expect(hideMock).not.toHaveBeenCalled();
    }
  );
});
