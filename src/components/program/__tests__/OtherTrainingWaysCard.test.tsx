// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { SavedRoutine } from "@/lib/savedRoutines";

const listMock = vi.fn<() => Promise<SavedRoutine[]>>();

vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
}));

vi.mock("@/lib/savedRoutines", () => ({
  listSavedRoutines: () => listMock(),
  deleteSavedRoutine: vi.fn(),
  restoreSavedRoutine: vi.fn(),
}));

import OtherTrainingWaysCard from "../OtherTrainingWaysCard";

afterEach(() => {
  cleanup();
  listMock.mockReset();
});

describe("OtherTrainingWaysCard", () => {
  it("groups Empty workout, Circuit, and Saved routines in one clean list card", async () => {
    listMock.mockResolvedValue([
      {
        id: "r1",
        name: "Hotel Dumbbell Pump",
        sourceAuthorId: "u1",
        sourceAuthorName: "You",
        exercises: [{ name: "DB Bench", setCount: 3 }],
      } as unknown as SavedRoutine,
    ]);

    render(
      <MemoryRouter>
        <OtherTrainingWaysCard />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("link", {
        name: "Empty workout Add exercises as you go.",
      })
    ).toHaveAttribute("href", "/empty-workout");
    expect(
      screen.getByRole("link", {
        name: "Circuit Work and rest on a clock, 10 to 30 min.",
      })
    ).toHaveAttribute("href", "/circuit");

    await waitFor(() => {
      expect(screen.getByText("1 saved routine")).toBeInTheDocument();
    });

    // Saved routines stay out of the main flow until opened in the sheet.
    expect(screen.queryByText("Hotel Dumbbell Pump")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Saved routines/i }));

    expect(await screen.findByText("Hotel Dumbbell Pump")).toBeInTheDocument();
  });
});
