import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useUidForStorageKey: () => "u1" }));

import WidgetsRow from "../WidgetsRow";

function show(sessions: number) {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<WidgetsRow sessions={sessions} />} />
        <Route path="/settings/widgets" element={<p>Widgets page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => localStorage.clear());

describe("WidgetsRow", () => {
  it("waits for the third session", () => {
    const { container } = show(2);
    expect(container).toBeEmptyDOMElement();
  });

  it("opens the Widgets page, and is not offered again", () => {
    const first = show(3);
    fireEvent.click(screen.getByRole("link", { name: /^Widgets/ }));
    expect(screen.getByText("Widgets page")).toBeInTheDocument();
    first.unmount();
    expect(show(9).container).toBeEmptyDOMElement();
  });

  it("goes for good on its cross", () => {
    const first = show(3);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss widgets" }));
    expect(first.container).toBeEmptyDOMElement();
    first.unmount();
    expect(show(3).container).toBeEmptyDOMElement();
  });
});
