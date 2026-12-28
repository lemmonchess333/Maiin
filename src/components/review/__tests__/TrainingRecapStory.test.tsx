/**
 * The recap of a month with too little in it to look back on looks forward,
 * and its button has to land on Train. It went to "/train", which is no
 * address here, and the app's catch-all sent it to Home. So the address is
 * checked against App.tsx's own routes, not one written twice.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { monthPeriod, type TrainingRecap } from "@/lib/trainingRecap";

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  useAuth: () => ({ user: { uid: "u1" }, profile: { uid: "u1" } }),
}));

import { TrainingRecapPages } from "../TrainingRecapStory";

const ONE_LIFT: TrainingRecap = {
  sessions: 1,
  lifts: 1,
  runs: 0,
  sessionsBefore: 0,
  metres: 0,
  tonnageKg: 1200,
  days: { "2026-11-03": { lift: true, run: false } },
  months: [],
  bestCount: 0,
  bests: [],
};

function Landed() {
  return <p>at {useLocation().pathname}</p>;
}

describe("a thin month's recap", () => {
  it("opens Train from See your next session", async () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter initialEntries={["/history"]}>
        <Routes>
          <Route
            path="/history"
            element={
              <TrainingRecapPages
                period={monthPeriod("2026-11-15")}
                recap={ONE_LIFT}
                onClose={onClose}
              />
            }
          />
          <Route path="*" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(
      screen.getByRole("button", { name: "See your next session" })
    );
    expect(onClose).toHaveBeenCalled();
    expect(await screen.findByText("at /program")).toBeInTheDocument();
    expect(readFileSync(resolve("src/App.tsx"), "utf8")).toContain(
      'path="/program"'
    );
  });
});
