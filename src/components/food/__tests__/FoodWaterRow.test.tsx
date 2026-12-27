/**
 * The Food diary's water row (Mob2, call 2): the day on screen's water,
 * the two everyday sizes one tap each, and Undo for the last tap. Driven
 * through the real hook on the one Firestore fake (ADR-0009).
 */
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u1" }, profile: {} }),
  useUid: () => "u1",
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import FoodWaterRow from "../FoodWaterRow";
import { flushWater } from "@/lib/waterActions";
import {
  readDoc,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { localDateString } from "@/lib/dateHelpers";

const YESTERDAY = localDateString(
  new Date(new Date().setDate(new Date().getDate() - 1))
);
const PATH = `users/u1/waterLog/${YESTERDAY}`;

/** The row's summary line, read whole: its figures sit in spans of their own. */
const line = (pattern: RegExp) => (_: string, el: Element | null) =>
  el?.hasAttribute("data-water-summary") === true &&
  pattern.test(el.textContent ?? "");

// Warm the lazy chunk outside the one-second DOM query timeout.
beforeAll(() => import("@/components/home/WaterSizeSheet"));

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
});
afterEach(async () => {
  await flushWater("u1");
  cleanup();
});

describe("FoodWaterRow", () => {
  it("adds water to the day on screen, and takes the last tap back", async () => {
    seedFirestore({ [PATH]: { ml: 500, targetMl: 2000 } });
    render(<FoodWaterRow date={YESTERDAY} />);
    expect(await screen.findByText(line(/of 2/))).toHaveTextContent(
      "500 ml of 2 L"
    );

    fireEvent.click(screen.getByRole("button", { name: "Add 250 ml" }));
    expect(screen.getByText(line(/·/))).toHaveTextContent(
      "+250 ml · 750 ml of 2 L"
    );
    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PATH)).toMatchObject({ ml: 750 });

    fireEvent.click(screen.getByRole("button", { name: "Undo 250 ml" }));
    await act(async () => {
      await flushWater("u1");
    });
    await waitFor(() =>
      expect(screen.getByText(line(/of 2/))).toHaveTextContent("500 ml of 2 L")
    );
    expect(readDoc(PATH)).toMatchObject({ ml: 500 });
  });

  it("offers the two everyday sizes", async () => {
    render(<FoodWaterRow date={YESTERDAY} />);
    expect(await screen.findByText(line(/of 2/))).toHaveTextContent(
      "0 ml of 2 L"
    );
    expect(screen.getByRole("button", { name: "Add 250 ml" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Add 500 ml" })).toBeEnabled();
  });

  it("says the day against its target, and fills the bar to it", async () => {
    seedFirestore({ [PATH]: { ml: 1500, targetMl: 2000 } });
    const { container } = render(<FoodWaterRow date={YESTERDAY} />);
    expect(await screen.findByText(line(/of 2/))).toHaveTextContent(
      "1.5 L of 2 L"
    );
    const fill = container.querySelector("[data-water-bar] > span");
    expect((fill as HTMLElement).style.width).toBe("75%");
  });

  it("says plainly once the target is met, with the bar full", async () => {
    seedFirestore({ [PATH]: { ml: 2500, targetMl: 2000 } });
    const { container } = render(<FoodWaterRow date={YESTERDAY} />);
    expect(await screen.findByText(line(/reached/))).toHaveTextContent(
      "2.5 L · 2 L reached"
    );
    const fill = container.querySelector("[data-water-bar] > span");
    expect((fill as HTMLElement).style.width).toBe("100%");
    expect(container.textContent).not.toMatch(/!/);
  });

  it("opens WaterSizeSheet when tapping the water summary to log custom sizes or inspect drinks", async () => {
    seedFirestore({ [PATH]: { ml: 500, targetMl: 2000 } });
    render(<FoodWaterRow date={YESTERDAY} />);
    expect(await screen.findByText(line(/of 2/))).toHaveTextContent(
      "500 ml of 2 L"
    );

    fireEvent.click(screen.getByRole("button", { name: /^Water/i }));
    expect(await screen.findByText("Other amount")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add 750 ml/i }));
    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PATH)).toMatchObject({ ml: 1250 });
  });
});

describe("Water detail", () => {
  it("links equal drinks to their own layers and restores the original receipt on its own date", async () => {
    const currentPath = "users/u1/waterLog/" + localDateString();
    const receipt = { delta: 250, at: 1670000000000 };
    seedFirestore({
      [PATH]: {
        ml: 500,
        targetMl: 2500,
        waterReceipts: { first: receipt, second: { ...receipt } },
      },
      [currentPath]: {
        ml: 750,
        targetMl: 2000,
        waterReceipts: { second: { delta: 750, at: receipt.at } },
      },
    });
    render(<FoodWaterRow date={YESTERDAY} />);
    expect(await screen.findByText(line(/of 2.5/))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Water/i }));
    const glass = await screen.findByRole("button", {
      name: "Select drink in glass",
    });
    fireEvent.click(glass.querySelector('[data-drink-id="second"]')!);
    const row = screen.getByRole("button", { pressed: true });
    fireEvent.click(
      within(row.closest("li")!).getByRole("button", { name: /^Remove 250 ml/ })
    );
    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PATH)).toMatchObject({
      ml: 250,
      waterReceipts: { first: receipt, second: { undone: true } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    expect(await screen.findByText("Today’s drinks")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(currentPath)).toMatchObject({ ml: 750 });
    expect(readDoc(PATH)).toMatchObject({
      ml: 500,
      targetMl: 2500,
      waterReceipts: { first: receipt, second: { ...receipt, undone: false } },
    });
  });
});
