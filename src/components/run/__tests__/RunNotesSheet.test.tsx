// @vitest-environment jsdom
/**
 * Adding notes to a saved run from its page. A run finished with no signal
 * is still only on this phone, and its notes used to be sent on their own:
 * they could reach the server before the run did and be refused after the
 * sheet had said they were saved. They now wait behind the run.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: { uid: "u1" } },
  db: {},
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import {
  readDoc,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import {
  flushQueue,
  pendingDocumentWrites,
  queueDurableWrite,
} from "@/lib/offlineQueue";
import { db } from "@/lib/firebase";
import { toast } from "@/lib/toast";
import RunNotesSheet from "@/components/run/RunNotesSheet";

const RUNS = "users/u1/runs";
const RUN = { date: "2026-10-03", distance: 5000, duration: 1500, notes: null };

function connection(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

function writeNotes(runId: string, notes: string) {
  const onSaved = vi.fn();
  render(
    <RunNotesSheet
      open
      onOpenChange={() => {}}
      uid="u1"
      runId={runId}
      initialNotes=""
      initialEffort={null}
      onSaved={onSaved}
    />
  );
  fireEvent.change(screen.getByRole("textbox"), { target: { value: notes } });
  fireEvent.click(screen.getByText("About right"));
  fireEvent.click(screen.getByRole("button", { name: /save/i }));
  return onSaved;
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  connection(true);
});

describe("RunNotesSheet", () => {
  it("keeps the notes behind a run that has not left the phone", async () => {
    connection(false);
    queueDurableWrite("u1", RUNS, "r-1", RUN);
    const onSaved = writeNotes("r-1", "Windy by the river");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());

    expect(
      pendingDocumentWrites("u1", RUNS).filter((entry) => entry.id === "r-1")
    ).toMatchObject([
      { data: { distance: 5000 } },
      {
        merge: true,
        data: { notes: "Windy by the river", relativeEffort: "matched" },
      },
    ]);
    expect(readDoc(`${RUNS}/r-1`)).toBeUndefined();
    expect(toast.success).toHaveBeenCalledWith("Run notes saved on this phone");

    // Back in signal: the run lands first and the notes land on it.
    connection(true);
    await flushQueue(db, "u1");
    expect(readDoc(`${RUNS}/r-1`)).toMatchObject({
      distance: 5000,
      notes: "Windy by the river",
      relativeEffort: "matched",
    });
    expect(pendingDocumentWrites("u1", RUNS)).toEqual([]);
  });

  it("saves the notes with signal while the run is still on its way", async () => {
    queueDurableWrite("u1", RUNS, "r-1", RUN);
    const onSaved = writeNotes("r-1", "Windy by the river");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    await waitFor(() =>
      expect(readDoc(`${RUNS}/r-1`)).toMatchObject({
        distance: 5000,
        notes: "Windy by the river",
      })
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("writes to the run itself once it is in the account", async () => {
    seedFirestore({ [`${RUNS}/r-1`]: RUN });
    const onSaved = writeNotes("r-1", "Windy by the river");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(readDoc(`${RUNS}/r-1`)).toMatchObject({
      distance: 5000,
      notes: "Windy by the river",
      relativeEffort: "matched",
    });
    expect(pendingDocumentWrites("u1", RUNS)).toEqual([]);
    expect(toast.success).toHaveBeenCalledWith("Run notes saved");
  });
});
