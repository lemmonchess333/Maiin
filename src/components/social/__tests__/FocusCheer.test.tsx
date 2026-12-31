import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FocusCheer } from "../FocusCheer";

afterEach(cleanup);
describe("FocusCheer", () => {
  it("waits for confirmation, suppresses repeat taps and offers a retry", async () => {
    const onCheer = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);
    render(<FocusCheer name="Mia Ross" cheered={false} onCheer={onCheer} />);
    const button = screen.getByRole("button", { name: "Cheer on Mia Ross" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(button.querySelectorAll(".reaction-rays > span")).toHaveLength(3);
    expect(button.querySelector(".reaction-tick")).toBeNull();
    expect(onCheer).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("alert")).toHaveTextContent("retry");
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(
      await screen.findByRole("button", { name: "Cheered Mia Ross" })
    ).toBeDisabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button.querySelector(".reaction-tick")).not.toBeNull();
    expect(onCheer).toHaveBeenCalledTimes(2);
  });

  it("keeps a recorded cheer one way without showing a count", () => {
    const onCheer = vi.fn();
    render(<FocusCheer name="Mia Ross" cheered onCheer={onCheer} />);
    const button = screen.getByRole("button", { name: "Cheered Mia Ross" });
    fireEvent.click(button);
    expect(button.textContent).toBe("Cheered");
    expect(button.querySelector(".reaction-rays")).toBeNull();
    expect(onCheer).not.toHaveBeenCalled();
  });
});
