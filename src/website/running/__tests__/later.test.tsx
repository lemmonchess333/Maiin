import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import later from "@/website/running/later";

function Part({ step }: { step: number }) {
  const [n, setN] = useState(0);
  return (
    <div>
      <button type="button" onClick={() => setN((was) => was + step)}>
        Pressed {n}
      </button>
      <details>
        <summary>More</summary>
        Words
      </details>
    </div>
  );
}

/** What the build writes for the part, before any script. */
const WRITTEN =
  '<div id="part"><div><div><button type="button">Pressed 0</button><details><summary>More</summary>Words</details></div></div></div>';

let seen: (entries: { isIntersecting: boolean }[]) => void;
let watched: Element[];
let root: Root;
let host: HTMLElement;

beforeEach(() => {
  watched = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: typeof seen) {
        seen = callback;
      }
      observe = (el: Element) => watched.push(el);
      disconnect = () => undefined;
    }
  );
  host = document.createElement("div");
  host.innerHTML = WRITTEN;
  document.body.append(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("a part whose script comes later", () => {
  it("keeps the page's HTML until somebody is near, then does what they did", async () => {
    let arrive: (part: { default: typeof Part }) => void = () => undefined;
    const load = vi.fn(
      () => new Promise<{ default: typeof Part }>((done) => (arrive = done))
    );
    const errors = vi.spyOn(console, "error");
    const Later = later("part", load);
    act(() => {
      root = hydrateRoot(host, <Later step={2} />);
    });
    const written = screen.getByRole("button");
    expect(written).toHaveTextContent("Pressed 0");
    expect(watched).toHaveLength(0);

    // A person, but the part is far off; then near.
    fireEvent.scroll(window);
    expect(watched).toHaveLength(1);
    expect(load).not.toHaveBeenCalled();
    act(() => seen([{ isIntersecting: true }]));
    expect(load).toHaveBeenCalledTimes(1);

    // Pressed, and a fold opened, before the script is in.
    written.focus();
    fireEvent.click(written);
    host.querySelector("details")!.open = true;
    expect(written).toHaveTextContent("Pressed 0");
    act(() => arrive({ default: Part }));

    await waitFor(() =>
      expect(screen.getByRole("button")).toHaveTextContent("Pressed 2")
    );
    expect(screen.getByRole("button")).toHaveFocus();
    expect(host.querySelector("details")).toHaveProperty("open", true);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("button")).toHaveTextContent("Pressed 4");
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("keeps the words when the script never comes", async () => {
    const Later = later("part", () => Promise.reject(new Error("offline")));
    act(() => {
      root = hydrateRoot(host, <Later step={1} />);
    });
    fireEvent.keyDown(window, { key: "Tab" });
    await act(async () => {
      seen([{ isIntersecting: true }]);
      await Promise.resolve();
    });
    expect(screen.getByRole("button")).toHaveTextContent("Pressed 0");
  });
});
