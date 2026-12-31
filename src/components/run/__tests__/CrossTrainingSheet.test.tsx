import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

import CrossTrainingSheet from "../CrossTrainingSheet";
import { resetFirestore } from "@/test/firestoreHarness";

describe("CrossTrainingSheet", () => {
  beforeEach(() => {
    resetFirestore();
    window.localStorage.clear();
  });

  afterEach(cleanup);

  it("logs a cross-training session, lists it in recent sessions, and deletes it", () => {
    render(
      <CrossTrainingSheet
        open
        onClose={vi.fn()}
        uid="u1"
        weightKg={75}
        defaultDateKey="2026-12-08"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Swim/i }));
    fireEvent.click(screen.getByRole("button", { name: "60 min" }));
    fireEvent.click(screen.getByRole("button", { name: "Log swimming" }));

    expect(screen.getByText(/Swimming ·/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete Swimming session on Tue 8 Dec",
      })
    );
    expect(screen.queryByText(/Swimming ·/i)).toBeNull();
  });

  it("shows the time it will save when more than 600 minutes is typed", () => {
    render(
      <CrossTrainingSheet
        open
        onClose={vi.fn()}
        uid="u1"
        weightKg={75}
        defaultDateKey="2026-12-08"
      />
    );
    const time = screen.getByRole("textbox", { name: "Duration in minutes" });
    fireEvent.change(time, { target: { value: "900" } });
    fireEvent.blur(time);
    expect(time).toHaveValue("600");
  });
});
