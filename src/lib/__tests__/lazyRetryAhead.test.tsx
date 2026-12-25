// @vitest-environment jsdom
/**
 * A page whose code came before it was opened draws at once. Behind a
 * placeholder it waits 300 ms more, which is how long React keeps one up.
 */
import { Suspense } from "react";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { lazyRetry, loadAhead } from "../lazyRetry";

const page = (text: string) => async () => ({ default: () => <p>{text}</p> });

function open(Page: ReturnType<typeof lazyRetry>) {
  return render(
    <Suspense fallback={<p>Placeholder</p>}>
      <Page />
    </Suspense>
  );
}

describe("a page's code fetched ahead", () => {
  it("draws the page in the first render, with no placeholder", async () => {
    const load = page("Food");
    const Page = lazyRetry(load);
    await loadAhead(load);
    open(Page);
    // No waiting: whatever is not drawn by now was a placeholder first.
    expect(screen.getByText("Food")).toBeInTheDocument();
    expect(screen.queryByText("Placeholder")).toBeNull();
  });

  it("still fetches a page nobody fetched ahead", async () => {
    const load = vi.fn(page("Train"));
    const Page = lazyRetry(load);
    await act(async () => {
      open(Page);
    });
    expect(await screen.findByText("Train")).toBeInTheDocument();
    expect(load).toHaveBeenCalledOnce();
  });

  it("does not hold a failed fetch against the page", async () => {
    let fails = true;
    const good = page("Progress");
    const load = () => (fails ? Promise.reject(new Error("offline")) : good());
    const Page = lazyRetry(load);
    await expect(loadAhead(load)).rejects.toThrow("offline");
    fails = false;
    await act(async () => {
      open(Page);
    });
    expect(await screen.findByText("Progress")).toBeInTheDocument();
  });
});
