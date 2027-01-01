/**
 * The owner's list of moderators: who they are, Remove behind a question, and
 * "Add a moderator", which says whose account it found before it saves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const h = vi.hoisted(() => ({ list: vi.fn(), set: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ functions: {} }));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ blocked: new Set() }),
}));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) =>
    ({ listModerators: h.list, setModerator: h.set })[name],
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "@/lib/toast";
import Moderators from "../Moderators";

const PRIYA = { uid: "priya", displayName: "Priya Shah", photoURL: null };
const MO = {
  uid: "mo",
  displayName: "Mo Farrow",
  photoURL: null,
  addedAt: new Date(2026, 11, 28, 12).getTime(),
};
const OFFLINE = Object.assign(new Error("internal"), {
  code: "functions/internal",
});
const refused = (message: string) =>
  Object.assign(new Error(message), { code: "functions/failed-precondition" });

const page = async (moderators: unknown[] = [MO]) => {
  h.list.mockResolvedValue({ data: { moderators } });
  const view = render(<Moderators version={0} />);
  await act(async () => {});
  return view;
};
const box = () =>
  screen.getByRole("textbox", { name: "Email or profile link" });
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const press = async (name: string | RegExp, within_?: HTMLElement) => {
  await act(async () => {
    fireEvent.click(
      (within_ ? within(within_) : screen).getByRole("button", { name })
    );
  });
};
const question = () => screen.getByRole("alertdialog");
const names = () =>
  screen.queryAllByRole("listitem").map((row) => row.textContent);
const heading = () =>
  screen.getByRole("heading", { name: "Moderators" }).parentElement;

beforeEach(() => {
  h.list.mockReset();
  h.set.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
});
afterEach(() => cleanup());

describe("the list", () => {
  it("shows each with their name, the day they were added and Remove", async () => {
    await page([MO, { ...PRIYA, displayName: null, addedAt: null }]);
    expect(names()[0]).toContain("Mo Farrow");
    expect(names()[0]).toContain("Added 28 Dec 2026");
    // Without a name, the uid tells one from another.
    expect(names()[1]).toContain("(no name)priya");
    expect(
      screen.getByRole("button", { name: "Remove Mo Farrow as a moderator" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove priya as a moderator" })
    ).toBeInTheDocument();
  });

  it("says there are none, and what one could do", async () => {
    await page([]);
    expect(screen.getByText("There are no moderators yet.")).toBeVisible();
    expect(box()).toHaveAccessibleDescription(
      /everything on this page except see or change this list/
    );
  });

  it("says when it couldn't be read, and reads again when asked", async () => {
    h.list.mockRejectedValue(OFFLINE);
    const { rerender } = render(<Moderators version={0} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Check your connection and try again."
    );
    h.list.mockResolvedValue({ data: { moderators: [MO] } });
    rerender(<Moderators version={1} />);
    expect(await screen.findByText("Mo Farrow")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("adding one", () => {
  const find = async () => {
    h.set.mockResolvedValueOnce({ data: { person: PRIYA } });
    type(" Priya@Example.com ");
    await press("Find account");
  };

  it("asks by name before anything is saved, and Cancel saves nothing", async () => {
    await page();
    await find();
    expect(h.set).toHaveBeenCalledTimes(1);
    expect(h.set).toHaveBeenCalledWith({
      action: "find",
      who: " Priya@Example.com ",
    });
    expect(question()).toHaveAccessibleName("Make Priya Shah a moderator?");

    await press("Cancel", question());
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.set).toHaveBeenCalledTimes(1);
    expect(names()).toHaveLength(1);
  });

  it("puts them at the top, empties the box and moves to the list", async () => {
    await page();
    await find();
    h.set.mockResolvedValueOnce({
      data: { moderator: { ...PRIYA, addedAt: MO.addedAt } },
    });
    await press("Make moderator", question());

    expect(h.set).toHaveBeenLastCalledWith({ action: "add", uid: "priya" });
    expect(names().map((text) => text?.includes("Priya Shah"))).toEqual([
      true,
      false,
    ]);
    expect(box()).toHaveValue("");
    expect(toast.success).toHaveBeenCalledWith("Priya Shah can moderate now.");
    expect(heading()).toHaveFocus();
  });

  it("adds once on two taps at once", async () => {
    await page();
    await find();
    let answer = (_: unknown) => {};
    h.set.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const yes = within(question()).getByRole("button", {
      name: "Make moderator",
    });
    await act(async () => {
      fireEvent.click(yes);
      fireEvent.click(yes);
    });
    expect(h.set).toHaveBeenCalledTimes(2); // the find, and one add
    await act(async () =>
      answer({ data: { moderator: { ...PRIYA, addedAt: 1 } } })
    );
    expect(names()).toHaveLength(2);
  });

  it("shows one row for someone already there", async () => {
    await page([{ ...PRIYA, addedAt: 1 }, MO]);
    await find();
    h.set.mockResolvedValueOnce({
      data: { moderator: { ...PRIYA, addedAt: 1 } },
    });
    await press("Make moderator", question());
    expect(names()).toHaveLength(2);
  });

  it.each([
    [
      "the server's own words",
      refused("They’re already a moderator."),
      /^They’re already/,
    ],
    ["no connection", OFFLINE, /Check your connection/],
  ])(
    "says why under the box, with %s, and keeps what was typed",
    async (_what, error, words) => {
      await page();
      h.set.mockRejectedValueOnce(error);
      type("mo@example.com");
      await press("Find account");
      expect(screen.getByRole("alert")).toHaveTextContent(words);
      expect(box()).toHaveAccessibleDescription(words);
      expect(box()).toBeInvalid();
      expect(box()).toHaveValue("mo@example.com");
      expect(screen.queryByRole("alertdialog")).toBeNull();

      type("m@example.com");
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );

  it("says so when it went wrong after the question", async () => {
    await page();
    await find();
    h.set.mockRejectedValueOnce(refused("That account is being deleted."));
    await press("Make moderator", question());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That account is being deleted."
    );
    expect(names()).toHaveLength(1);
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("removing one", () => {
  const ask = () => press("Remove Mo Farrow as a moderator");

  it("asks, then takes the row away and moves to the list", async () => {
    await page();
    await ask();
    expect(question()).toHaveAccessibleName("Remove Mo Farrow as a moderator?");
    expect(h.set).not.toHaveBeenCalled();

    h.set.mockResolvedValueOnce({ data: { ok: true } });
    await press("Remove", question());
    expect(h.set).toHaveBeenCalledWith({ action: "remove", uid: "mo" });
    expect(screen.getByText("There are no moderators yet.")).toBeVisible();
    expect(toast.success).toHaveBeenCalledWith("Mo Farrow can’t moderate now.");
    expect(heading()).toHaveFocus();
  });

  it("keeps the row when it didn't go through", async () => {
    await page();
    await ask();
    h.set.mockRejectedValueOnce(OFFLINE);
    await press("Remove", question());
    expect(names()).toHaveLength(1);
    expect(toast.error).toHaveBeenCalledWith(
      "That didn’t go through. Check your connection and try again."
    );
  });
});
