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

const navigateMock = vi.fn();
const listMock = vi.fn<() => Promise<SavedRoutine[]>>();

vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

vi.mock("@/lib/savedRoutines", () => ({
  listSavedRoutines: () => listMock(),
  deleteSavedRoutine: vi.fn(),
  restoreSavedRoutine: vi.fn(),
}));

vi.mock("../SavedRoutinesSection", () => ({
  default: () => (
    <div data-testid="saved-routines-section">Hotel Dumbbell Pump</div>
  ),
}));

vi.mock("@/components/run/CrossTrainingSheet", () => ({
  default: ({
    open,
    defaultDateKey,
  }: {
    open: boolean;
    defaultDateKey: string;
  }) =>
    open ? (
      <div data-testid="cross-training-sheet">
        Cross-training {defaultDateKey}
      </div>
    ) : null,
}));

import TrainQuickStartSheet from "../TrainQuickStartSheet";

afterEach(() => {
  cleanup();
  navigateMock.mockReset();
  listMock.mockReset();
});

function renderSheet(onOpenChange = vi.fn()) {
  listMock.mockResolvedValue([
    {
      id: "r1",
      name: "Hotel Dumbbell Pump",
      sourceAuthorId: "u1",
      sourceAuthorName: "You",
      exercises: [{ name: "DB Bench", setCount: 3 }],
    } as unknown as SavedRoutine,
  ]);
  return render(
    <MemoryRouter>
      <TrainQuickStartSheet
        open
        onOpenChange={onOpenChange}
        weightKg={75}
        todayKey="2026-12-15"
      />
    </MemoryRouter>
  );
}

describe("TrainQuickStartSheet", () => {
  it("routes Empty workout, Free run, and Circuit cleanly and closes the sheet", async () => {
    const onOpenChange = vi.fn();
    renderSheet(onOpenChange);

    await waitFor(() => {
      expect(screen.getByText("1 saved routine")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Empty workout/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/empty-workout");

    fireEvent.click(screen.getByRole("button", { name: /Free run/i }));
    expect(navigateMock).toHaveBeenCalledWith("/run?type=freerun");

    fireEvent.click(screen.getByRole("button", { name: /Circuit/i }));
    expect(navigateMock).toHaveBeenCalledWith("/circuit");
  });

  it("opens the Saved routines sheet on demand", async () => {
    const onOpenChange = vi.fn();
    renderSheet(onOpenChange);

    fireEvent.click(screen.getByRole("button", { name: /Saved routines/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(await screen.findByText("Hotel Dumbbell Pump")).toBeInTheDocument();
  });

  it("opens the Cross-training sheet on demand", async () => {
    const onOpenChange = vi.fn();
    renderSheet(onOpenChange);

    fireEvent.click(screen.getByRole("button", { name: /Cross-training/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(await screen.findByTestId("cross-training-sheet")).toHaveTextContent(
      "Cross-training 2026-12-15"
    );
  });
});
