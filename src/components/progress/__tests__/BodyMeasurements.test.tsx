import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { AccountChangedError } from "@/lib/accountCall";
import { localDateString } from "@/lib/dateHelpers";
import { toast } from "@/lib/toast";
import {
  readMeasurements,
  commitMeasurement,
  MeasurementConflict,
} from "@/lib/bodyMeasurements";
import BodyMeasurements from "../BodyMeasurements";

vi.mock("@/lib/firebase", () => ({ auth: {}, db: {} }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn() } }));
vi.mock("@/lib/bodyMeasurements", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/bodyMeasurements")>()),
  readMeasurements: vi.fn(),
  commitMeasurement: vi.fn(),
}));

const first = { date: "2024-01-26", cm: { Waist: 82 }, revision: "a" };
const second = {
  date: "2024-02-03",
  cm: { Chest: 102, Waist: 85 },
  revision: "b",
};
const latest = {
  date: "2024-02-17",
  cm: { Chest: 101, Waist: 84.5 },
  revision: "c",
};
const show = () =>
  render(<BodyMeasurements uid="u" since="2024-02-01" unit="cm" />);
const click = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name }));

describe("Dated tape measurements", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  it("asks for consent before the first save and preserves input on error", async () => {
    vi.mocked(readMeasurements).mockResolvedValue([]);
    vi.mocked(commitMeasurement)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ...latest, date: localDateString() });
    show();
    await click("Add measurements");
    const input = await screen.findByLabelText("Waist (cm)");
    const save = screen.getByRole("button", { name: "Save measurements" });
    fireEvent.change(input, { target: { value: "84,5" } });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t confirm"
    );
    expect(input).toHaveValue("84,5");
    expect(commitMeasurement).toHaveBeenCalledWith(
      "u",
      localDateString(),
      null,
      { cm: { Waist: 84.5 }, agreed: true }
    );
    fireEvent.click(save);
    expect(await screen.findByText("Details")).toBeInTheDocument();
  });
  it("says nothing to the next account when the save was the last one’s", async () => {
    vi.mocked(readMeasurements).mockResolvedValue([]);
    vi.mocked(commitMeasurement).mockRejectedValueOnce(
      new AccountChangedError(true)
    );
    show();
    await click("Add measurements");
    fireEvent.change(await screen.findByLabelText("Waist (cm)"), {
      target: { value: "84" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    const save = screen.getByRole("button", { name: "Save measurements" });
    fireEvent.click(save);
    await waitFor(() => expect(commitMeasurement).toHaveBeenCalled());
    await waitFor(() => expect(save).toBeEnabled());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("compares only recorded sites on the two chosen dates", async () => {
    vi.mocked(readMeasurements).mockResolvedValue([latest, second, first]);
    show();
    await click("Compare");
    const table = await screen.findByRole("table");
    const start = screen.getByRole("combobox", { name: /Start/ });
    expect(start).toHaveValue(second.date);
    expect(within(table).getByText("−0.5")).toBeInTheDocument();
    fireEvent.change(start, { target: { value: first.date } });
    expect(within(table).getByText("+2.5")).toBeInTheDocument();
    expect(within(table).queryByText("−1")).toBeNull();
    expect(screen.getByText(/before this period/)).toBeInTheDocument();
  });
  it("never deletes when the selected day changes elsewhere", async () => {
    vi.mocked(readMeasurements)
      .mockResolvedValueOnce([latest])
      .mockResolvedValueOnce([]);
    vi.mocked(commitMeasurement).mockRejectedValue(new MeasurementConflict());
    show();
    await click("Details");
    await click("Edit measurements");
    await click("Delete this day");
    await screen.findByRole("alertdialog");
    expect(commitMeasurement).not.toHaveBeenCalled();
    await click("Delete");
    await waitFor(() =>
      expect(commitMeasurement).toHaveBeenCalledWith(
        "u",
        latest.date,
        latest,
        null
      )
    );
    await click("Reload measurements");
    expect(
      await screen.findByRole("button", { name: "Add measurements" })
    ).toBeInTheDocument();
  });
});
