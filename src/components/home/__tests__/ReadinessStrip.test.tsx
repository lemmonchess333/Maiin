import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import ReadinessStrip from "../ReadinessStrip";
import { readinessFor, type ReadinessInput } from "@/lib/readiness";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

afterEach(cleanup);

const quiet: ReadinessInput = {
  feel: null,
  hardRunYesterday: false,
  legDayYesterday: false,
  todayLoadsLegs: false,
  todayHardRun: false,
  body: null,
};

function draw(
  input: ReadinessInput,
  onConnectBody: (() => Promise<void>) | null = null
) {
  const onFeel = vi.fn();
  const onEasier = vi.fn();
  const rendered = render(
    <ReadinessStrip
      readiness={readinessFor(input)}
      feel={input.feel}
      onFeel={onFeel}
      onEasier={onEasier}
      easierSummary="one set less per lift, lighter loads"
      onConnectBody={onConnectBody}
    />
  );
  return { ...rendered, onFeel, onEasier };
}

describe("ReadinessStrip", () => {
  it("renders nothing on a normal day when no objective signal fired", () => {
    const { container } = draw(quiet);
    expect(container).toBeEmptyDOMElement();
    expect(
      screen.queryByRole("group", { name: "How do you feel today?" })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Good" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tired" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rough" })).toBeNull();
  });

  it("says the word and its fact, offers the easier session, and lets a stored answer clear", () => {
    const { onFeel, onEasier } = draw({ ...quiet, feel: "tired" });
    expect(screen.getByText("Steady")).toBeInTheDocument();
    expect(screen.getByText(/You said you’re tired/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Go easier today · one set less per lift, lighter loads",
      })
    );
    expect(onEasier).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(onFeel).toHaveBeenCalledWith(null);
  });

  it("a Ready day offers no easier session", () => {
    draw({ ...quiet, feel: "good" });
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Go easier today/ })
    ).toBeNull();
  });

  it("a fact the app read has no Change: only a stored feel answer does", () => {
    draw({ ...quiet, hardRunYesterday: true, todayLoadsLegs: true });
    expect(screen.getByText("Steady")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    expect(
      screen.getByRole("button", { name: /Go easier today/ })
    ).toBeInTheDocument();
  });

  it("offers Pro on the phone sleep and heart once even with no readiness signal, and a free account nothing", () => {
    const connect = vi.fn(() => Promise.resolve());
    draw(quiet, connect);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Add sleep and heart from Apple Health",
      })
    );
    expect(connect).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("How do you feel today?")).toBeNull();
  });

  it("has no Apple Health link without the Pro connect", () => {
    draw(quiet);
    expect(screen.queryByRole("button", { name: /Apple Health/ })).toBeNull();
  });
});
