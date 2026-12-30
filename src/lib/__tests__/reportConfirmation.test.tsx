// @vitest-environment jsdom
/**
 * A report's confirmation is App's to draw. Reporting a post hides it from
 * the feed, so the card goes, and the report's own dialog with it: the
 * person has to read that the report arrived all the same.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

const account = vi.hoisted(() => ({ uid: "u-self" }));
const hiddenPosts = vi.hoisted(() => ({ ids: new Set<string>() }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  useUid: () => account.uid,
}));
vi.mock("@/lib/socialApi", async (original) => ({
  ...(await original<typeof import("@/lib/socialApi")>()),
  // The server hides it in the same commit as the report.
  reportContent: async (input: { targetId: string }) => {
    hiddenPosts.ids.add(input.targetId);
    return { hidden: true, blocked: false };
  },
}));
vi.mock("@/hooks/useHiddenActivities", () => ({
  useHiddenActivities: () => ({ hide: vi.fn() }),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ addBlocked: vi.fn() }),
}));

import { ReportConfirmation } from "@/App";
import ReportModal from "@/components/social/ReportModal";
import { closeReportReceipt } from "@/lib/reportReceipt";

const THANKS = "Thanks. We got your report.";

/** A feed of one post, which goes once it is hidden. */
function Feed() {
  return hiddenPosts.ids.has("a1") ? (
    <p>Nothing new.</p>
  ) : (
    <ReportModal
      targetType="activity"
      targetId="a1"
      targetAuthorUid="u-other"
      onClose={() => {}}
    />
  );
}
const page = (uid = account.uid) => (
  <>
    <Feed />
    <ReportConfirmation uid={uid} />
  </>
);

beforeEach(() => {
  hiddenPosts.ids.clear();
  closeReportReceipt();
});
afterEach(cleanup);

async function report() {
  const view = render(page());
  fireEvent.click(screen.getByRole("radio", { name: "Other" }));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  });
  view.rerender(page());
  return view;
}

describe("a report of a post that then leaves the page", () => {
  it("is confirmed over the page, until Done", async () => {
    await report();
    expect(screen.getByText("Nothing new.")).toBeInTheDocument();
    expect(
      await screen.findByRole("dialog", { name: THANKS })
    ).toHaveTextContent("Hidden from your feed.");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText(THANKS)).toBeNull());
  });

  it("is confirmed to nobody else who signs in", async () => {
    const view = await report();
    expect(await screen.findByText(THANKS)).toBeInTheDocument();
    view.rerender(page("someone-else"));
    await waitFor(() => expect(screen.queryByText(THANKS)).toBeNull());
  });
});
