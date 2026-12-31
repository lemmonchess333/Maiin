import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import FigureField from "../FigureField";

afterEach(cleanup);

function Box() {
  const [value, setValue] = useState("12");
  return (
    <FigureField
      id="fat"
      label="Fat"
      unit="g"
      value={value}
      onChange={setValue}
    />
  );
}

function after(typed: string) {
  render(<Box />);
  const box = screen.getByLabelText("Fat");
  fireEvent.change(box, { target: { value: typed } });
  return box;
}

describe("FigureField", () => {
  /* A number box drops the comma on a phone in English whose region writes
     one, and 3,5 g is left as 35. */
  it("is a text box on the decimal keypad", () => {
    render(<Box />);
    const box = screen.getByLabelText("Fat");
    expect(box).toHaveAttribute("type", "text");
    expect(box).toHaveAttribute("inputmode", "decimal");
  });

  it.each(["", "3", "3,", "3,5", "3.5", ",", ",5", "0,05"])(
    "takes %j as it is typed",
    (typed) => expect(after(typed)).toHaveValue(typed)
  );

  it.each(["12a", "abc", "1e3", "1,2,3", "1.2,3", "1 2", "3,5 g", "+3"])(
    "keeps what it had when given %j",
    (typed) => expect(after(typed)).toHaveValue("12")
  );

  // The sheet says "Enter 0 or more" of it, as it did in a number box.
  it("lets a minus in, for the sheet to answer", () => {
    expect(after("-5")).toHaveValue("-5");
  });

  it("takes a figure pasted with a space round it", () => {
    expect(after(" 3,5 ")).toHaveValue("3,5");
  });
});
