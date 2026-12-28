import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useReadAnswer } from "../useReadAnswer";

const follow = (loading: boolean, failed = false) =>
  renderHook(({ loading, failed }) => useReadAnswer(loading, failed), {
    initialProps: { loading, failed },
  });

describe("useReadAnswer", () => {
  it("has no answer until the read lands", () => {
    const read = follow(true);
    expect(read.result.current).toBe("none");
    read.rerender({ loading: false, failed: false });
    expect(read.result.current).toBe("ok");
  });

  it("still says it failed while it is read again: an empty list is not an answer", () => {
    const read = follow(true);
    read.rerender({ loading: false, failed: true });
    expect(read.result.current).toBe("failed");
    read.rerender({ loading: true, failed: false });
    expect(read.result.current).toBe("failed");
    read.rerender({ loading: false, failed: false });
    expect(read.result.current).toBe("ok");
  });

  it("keeps a good answer through a refresh", () => {
    const read = follow(false);
    read.rerender({ loading: true, failed: false });
    expect(read.result.current).toBe("ok");
  });
});
