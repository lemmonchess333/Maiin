/**
 * Runs from Apple Health on Home (Run31): one row at a time, and what
 * each tap does. The flow's own rules have their suite
 * (healthRunFlow.test.ts); here the state is handed in and the steps are
 * spies, so what is asserted is what a person sees and what is asked for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { HealthRunsState } from "@/lib/healthRunFlow";
import type { HealthRunCandidate } from "@/lib/healthRunRecord";

const flow = vi.hoisted(() => ({
  state: null as unknown as HealthRunsState,
  look: vi.fn(),
  answer: vi.fn(),
  turnOff: vi.fn(),
  acknowledge: vi.fn(),
  dropSample: vi.fn(),
  deleteSession: vi.fn(),
}));
vi.mock("@/hooks/useHealthRuns", () => ({
  useHealthRuns: () => flow.state,
  loadHealthRunSteps: async () => ({
    lookForHealthRuns: flow.look,
    answerHealthRuns: flow.answer,
  }),
}));
vi.mock("@/lib/healthRunFlow", () => ({
  turnOffHealthRuns: flow.turnOff,
  acknowledgeAddedHealthRuns: flow.acknowledge,
  dropSampleRun: flow.dropSample,
}));
vi.mock("@/lib/sessionDelete", () => ({
  deleteLoggedSession: flow.deleteSession,
}));
vi.mock("@/lib/auth", () => ({
  useUid: () => "ana",
  useAuth: () => ({ profile: { weightKg: 70 } }),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() })
);
vi.mock("@/lib/toast", () => ({ toast }));

import HealthRunsRow from "../HealthRunsRow";

const DAY = 86_400_000;
const id = (n: number) =>
  `5f0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;
function candidate(
  n: number,
  over: Partial<HealthRunCandidate> = {}
): HealthRunCandidate {
  const startedAt = Date.now() - n * DAY;
  return {
    runId: `health-${id(n)}`,
    workoutId: id(n),
    startedAt,
    finishedAt: startedAt + 26 * 60_000,
    distance: 5000,
    duration: 1500,
    sourceName: "Ana’s Apple Watch",
    sourceId: "com.apple.health.9F1C",
    recordedByDevice: true,
    typedByHand: false,
    indoor: false,
    ...over,
  };
}
const added = (n: number) => {
  const run = candidate(n);
  return {
    runId: run.runId,
    distance: run.distance,
    startedAt: run.startedAt,
    sourceName: run.sourceName,
    recordedByDevice: true,
  };
};

function stand(next: Partial<HealthRunsState>) {
  flow.state = {
    uid: "ana",
    phase: "unknown",
    sample: false,
    found: [],
    added: [],
    ...next,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  stand({});
});
afterEach(cleanup);

describe("who sees a row", () => {
  it.each(["unknown", "unavailable", "waiting", "watching", "off"] as const)(
    "nobody while %s with nothing to say",
    (phase) => {
      stand({ phase });
      const { container } = render(<HealthRunsRow runner />);
      expect(container).toBeEmptyDOMElement();
    }
  );

  it("the offer is for someone whose plan has running", () => {
    stand({ phase: "offer" });
    const { container, rerender } = render(<HealthRunsRow runner={false} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<HealthRunsRow runner />);
    expect(
      screen.getByRole("button", { name: /Add your runs from Apple Health/ })
    ).toBeInTheDocument();
  });
});

describe("the offer", () => {
  beforeEach(() => stand({ phase: "offer" }));

  it("tapping it looks for runs, and opens the question on what was found", async () => {
    flow.look.mockImplementation(async () => {
      stand({ phase: "found", found: [candidate(2), candidate(1)] });
      return { outcome: "found" };
    });
    const { rerender } = render(<HealthRunsRow runner />);
    fireEvent.click(
      screen.getByRole("button", { name: /Add your runs from Apple Health/ })
    );
    await waitFor(() =>
      expect(flow.look).toHaveBeenCalledWith("ana", { weightKg: 70 })
    );
    rerender(<HealthRunsRow runner />);
    expect(
      await screen.findByRole("dialog", { name: "Found 2 runs. Add them?" })
    ).toBeInTheDocument();
  });

  it("says so when Health holds no run yet", async () => {
    flow.look.mockResolvedValue({ outcome: "none", on: false });
    render(<HealthRunsRow runner />);
    fireEvent.click(
      screen.getByRole("button", { name: /Add your runs from Apple Health/ })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.stringMatching(/^No runs found in Apple Health/)
      )
    );
  });

  it("says so when Health could not be read", async () => {
    flow.look.mockResolvedValue({ outcome: "unreadable" });
    render(<HealthRunsRow runner />);
    fireEvent.click(
      screen.getByRole("button", { name: /Add your runs from Apple Health/ })
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t read Apple Health. Try again."
      )
    );
  });

  it("✕ is no, and says where to turn it on", () => {
    render(<HealthRunsRow runner />);
    fireEvent.click(
      screen.getByRole("button", { name: "Don’t add runs from Apple Health" })
    );
    expect(flow.turnOff).toHaveBeenCalledWith("ana");
    expect(toast).toHaveBeenCalledWith(
      "Not added. You can turn this on in Settings, Apple Health."
    );
    expect(flow.look).not.toHaveBeenCalled();
  });

  it("only says what is happening while Health is read", () => {
    stand({ phase: "looking" });
    render(<HealthRunsRow runner />);
    expect(
      screen.getByRole("button", { name: /Looking for runs…/ })
    ).toBeDisabled();
  });
});

describe("the question", () => {
  const found = [
    candidate(4, { sourceName: "Health", recordedByDevice: false }),
    candidate(2),
    candidate(1),
  ];
  beforeEach(() => stand({ phase: "found", found }));
  const open = () => {
    render(<HealthRunsRow runner={false} />);
    fireEvent.click(
      screen.getByRole("button", { name: /Found 3 runs\. Add them\?/ })
    );
    return screen.findByRole("dialog", { name: "Found 3 runs. Add them?" });
  };

  it("waits on Home, for a runner or not, and names each run", async () => {
    const dialog = await open();
    expect(dialog).toHaveTextContent("5.0 km run");
    expect(dialog).toHaveTextContent("25:00 · Ana’s Apple Watch");
    // The one no device recorded says what it counts toward.
    expect(dialog).toHaveTextContent("25:00 · Health · Counts for you only");
    expect(dialog).toHaveTextContent(
      "A run typed in or from another app counts for you, not in leagues or challenges."
    );
  });

  it("yes adds them and says how many", async () => {
    flow.answer.mockResolvedValue(3);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add 3 runs" }));
    await waitFor(() =>
      expect(flow.answer).toHaveBeenCalledWith("ana", true, 70)
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("3 runs added")
    );
  });

  it("no adds none and says where to turn it on", async () => {
    flow.answer.mockResolvedValue(0);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "No thanks" }));
    await waitFor(() =>
      expect(flow.answer).toHaveBeenCalledWith("ana", false, 70)
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Not added. You can turn this on in Settings, Apple Health."
      )
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("stays open, and says so, when the runs could not be added", async () => {
    flow.answer.mockResolvedValue(null);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add 3 runs" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t add your runs. Try again."
      )
    );
    expect(
      screen.getByRole("dialog", { name: "Found 3 runs. Add them?" })
    ).toBeInTheDocument();
  });

  it("says a sample is a sample", async () => {
    stand({ phase: "found", found, sample: true });
    flow.answer.mockResolvedValue(3);
    const dialog = await open();
    expect(dialog).toHaveTextContent(
      "A sample. Apple Health is read in the iPhone app."
    );
    fireEvent.click(screen.getByRole("button", { name: "Add 3 runs" }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "A sample: on your iPhone this adds your runs."
      )
    );
  });
});

describe("a run that arrived by itself", () => {
  beforeEach(() => stand({ phase: "watching", added: [added(1)] }));

  it("is said on Home in one line, naming the run", () => {
    render(<HealthRunsRow runner />);
    const row = screen.getByRole("button", { name: /Added from Apple Health/ });
    expect(row).toHaveTextContent(/^Added from Apple Health5\.0 km run · /);
  });

  it("is counted when there is more than one", () => {
    stand({ phase: "watching", added: [added(2), added(1)] });
    render(<HealthRunsRow runner />);
    expect(
      screen.getByRole("button", { name: /Added from Apple Health/ })
    ).toHaveTextContent("2 runs");
  });

  it("✕ and Done both mean Home has said it", async () => {
    render(<HealthRunsRow runner />);
    fireEvent.click(screen.getByRole("button", { name: "Hide this" }));
    expect(flow.acknowledge).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: /Added from Apple Health/ })
    );
    await screen.findByRole("dialog", { name: "Added from Apple Health" });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(flow.acknowledge).toHaveBeenCalledTimes(2);
    expect(flow.deleteSession).not.toHaveBeenCalled();
  });

  it("can be removed, after a confirm that says it stays in Health", async () => {
    flow.deleteSession.mockResolvedValue(undefined);
    render(<HealthRunsRow runner />);
    fireEvent.click(
      screen.getByRole("button", { name: /Added from Apple Health/ })
    );
    await screen.findByRole("dialog", { name: "Added from Apple Health" });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(flow.deleteSession).not.toHaveBeenCalled();
    const confirm = await screen.findByRole("alertdialog", {
      name: "Remove this run?",
    });
    expect(confirm).toHaveTextContent("stays in Apple Health");
    fireEvent.click(
      Array.from(confirm.querySelectorAll("button")).find(
        (button) => button.textContent === "Remove"
      )!
    );
    await waitFor(() =>
      expect(flow.deleteSession).toHaveBeenCalledWith({
        uid: "ana",
        kind: "run",
        id: added(1).runId,
      })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Run removed. It stays in Apple Health."
      )
    );
  });

  it("a sample run is only taken off the line: nothing was saved to delete", async () => {
    stand({ phase: "unavailable", sample: true, added: [added(1)] });
    render(<HealthRunsRow runner />);
    fireEvent.click(
      screen.getByRole("button", { name: /Added from Apple Health/ })
    );
    await screen.findByRole("dialog", { name: "Added from Apple Health" });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    const confirm = await screen.findByRole("alertdialog", {
      name: "Remove this run?",
    });
    fireEvent.click(
      Array.from(confirm.querySelectorAll("button")).find(
        (button) => button.textContent === "Remove"
      )!
    );
    await waitFor(() =>
      expect(flow.dropSample).toHaveBeenCalledWith("ana", added(1).runId)
    );
    expect(flow.deleteSession).not.toHaveBeenCalled();
  });
});
