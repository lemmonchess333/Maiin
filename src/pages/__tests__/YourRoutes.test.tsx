import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: { preferredDistanceUnit: "km" },
  }),
  useUid: () => "u1",
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import YourRoutes from "../YourRoutes";
import {
  delayListeners,
  flushSnapshots,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";
import { localDateString } from "@/lib/dateHelpers";

const routePreview = [
  { lat: 51.5, lon: 0 },
  { lat: 51.51, lon: 0.01 },
  { lat: 51.5, lon: 0.02 },
];
/** Runs `from` to `to`, one a day back from today; the thirtieth is longest. */
const runs = (from: number, to: number) =>
  Object.fromEntries(
    Array.from({ length: to - from }, (_, k) => {
      const back = from + k;
      const day = new Date();
      day.setDate(day.getDate() - back);
      return [
        `users/u1/runs/r${String(back).padStart(3, "0")}`,
        savedRunDoc(localDateString(day), {
          distance: back === 30 ? 25000 : 5000,
          routePreview,
        }),
      ];
    })
  );
const routes = () => screen.queryAllByRole("link", { name: /km, / });
const open = () =>
  render(
    <MemoryRouter>
      <YourRoutes />
    </MemoryRouter>
  );

beforeEach(resetFirestore);
afterEach(cleanup);

describe("Your routes", () => {
  it("draws every run with a trace, marks the longest, and counts the rest in words", async () => {
    seedFirestore({
      "users/u1/runs/a": savedRunDoc("2026-10-27", {
        distance: 5000,
        routePreview,
      }),
      "users/u1/runs/b": savedRunDoc("2026-10-20", {
        distance: 12000,
        routePreview,
      }),
      "users/u1/runs/belt": savedRunDoc("2026-10-19", { distance: 6000 }),
    });
    open();
    const links = await screen.findAllByRole("link", { name: /km, / });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/run/a",
      "/run/b",
    ]);
    expect(links[1]).toHaveAccessibleName(/your longest$/);
    expect(
      await screen.findByText(/2 routes.*17 km.*1 run with no route/)
    ).toBeInTheDocument();
  });

  it("says what will be here, and how to bring runs in, on day one", async () => {
    open();
    expect(
      await screen.findByText("Your routes appear here")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Add runs from another app" })
    ).toHaveAttribute("href", "/settings/account");
  });

  it("draws the runs a phone holds, and counts them once the server has answered", async () => {
    seedFirestore(runs(0, 12));
    setSnapshotMetadata("users/u1/runs", { fromCache: true });
    open();
    await flushSnapshots();
    expect(routes()).toHaveLength(12);
    expect(screen.queryByText(/12 routes/)).toBeNull();
    expect(screen.queryByRole("link", { name: /your longest$/ })).toBeNull();

    seedFirestore(runs(12, 45));
    await act(async () =>
      setSnapshotMetadata("users/u1/runs", { fromCache: false })
    );
    await flushSnapshots();
    expect(screen.getByText(/45 routes/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /your longest$/ })).toHaveAttribute(
      "href",
      "/run/r030"
    );
  });

  it("offline, counts what the phone holds", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    seedFirestore(runs(0, 12));
    setSnapshotMetadata("users/u1/runs", { fromCache: true });
    open();
    await flushSnapshots();
    expect(screen.getByText(/12 routes/)).toBeInTheDocument();
    online.mockRestore();
  });

  it("keeps the routes on screen while Show more reads", async () => {
    seedFirestore(runs(0, 100));
    open();
    await flushSnapshots();
    expect(routes()).toHaveLength(60);

    delayListeners(60);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await flushSnapshots();
    expect(routes()).toHaveLength(60);
    expect(screen.getByText(/Latest 60 routes/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Show more/ })).toBeDisabled();

    await waitFor(() => expect(routes()).toHaveLength(100));
    expect(screen.queryByRole("button", { name: /Show more/ })).toBeNull();
    expect(screen.getByText(/100 routes/)).toBeInTheDocument();
  });
});
