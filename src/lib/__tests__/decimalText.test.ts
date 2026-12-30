/**
 * The decimal mark a distance or weight box reads, and that no box is left
 * where the phone can drop it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  awaitsDecimals,
  decimalPoint,
  isDecimalTyping,
  readDecimal,
} from "../decimalText";

describe("readDecimal", () => {
  it.each([
    ["72.5", 72.5],
    ["72,5", 72.5],
    [" 5,2 ", 5.2],
    ["0,5", 0.5],
    [",5", 0.5],
    ["10,05", 10.05],
    ["72,", 72],
    ["100", 100],
  ])("reads %j as %s", (text, value) => {
    expect(readDecimal(text)).toBe(value);
  });

  it.each(["", " ", ",", ".", "-5", "1,234.5", "1.2,3", "72,5 kg", "1e3", "a"])(
    "reads %j as no number",
    (text) => {
      expect(readDecimal(text)).toBeNull();
    }
  );

  it("changes one mark only, so a second still reads as wrong", () => {
    expect(decimalPoint(" 1,2,3 ")).toBe("1.2,3");
  });
});

describe("isDecimalTyping", () => {
  it.each(["", "7", "72,", "72.", ",", "72,5", "0,05"])(
    "lets %j be on the way to a number",
    (text) => expect(isDecimalTyping(text)).toBe(true)
  );

  it.each(["72,,", "1.2,3", "-", "7 2", "72kg", "1e"])("refuses %j", (text) =>
    expect(isDecimalTyping(text)).toBe(false)
  );
});

describe("awaitsDecimals", () => {
  it("is true only while the mark is the last key", () => {
    expect(["5,", "5.", ","].map(awaitsDecimals)).toEqual([true, true, true]);
    expect(["", "5", "5,2", "1,2,", "5a."].some(awaitsDecimals)).toBe(false);
  });
});

/* WebKit reads a number box by the phone's language and drops a decimal mark
   that language doesn't use, so 72,5 is left as 725 on a phone in English
   whose region uses a comma. A box that takes a decimal is a text box. */
describe("every box that takes a decimal", () => {
  const src = resolve(__dirname, "../..");
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
    (file) => file.endsWith(".tsx") && !file.includes("__tests__")
  );
  const numberBoxes = files.flatMap((file) =>
    readFileSync(resolve(src, file), "utf8")
      .split(/<input\b/)
      .slice(1)
      .map((rest) => rest.split("/>")[0])
      .filter((tag) => tag.includes('type="number"'))
      .map((tag) => ({ file, tag }))
  );

  it("is not a number box", () => {
    // The scan has found the whole-number boxes (reps, age), so an empty
    // answer below is about decimals.
    expect(numberBoxes.length).toBeGreaterThan(5);
    expect(
      numberBoxes
        .filter(({ tag }) =>
          /inputMode="decimal"|step="any"|step=["{]+0?\.\d/.test(tag)
        )
        .map(({ file }) => file)
    ).toEqual([]);
  });
});
