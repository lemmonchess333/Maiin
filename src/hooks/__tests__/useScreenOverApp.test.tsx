// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useScreenOverApp } from "../useScreenOverApp";

function Surface() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useScreenOverApp(el);
  return (
    <div ref={setEl} data-testid="surface">
      <button>Log set</button>
      {/* Open as it mounts, over everything: as "Resume Push A?" is. */}
      {createPortal(
        <div role="dialog" data-testid="own-layer">
          <button>Resume</button>
        </div>,
        document.body
      )}
    </div>
  );
}

/* The app as Layout draws it: the page that opened the workout, with its
   own cards beside the workout, the tab bar, and the toasts. */
function App({ open }: { open: boolean }) {
  return (
    <div data-testid="shell">
      <main data-testid="main">
        <section data-testid="train-card">
          <button>Start workout</button>
        </section>
        <div data-testid="page">{open && <Surface />}</div>
      </main>
      <nav data-testid="tabs" aria-label="Main navigation">
        <a href="/">Home</a>
      </nav>
      <section data-testid="toasts-region">
        <ol data-sonner-toaster="">
          <li>
            <button>Undo</button>
          </li>
        </ol>
      </section>
    </div>
  );
}

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

describe("useScreenOverApp", () => {
  it("puts the app under the workout out of reach, and the toasts not", () => {
    const { getByTestId, rerender } = render(<App open />);
    expect(getByTestId("train-card")).toHaveAttribute("inert");
    expect(getByTestId("tabs")).toHaveAttribute("inert");
    expect(getByTestId("surface")).not.toHaveAttribute("inert");
    // On the surface's own branch nothing is inert, or the surface would be.
    expect(getByTestId("main")).not.toHaveAttribute("inert");
    expect(getByTestId("page")).not.toHaveAttribute("inert");
    expect(document.querySelector("[data-sonner-toaster]")).not.toHaveAttribute(
      "inert"
    );
    // A layer the surface opened as it mounted stays in reach.
    expect(getByTestId("own-layer")).not.toHaveAttribute("inert");
    expect(document.body.style.overflow).toBe("hidden");

    rerender(<App open={false} />);
    expect(getByTestId("train-card")).not.toHaveAttribute("inert");
    expect(getByTestId("tabs")).not.toHaveAttribute("inert");
    expect(document.body.style.overflow).toBe("");
  });

  it("has put it back before the workout around it gives focus to Start", () => {
    const reached: boolean[] = [];
    // As WorkoutRise does it: React cleans up a parent before its child.
    function Rise({ children }: { children: ReactNode }) {
      useEffect(
        () => () => {
          const start = document.querySelector("[data-testid=start]")!;
          reached.push(start.closest("[inert]") === null);
        },
        []
      );
      return children;
    }
    const page = (open: boolean) => (
      <div>
        <button data-testid="start">Start workout</button>
        {open && (
          <Rise>
            <Surface />
          </Rise>
        )}
      </div>
    );
    const { getByTestId, rerender } = render(page(true));
    expect(getByTestId("start")).toHaveAttribute("inert");
    rerender(page(false));
    expect(reached).toEqual([true]);
  });

  it("leaves what was already inert as it was", () => {
    const { getByTestId, rerender } = render(<App open={false} />);
    getByTestId("tabs").setAttribute("inert", "");
    rerender(<App open />);
    rerender(<App open={false} />);
    expect(getByTestId("tabs")).toHaveAttribute("inert");
  });
});
