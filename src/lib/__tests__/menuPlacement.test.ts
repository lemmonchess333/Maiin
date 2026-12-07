import { describe, it, expect } from "vitest";
import { menuAtPoint, POINT_MENU_WIDTH } from "../menuPlacement";

const phone = { width: 390, height: 844 };

describe("menuAtPoint", () => {
  it("opens below the press, a little to its left, growing from the press", () => {
    expect(menuAtPoint({ x: 150, y: 300 }, phone)).toEqual({
      top: 300,
      left: 70,
      width: POINT_MENU_WIDTH,
      transformOrigin: "80px 0px",
    });
  });

  it("moves back on screen at the right edge and still grows from the press", () => {
    const at = menuAtPoint({ x: 370, y: 300 }, phone);
    expect(at.left).toBe(182);
    expect(at.left + at.width).toBeLessThanOrEqual(phone.width - 8);
    expect(at.transformOrigin).toBe("188px 0px");
  });

  it("lifts above a press near the bottom and grows from it there", () => {
    const at = menuAtPoint({ x: 150, y: 800 }, phone);
    expect(at.top).toBe(624);
    expect(at.transformOrigin).toBe("80px 176px");
  });

  it("stays on screen at the left edge, growing from the press", () => {
    const at = menuAtPoint({ x: 20, y: 300 }, phone);
    expect(at.left).toBe(8);
    expect(at.transformOrigin).toBe("12px 0px");
  });
});
