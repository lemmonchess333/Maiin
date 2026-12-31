import { beforeEach, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
  useAuth: () => ({ profile: { uid: "u1", distanceUnit: "km" } }),
}));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import ShoesManager from "../ShoesManager";
import { Timestamp } from "firebase/firestore";
import { toast } from "@/lib/toast";
import { savedRunDoc } from "@/test/sessionFixtures";
import { parseLocalDate } from "@/lib/dateHelpers";
import {
  failNextFirestore,
  readDoc,
  resetFirestore,
  seedFirestore,
  unfiredFailures,
  writeLog,
} from "@/test/firestoreHarness";

beforeEach(() => {
  resetFirestore();
  vi.clearAllMocks();
});

it("reports a rejected default change, preserves the choice, and lets the user retry", async () => {
  seedFirestore({
    "users/u1/shoes/a": { name: "A", isDefault: true },
    "users/u1/shoes/b": { name: "B", isDefault: false },
  });
  render(<ShoesManager />);
  await screen.findByText("B");
  failNextFirestore("commit", { code: "unavailable" });
  fireEvent.click(screen.getAllByTitle("Set as default")[1]);
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t change your default shoe. Try again."
    )
  );
  expect(unfiredFailures()).toEqual([]);
  expect(readDoc("users/u1/shoes/a")).toMatchObject({ isDefault: true });
  expect(readDoc("users/u1/shoes/b")).toMatchObject({ isDefault: false });

  fireEvent.click(screen.getAllByTitle("Set as default")[1]);
  await waitFor(() =>
    expect(readDoc("users/u1/shoes/b")).toMatchObject({ isDefault: true })
  );
  expect(readDoc("users/u1/shoes/a")).toMatchObject({ isDefault: false });
  expect(toast.error).toHaveBeenCalledTimes(1);
});

/* Adding a shoe awaited its write with no catch and no busy state: a
   refused write was an unhandled rejection with the form left open and
   nothing said, a double tap wrote two shoes, and the input's `min` did
   not stop a typed 0 or negative limit, which flagged the shoe as worn out
   on its first run. */
function openAddForm(name: string, replaceAt: string) {
  fireEvent.click(screen.getByRole("button", { name: "Add your shoes" }));
  fireEvent.change(screen.getByLabelText("Shoe name"), {
    target: { value: name },
  });
  fireEvent.change(screen.getByLabelText("Replace at"), {
    target: { value: replaceAt },
  });
}

it("before the first pair, says what the page is for with one way to add them", async () => {
  render(<ShoesManager />);
  await screen.findByText("No shoes added yet");
  expect(
    screen.getByText(/so you know when to replace them/)
  ).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Add your shoes" }));
  expect(screen.getByLabelText("Shoe name")).toBeInTheDocument();
  // The form can be put away again.
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(screen.queryByLabelText("Shoe name")).toBeNull();
  expect(screen.getByText("No shoes added yet")).toBeInTheDocument();
});

it("does not say none were added once every pair is retired", async () => {
  seedFirestore({ "users/u1/shoes/a": { name: "A", retired: true } });
  render(<ShoesManager />);
  expect(await screen.findByText("No shoes in use")).toBeInTheDocument();
  expect(screen.queryByText("No shoes added yet")).toBeNull();
});

// The fake logs an addDoc as the `set` of its new document.
const addedShoes = () =>
  writeLog().filter(
    (w) => w.op === "set" && w.path.startsWith("users/u1/shoes/")
  );

it("says so when adding a shoe fails, and keeps the form", async () => {
  render(<ShoesManager />);
  await screen.findByText("No shoes added yet");
  openAddForm("Pegasus 41", "");
  failNextFirestore("addDoc", { code: "permission-denied" });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t add the shoe. Try again."
    )
  );
  expect(unfiredFailures()).toEqual([]);
  expect(screen.getByLabelText("Shoe name")).toHaveValue("Pegasus 41");
});

