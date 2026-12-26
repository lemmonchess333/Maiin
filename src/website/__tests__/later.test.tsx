import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import later from "@/website/parts/later";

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
  it("leaves the page's own elements alone as the page takes over", () => {
    const before = host.querySelector("button");
    before?.focus();
    const Later = later("part", () => new Promise(() => undefined));
    act(() => {
      root = hydrateRoot(host, <Later step={2} />);
    });
    act(() => root.render(<Later step={3} />));
    expect(host.querySelector("button")).toBe(before);
    expect(before).toHaveFocus();
  });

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

  it("keeps what was chosen and typed before the script came", async () => {
    function Form() {
      const [plan, setPlan] = useState("5k");
      const [time, setTime] = useState("55:00");
      return (
        <form>
          {["5k", "10k"].map((key) => (
            <input
              key={key}
              type="radio"
              name="plan"
              aria-label={key}
              checked={plan === key}
              onChange={() => setPlan(key)}
            />
          ))}
          <input
            aria-label="Time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
          <p>
            {plan} in {time}
          </p>
        </form>
      );
    }
    host.innerHTML =
      '<div id="part"><div><form><input type="radio" name="plan" aria-label="5k" checked=""><input type="radio" name="plan" aria-label="10k"><input aria-label="Time" value="55:00"><p>5k in 55:00</p></form></div></div>';
    let arrive: (part: { default: typeof Form }) => void = () => undefined;
    const Later = later(
      "part",
      () => new Promise<{ default: typeof Form }>((done) => (arrive = done))
    );
    act(() => {
      root = hydrateRoot(host, <Later />);
    });
    fireEvent.scroll(window);
    act(() => seen([{ isIntersecting: true }]));
    screen.getByLabelText<HTMLInputElement>("10k").checked = true;
    const time = screen.getByLabelText<HTMLInputElement>("Time");
    time.value = "48:30";
    time.focus();
    act(() => arrive({ default: Form }));

    await waitFor(() =>
      expect(screen.getByText("10k in 48:30")).toBeInTheDocument()
    );
    expect(screen.getByLabelText("10k")).toBeChecked();
    expect(screen.getByLabelText("Time")).toHaveFocus();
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
