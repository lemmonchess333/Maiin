import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import {
  TYPED_BARCODE_PROBLEM_COPY,
  expandUpcE,
  hasValidCheckDigit,
  readTypedBarcode,
} from "../barcodeNumber";

/* The vectors Apple's scanner screen is written against
   (`TypedBarcode` in TroposBarcodeScannerPlugin.swift lists them). */
describe("readTypedBarcode", () => {
  it.each([
    ["4006381333931", "4006381333931"], // EAN-13
    ["5000159484695", "5000159484695"], // EAN-13
    ["10012345678902", "10012345678902"], // GTIN-14
    ["73513537", "73513537"], // EAN-8
    ["04252614", "04252614"], // UPC-E whose digits fail the EAN-8 check
    ["036000291452", "0036000291452"], // UPC-A, read as its EAN-13
  ])("takes %s as %s", (typed, code) => {
    expect(readTypedBarcode(typed)).toEqual({ ok: true, code });
  });

  it("drops the spaces and hyphens a pack prints between the digits", () => {
    expect(readTypedBarcode(" 5 000159 484695 ")).toEqual({
      ok: true,
      code: "5000159484695",
    });
    expect(readTypedBarcode("4-006381-333931")).toEqual({
      ok: true,
      code: "4006381333931",
    });
  });

  it("asks for the number when nothing was typed", () => {
    expect(readTypedBarcode("")).toEqual({ ok: false, problem: "empty" });
    expect(readTypedBarcode("   ")).toEqual({ ok: false, problem: "empty" });
  });

  it.each([
    "1234567",
    "123456789",
    "12345678901",
    "123456789012345",
    "40063813339a1",
  ])("refuses %s: not 8, 12, 13 or 14 digits", (typed) => {
    expect(readTypedBarcode(typed)).toEqual({ ok: false, problem: "length" });
  });

  it.each(["4006381333932", "036000291453", "73513538", "04252615"])(
    "refuses %s: its check digit does not match",
    (typed) => {
      expect(readTypedBarcode(typed)).toEqual({ ok: false, problem: "check" });
    }
  );

  it("says each problem in words", () => {
    for (const copy of Object.values(TYPED_BARCODE_PROBLEM_COPY)) {
      expect(copy).toMatch(/^[A-Z].*\.$/);
    }
  });

  it("is the check Apple's scanner screen makes, in the same words", () => {
    const swift = readFileSync(
      resolve(process.cwd(), "ios/App/App/TroposBarcodeScannerPlugin.swift"),
      "utf8"
    );
    for (const copy of Object.values(TYPED_BARCODE_PROBLEM_COPY)) {
      expect(swift).toContain(`"${copy}"`);
    }
    for (const vector of [
      "4006381333931",
      "10012345678902",
      "73513537",
      "04252614",
      "0036000291452",
      "4006381333932",
      "04252615",
    ]) {
      expect(swift).toContain(vector);
    }
  });
});

describe("expandUpcE", () => {
  it.each([
    ["04252614", "042100005264"],
    ["01234565", "012345000065"],
    ["06543217", "065100004327"],
  ])("expands %s to %s", (upcE, upcA) => {
    expect(expandUpcE(upcE)).toBe(upcA);
  });

  it("leaves a code that is not a UPC-E", () => {
    expect(expandUpcE("73513537")).toBeNull();
  });
});

describe("hasValidCheckDigit, as properties", () => {
  const body = fc
    .array(fc.integer({ min: 0, max: 9 }), { minLength: 7, maxLength: 13 })
    .map((digits) => digits.join(""));
  const withCheck = (digits: string) => {
    for (let check = 0; check <= 9; check += 1) {
      if (hasValidCheckDigit(`${digits}${check}`)) return `${digits}${check}`;
    }
    throw new Error(`no check digit for ${digits}`);
  };

  it("finds exactly one check digit for any number", () => {
    assertProperty(
      fc.property(body, (digits) => {
        const valid = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((check) =>
          hasValidCheckDigit(`${digits}${check}`)
        );
        expect(valid).toHaveLength(1);
      })
    );
  });

  it("catches any one digit typed wrong", () => {
    assertProperty(
      fc.property(
        body,
        fc.nat(),
        fc.integer({ min: 1, max: 9 }),
        (digits, at, shift) => {
          const code = withCheck(digits);
          const i = at % code.length;
          const wrong = String((Number(code[i]) + shift) % 10);
          const typo = `${code.slice(0, i)}${wrong}${code.slice(i + 1)}`;
          expect(hasValidCheckDigit(typo)).toBe(false);
        }
      )
    );
  });
});