it("refuses a replace-at below the floor, and writes nothing", async () => {
  render(<ShoesManager />);
  await screen.findByText("No shoes added yet");
  openAddForm("Pegasus 41", "-100");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  // Under the field it is about, and gone once the figure is changed.
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Enter at least 50 km."
  );
  expect(screen.getByLabelText("Replace at")).toBeInvalid();
  expect(toast.error).not.toHaveBeenCalled();
  expect(addedShoes()).toEqual([]);
  fireEvent.change(screen.getByLabelText("Replace at"), {
    target: { value: "500" },
  });
  expect(screen.queryByRole("alert")).toBeNull();
});

it("writes one shoe for a double tap on Save", async () => {
  render(<ShoesManager />);
  await screen.findByText("No shoes added yet");
  openAddForm("Pegasus 41", "600");
  const save = screen.getByRole("button", { name: "Save" });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(addedShoes()).toHaveLength(1));
  expect(toast.error).not.toHaveBeenCalled();
});

it("requires confirmation before retiring and reports a rejected retireShoe write without an unhandled rejection", async () => {
  seedFirestore({
    "users/u1/shoes/a": {
      name: "Pegasus 41",
      isDefault: false,
      totalKm: 120,
      maxKm: 600,
    },
  });
  render(<ShoesManager />);
  await screen.findByText("Pegasus 41");
  fireEvent.click(screen.getByTitle("Retire shoe"));
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByText("Retire Pegasus 41?")).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(readDoc("users/u1/shoes/a")).toMatchObject({ name: "Pegasus 41" });

  failNextFirestore("updateDoc", { code: "unavailable" });
  fireEvent.click(screen.getByTitle("Retire shoe"));
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Retire shoe",
    })
  );
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t retire the shoe. Try again."
    )
  );
  expect(unfiredFailures()).toEqual([]);
});

it("brings a retired pair back into use, and says it can when retiring", async () => {
  seedFirestore({
    "users/u1/shoes/a": {
      name: "Pegasus 41",
      brand: "Nike",
      retired: true,
      totalKm: 412.4,
      maxKm: 600,
    },
  });
  render(<ShoesManager />);
  const row = (await screen.findByText("Pegasus 41")).closest("li")!;
  expect(row).toHaveTextContent("412 km");
  failNextFirestore("updateDoc", { code: "unavailable" });
  fireEvent.click(screen.getByRole("button", { name: "Use Pegasus 41 again" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t bring the shoe back. Try again."
    )
  );
  fireEvent.click(screen.getByRole("button", { name: "Use Pegasus 41 again" }));
  expect(await screen.findByTitle("Retire shoe")).toBeInTheDocument();
  expect(readDoc("users/u1/shoes/a")).toMatchObject({
    retired: false,
    totalKm: 412.4,
  });
  expect(screen.queryByText("Retired")).toBeNull();
  fireEvent.click(screen.getByTitle("Retire shoe"));
  expect(
    within(screen.getByRole("alertdialog")).getByText(
      /You can use them again whenever you like/
    )
  ).toBeInTheDocument();
});

it.each([
  [
    2,
    "Recalculated mileage from 1 run. 2 older runs had no shoe saved, so they weren’t counted.",
  ],
  [
    1,
    "Recalculated mileage from 1 run. 1 older run had no shoe saved, so it wasn’t counted.",
  ],
  [0, "Recalculated mileage from 1 run."],
])("says which runs a recalculation left out (%i)", async (older, message) => {
  seedFirestore({
    "users/u1/shoes/a": {
      name: "A",
      isDefault: true,
      addedAt: Timestamp.fromDate(parseLocalDate("2026-06-10")),
    },
    "users/u1/runs/after": savedRunDoc("2026-06-11", {
      distance: 5000,
      duration: 1500,
    }),
    ...Object.fromEntries(
      Array.from({ length: older }, (_, i) => [
        `users/u1/runs/before${i}`,
        savedRunDoc("2025-02-01", { distance: 8000, duration: 2400 }),
      ])
    ),
  });
  render(<ShoesManager />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Recalculate from your runs" })
  );
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith(message));
});
