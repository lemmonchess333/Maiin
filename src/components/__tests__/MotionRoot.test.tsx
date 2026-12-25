/**
 * A tab change draws App.tsx again, and MotionRoot with it. The pages kept
 * under it are the same elements, so nothing in them is due a drawing:
 * framer's own `LazyMotion` gave every `m.*` a new context value each time.
 */
import { Profiler, type ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { m } from "framer-motion";
import { describe, expect, it, vi } from "vitest";
import MotionRoot from "../MotionRoot";

function App({ children, line }: { children: ReactNode; line: string }) {
  return (
    <MotionRoot>
      <p>{line}</p>
      {children}
    </MotionRoot>
  );
}

describe("MotionRoot drawn again", () => {
  it("draws what changed under it and leaves a kept page alone", () => {
    const drawn = vi.fn();
    const kept = (
      <Profiler id="kept" onRender={drawn}>
        <m.div animate={{ opacity: 1 }}>Kept page</m.div>
      </Profiler>
    );
    const { rerender } = render(<App line="Home">{kept}</App>);
    expect(screen.getByText("Kept page")).toBeInTheDocument();
    const first = drawn.mock.calls.length;
    expect(first).toBeGreaterThan(0);

    rerender(<App line="Food">{kept}</App>);
    expect(screen.getByText("Food")).toBeInTheDocument();
    expect(screen.queryByText("Home")).toBeNull();
    expect(drawn).toHaveBeenCalledTimes(first);
  });
});
