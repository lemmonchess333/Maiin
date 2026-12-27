/** "Your January" is offered on the day it is, not the day Home was opened. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ today: "2027-01-30" }));
vi.mock("@/hooks/useLocalDateKey", () => ({ useLocalDateKey: () => h.today }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: { createdAt: { toMillis: () => Date.UTC(2026, 8, 1, 12) } },
  }),
}));

import TrainingRecapRow from "../TrainingRecapRow";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("comes with the new month to a Home left open over it", () => {
  const { rerender } = render(<TrainingRecapRow />);
  expect(screen.queryByRole("button")).toBeNull();
  h.today = "2027-02-01";
  rerender(<TrainingRecapRow />);
  expect(screen.getByRole("button", { name: /Your January/ })).toBeVisible();
});
