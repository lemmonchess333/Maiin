/**
 * What a person reads once their report is in, and where: over the page it
 * was sent from, or in the comment sheet it was made in. And the one line of
 * help, for the reasons that have one.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

const reportContentMock = vi.hoisted(() =>
  vi.fn(async () => ({ hidden: false, blocked: true }))
);
vi.mock("@/lib/socialApi", async (original) => ({
  ...(await original<typeof import("@/lib/socialApi")>()),
  reportContent: reportContentMock,
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "u-self" }));
vi.mock("@/hooks/useHiddenActivities", () => ({
  useHiddenActivities: () => ({ hide: vi.fn() }),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ addBlocked: vi.fn() }),
}));

import { REPORT_CATEGORY_OPTIONS } from "@/lib/reportCategories";
import { reportHelp } from "@/lib/reportHelp";
import type { ReportReceipt } from "@/lib/reportReceipt";
import { REPORT_TARGET_TYPES } from "@/lib/socialApi";
import ReportForm from "../ReportForm";
import ReportReceived from "../ReportReceived";
import terms from "@/pages/TermsOfService.tsx?raw";

afterEach(cleanup);

const show = (receipt: Partial<ReportReceipt> = {}, onClose = vi.fn()) => {
  render(
    <ReportReceived
      receipt={{
        targetType: "activity",
        category: "spam",
        subReason: null,
        alsoDone: null,
        ...receipt,
      }}
      onClose={onClose}
    />
  );
  return onClose;
};

describe("what the confirmation says", () => {
  it.each(REPORT_TARGET_TYPES)(
    "that a %s report arrived, when it is read, who is told and what may follow",
    (targetType) => {
      show({ targetType });
      expect(
        screen.getByRole("heading", { name: "Thanks. We got your report." })
      ).toBeInTheDocument();
      expect(
        screen.getByText(/We’ll look at it within 24 hours\./)
      ).toHaveTextContent(/won’t be told it was you\.$/);
      expect(
        screen.getByText(/^If it breaks our rules, we /)
      ).toHaveTextContent(/restrict/);
    }
  );

  it("promises the time the Terms promise", () => {
    expect(terms.replace(/\s+/g, " ")).toContain(
      "Reports are reviewed within 24 hours"
    );
  });

  it("says what was done beside it, and closes on Done", () => {
    const onClose = show({ alsoDone: "User blocked." });
    expect(screen.getByText("User blocked.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("the line of help", () => {
  const link = () => screen.queryByRole("link");

  it.each([
    ["inappropriate", "Suicide or self-harm", /116 123/, "samaritans.org"],
    ["harassment", "Encouraging self-harm", /116 123/, "samaritans.org"],
    [
      "inappropriate",
      "Promotes eating disorders",
      /eating disorder/,
      "beateatingdisorders.org.uk",
    ],
    [
      "harassment",
      "Targeted insults or threats",
      /Bullying Helpline takes calls/,
      "nationalbullyinghelpline.co.uk",
    ],
  ] as const)(
    "for %s: %s names one UK service",
    (category, subReason, text, host) => {
      show({ category, subReason });
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(new URL(link()!.getAttribute("href")!).host).toBe(`www.${host}`);
      expect(link()).toHaveAttribute("target", "_blank");
      expect(link()).toHaveAttribute("rel", "noopener noreferrer");
    }
  );

  it.each(["Someone in danger", "Child safety"])(
    "for %s says 999 for a danger now",
    (subReason) => {
      show({ category: "inappropriate", subReason });
      expect(screen.getByText(/in danger now, call 999/)).toBeInTheDocument();
      expect(link()).toBeNull();
    }
  );

  it("says nothing for any other reason", () => {
    const helped = REPORT_CATEGORY_OPTIONS.flatMap(({ value, subReasons }) =>
      [null, ...subReasons]
        .filter((sub) => reportHelp(value, sub))
        .map((sub) => sub ?? value)
    );
    expect(helped).toEqual([
      "harassment",
      "Targeted insults or threats",
      "Repeated unwanted contact",
      "Encouraging self-harm",
      "Other harassment",
      "Child safety",
      "Someone in danger",
      "Suicide or self-harm",
      "Promotes eating disorders",
    ]);
  });
});

describe("a report made in a comment sheet", () => {
  it("is confirmed in the form's place, and closes from there", async () => {
    const onClose = vi.fn();
    render(
      <ReportForm
        targetType="comment"
        targetId="a1:c1"
        targetAuthorUid="u-other"
        onClose={onClose}
        headingId="panel"
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: /Harassment/ }));
    fireEvent.click(
      screen.getByRole("radio", { name: "Encouraging self-harm" })
    );
    fireEvent.click(screen.getByRole("checkbox", { name: /Block this user/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole("radio")).toBeNull();
    // The sheet names itself by this heading, and focus is not lost.
    const heading = screen.getByRole("heading", {
      name: "Thanks. We got your report.",
    });
    expect(heading).toHaveAttribute("id", "panel");
    expect(heading).toHaveFocus();
    expect(screen.getByText("User blocked.")).toBeInTheDocument();
    expect(screen.getByText(/116 123/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
