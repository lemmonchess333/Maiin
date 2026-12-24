/** The offer behind "Score details" opens on the score that was tapped. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";
import ScoreLead from "../ScoreLead";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));

/** One scored window a week, the last ending today. */
function seedScores(scores: number[]) {
  seedFirestore(
    Object.fromEntries(
      scores.map((performanceIndex, i) => {
        const weekKey = localDateString(
          addLocalDays(new Date(), (i - scores.length + 1) * 7)
        );
        return [
          `users/u1/performance/${weekKey}`,
          {
            weekKey,
            performanceIndex,
            confidence: 0.9,
            breakdown: {
              liftLoadScore: 74,
              runLoadScore: 38,
              recoveryScore: 81,
              adherenceScore: 90,
            },
          },
        ];
      })
    )
  );
}

beforeEach(resetFirestore);
afterEach(cleanup);

it("leads with the person's score, its weeks and what it is made of", async () => {
  seedScores([50, 60, 70, 64]);
  render(<ScoreLead />);
  const card = await screen.findByRole("region", {
    name: "Your score, last 4 weeks",
  });
  expect(card).toHaveTextContent("64 out of 100");
  for (const part of ["Lift load74", "Run load38", "Recovery81", "Adherence90"])
    expect(card).toHaveTextContent(part);
  expect(card.querySelector("polyline")).not.toBeNull();
  expect(screen.queryByText("Example")).toBeNull();
});

it("with one week scored there is no line to draw, so it is an example", async () => {
  seedScores([64]);
  render(<ScoreLead />);
  await waitFor(() => expect(screen.getByText("Example")).toBeInTheDocument());
  expect(document.body).not.toHaveTextContent(/your score/i);
});
