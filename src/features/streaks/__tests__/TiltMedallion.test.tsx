import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TiltMedallion } from "../TiltMedallion";

afterEach(cleanup);

describe("TiltMedallion — interactive 3D medal inspection", () => {
  it("passes children straight through when disabled (pre-reveal or Reduce Motion)", () => {
    render(
      <TiltMedallion enabled={false}>
        <div data-testid="medal-art">Gold</div>
      </TiltMedallion>
    );
    expect(screen.getByTestId("medal-art")).toBeInTheDocument();
    expect(screen.queryByTestId("tilt-medallion")).toBeNull();
  });

  it("tilts with specular sheen while dragged and resets cleanly on pointerUp", () => {
    const parentPointerDown = vi.fn();
    render(
      <div onPointerDown={parentPointerDown}>
        <TiltMedallion enabled>
          <div data-testid="medal-art">Gold</div>
        </TiltMedallion>
      </div>
    );

    const wrapper = screen.getByTestId("tilt-medallion");
    const sheen = screen.getByTestId("tilt-medallion-sheen");
    wrapper.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 120,
        height: 120,
        right: 120,
        bottom: 120,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    expect(wrapper).not.toHaveAttribute("data-tilting");
    expect(sheen).toHaveClass("opacity-0");

    fireEvent.pointerDown(wrapper, { clientX: 90, clientY: 30, pointerId: 1 });
    expect(parentPointerDown).not.toHaveBeenCalled();
    expect(wrapper).toHaveAttribute("data-tilting", "true");
    expect(sheen).toHaveClass("opacity-100");
    expect(sheen.style.background).toContain("66% 34%");

    fireEvent.pointerMove(wrapper, { clientX: 30, clientY: 90, pointerId: 1 });
    expect(sheen.style.background).toContain("34% 66%");

    fireEvent.pointerUp(wrapper, { pointerId: 1 });
    expect(wrapper).not.toHaveAttribute("data-tilting");
    expect(sheen).toHaveClass("opacity-0");
  });
});
