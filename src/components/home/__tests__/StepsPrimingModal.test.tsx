import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import StepsPrimingModal from "../StepsPrimingModal";

describe("StepsPrimingModal", function () {
  it("asks once with Not now and Connect, and each answer reaches its handler", async function () {
    const onConnect = vi.fn(function () {
      return Promise.resolve();
    });
    const onDismiss = vi.fn();
    render(
      <StepsPrimingModal open onConnect={onConnect} onDismiss={onDismiss} />
    );

    expect(
      screen.getByRole("dialog", { name: "Check your activity level" })
    ).toBeInTheDocument();
    // It says what the steps are for: the offer on Food (Q31), not a
    // count on Home, which went with the steps tile.
    expect(
      screen.getByText(/compares a week of your steps in Apple Health/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/on Home/)).toBeNull();
    // "Connect", not "Connect Apple Health": the long label wrapped onto
    // two lines in a half-width button at phone width, and the dialog's
    // description already names Apple Health.
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(function () {
      expect(onConnect).toHaveBeenCalledTimes(1);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Both buttons wait until Connect has answered.
    const notNow = screen.getByRole("button", { name: "Not now" });
    await waitFor(function () {
      expect(notNow).toBeEnabled();
    });
    fireEvent.click(notNow);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders nothing while closed", function () {
    render(
      <StepsPrimingModal open={false} onConnect={vi.fn()} onDismiss={vi.fn()} />
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
