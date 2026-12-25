import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useLatestCallback } from "../useLatestCallback";

describe("useLatestCallback", () => {
  it("keeps one identity and calls the newest render's handler", () => {
    const { result, rerender } = renderHook(
      ({ uid }: { uid: string }) =>
        useLatestCallback((what: string) => `${uid} ${what}`),
      { initialProps: { uid: "user-A" } }
    );
    const first = result.current;
    expect(first("logs")).toBe("user-A logs");
    rerender({ uid: "user-B" });
    expect(result.current).toBe(first);
    // Held from the first render, it still speaks for the account on screen.
    expect(first("logs")).toBe("user-B logs");
  });
});
