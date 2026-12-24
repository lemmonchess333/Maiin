import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CustomFoodSheet from "../CustomFoodSheet";

const mocks = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }));

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("CustomFoodSheet", () => {
  it("saves a custom food with macros and optional fibre, then closes", async () => {
    const onSave = vi.fn().mockResolvedValue("saved");
    const onClose = vi.fn();

    render(<CustomFoodSheet open onClose={onClose} onSave={onSave} />);

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Protein oats" },
    });
    fireEvent.change(screen.getByLabelText("Serving"), {
      target: { value: "1 bowl" },
    });
    fireEvent.change(screen.getByLabelText("Calories (kcal)"), {
      target: { value: "420" },
    });
    fireEvent.change(screen.getByLabelText("Protein (g)"), {
      target: { value: "35" },
    });
    fireEvent.change(screen.getByLabelText("Carbs (g)"), {
      target: { value: "48" },
    });
    fireEvent.change(screen.getByLabelText("Fat (g)"), {
      target: { value: "9" },
    });
    fireEvent.change(screen.getByLabelText("Fibre (g)"), {
      target: { value: "8" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save food" }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        name: "Protein oats",
        servingSize: "1 bowl",
        calories: 420,
        protein: 35,
        carbs: 48,
        fat: 9,
        fiber: 8,
      })
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("supports Save & log when provided", async () => {
    const onSave = vi.fn().mockResolvedValue("saved");
    const onSaveAndLog = vi.fn().mockResolvedValue("saved");
    const onClose = vi.fn();

    render(
      <CustomFoodSheet
        open
        onClose={onClose}
        onSave={onSave}
        onSaveAndLog={onSaveAndLog}
      />
    );

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Recovery shake" },
    });
    fireEvent.change(screen.getByLabelText("Calories (kcal)"), {
      target: { value: "260" },
    });
    fireEvent.change(screen.getByLabelText("Protein (g)"), {
      target: { value: "30" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save & log" }));

    await waitFor(() => expect(onSaveAndLog).toHaveBeenCalledOnce());
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps the sheet open and shows an error when the name is already taken", async () => {
    const onSave = vi.fn().mockResolvedValue("taken");
    const onClose = vi.fn();

    render(<CustomFoodSheet open onClose={onClose} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Protein oats" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save food" }));

    // Under the name it is about, and gone once the name is changed.
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Protein oats is already in your pantry."
    );
    expect(mocks.toast.error).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    const field = screen.getByLabelText("Name");
    expect(field).toHaveAccessibleDescription(
      "Protein oats is already in your pantry."
    );
    fireEvent.change(field, { target: { value: "Protein oats 2" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("blocks invalid negative figures before saving", () => {
    const onSave = vi.fn();
    render(<CustomFoodSheet open onClose={vi.fn()} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Oats" },
    });
    fireEvent.change(screen.getByLabelText("Protein (g)"), {
      target: { value: "-4" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Enter 0 or more.");
    expect(screen.getByRole("button", { name: "Save food" })).toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
  });
});
