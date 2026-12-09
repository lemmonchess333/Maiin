import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import RollingNumber from "../RollingNumber";

afterEach(cleanup);

describe("RollingNumber", () => {
  it("renders plain text on initial mount without animating digits", () => {
    const { container } = render(
      <p>
        <RollingNumber value={1250} />
      </p>
    );
    const p = container.querySelector("p")!;
    expect(p.textContent).toBe((1250).toLocaleString());
    expect(p.querySelector(".ds-digit-up")).toBeNull();
    expect(p.querySelector(".ds-digit-down")).toBeNull();
    // Zero wrapper spans on initial mount so sibling span selectors stay intact.
    expect(p.querySelector("span")).toBeNull();
  });

  it("rolls only changed digits upward when the value increases", () => {
    const { container, rerender } = render(
      <p>
        <RollingNumber value={1250} formatted="1,250" />
      </p>
    );
    rerender(
      <p>
        <RollingNumber value={1500} formatted="1,500" />
      </p>
    );
    const p = container.querySelector("p")!;
    expect(p.textContent).toBe("1,500");
    const rolled = Array.from(p.querySelectorAll(".ds-digit-up")).map(
      (el) => el.textContent
    );
    // "1," and trailing "0" did not change; only "5" and tens "0" changed.
    expect(rolled).toEqual(["5", "0"]);
    expect(p.querySelector(".ds-digit-down")).toBeNull();
  });

  it("rolls changed digits downward when the value decreases", () => {
    const { container, rerender } = render(
      <p>
        <RollingNumber value={2000} formatted="2" />
      </p>
    );
    rerender(
      <p>
        <RollingNumber value={1750} formatted="1.75" />
      </p>
    );
    const p = container.querySelector("p")!;
    expect(p.textContent).toBe("1.75");
    const rolled = Array.from(p.querySelectorAll(".ds-digit-down")).map(
      (el) => el.textContent
    );
    // Decimal dot stays plain; all three changed digits roll downward.
    expect(rolled).toEqual(["1", "7", "5"]);
    expect(p.querySelector(".ds-digit-up")).toBeNull();
  });
});
