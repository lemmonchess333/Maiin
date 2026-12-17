/**
 * A barcode number typed by hand, for when the camera cannot read the
 * code: a crumpled pack, a curved can, poor light. MyFitnessPal, Yazio,
 * Lifesum and MacroFactor all offer it on their scanners.
 *
 * The digits printed under a food barcode are a GTIN: 8 (EAN-8, or a
 * UPC-E), 12 (UPC-A), 13 (EAN-13) or 14 (GTIN-14). The last digit checks
 * the rest, so one mistyped digit, or two swapped neighbours most of the
 * time, is caught here rather than looked up as some other product, or
 * saved to the pantry under a number no scan will ever read.
 *
 * Apple's scanner screen checks a typed number with the same rules, in
 * `ios/App/App/TroposBarcodeScannerPlugin.swift` (`TypedBarcode`). Change
 * one and change the other: the test vectors in
 * `__tests__/barcodeNumber.test.ts` are the ones its comment lists.
 */

export type TypedBarcodeProblem = "empty" | "length" | "check";

export type TypedBarcode =
  { ok: true; code: string } | { ok: false; problem: TypedBarcodeProblem };

/** What the field says for each problem. */
export const TYPED_BARCODE_PROBLEM_COPY: Record<TypedBarcodeProblem, string> = {
  empty: "Type the numbers under the barcode.",
  length: "A barcode number has 8, 12, 13 or 14 digits.",
  check: "That number doesn’t match a barcode. Check the digits.",
};

/** The GS1 check: from the right, the digits before the check digit
 *  weigh 3, 1, 3, 1…, and the check digit brings the sum to a multiple
 *  of ten. EAN-8, UPC-A, EAN-13 and GTIN-14 all use it. */
export function hasValidCheckDigit(digits: string): boolean {
  if (!/^\d{2,}$/.test(digits)) return false;
  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const digit = body.charCodeAt(body.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10 === digits.charCodeAt(digits.length - 1) - 48;
}

/** A UPC-E's eight digits as the twelve of the UPC-A it shortens, whose
 *  check digit it carries. Null when it is not a UPC-E (those start with
 *  0 or 1). */
export function expandUpcE(digits: string): string | null {
  if (!/^[01]\d{7}$/.test(digits)) return null;
  const system = digits[0];
  const [d1, d2, d3, d4, d5, d6] = digits.slice(1, 7);
  const check = digits[7];
  let middle: string;
  if (d6 === "0" || d6 === "1" || d6 === "2") {
    middle = `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  } else if (d6 === "3") {
    middle = `${d1}${d2}${d3}00000${d4}${d5}`;
  } else if (d6 === "4") {
    middle = `${d1}${d2}${d3}${d4}00000${d5}`;
  } else {
    middle = `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  }
  return `${system}${middle}${check}`;
}

/**
 * Reads a typed barcode number. Spaces and hyphens go (packs print
 * "5 000159 484695"). A 12-digit UPC-A comes back as its 13-digit EAN-13,
 * a 0 in front: the form Apple's scanner reads the same code in, so a
 * product saved to the pantry from a typed number is found by the next
 * scan of it.
 */
export function readTypedBarcode(input: string): TypedBarcode {
  const digits = input.replace(/[\s-]+/g, "");
  if (!digits) return { ok: false, problem: "empty" };
  if (!/^\d+$/.test(digits) || ![8, 12, 13, 14].includes(digits.length)) {
    return { ok: false, problem: "length" };
  }
  if (digits.length === 8) {
    const upcA = expandUpcE(digits);
    const valid =
      hasValidCheckDigit(digits) || (upcA !== null && hasValidCheckDigit(upcA));
    return valid ? { ok: true, code: digits } : { ok: false, problem: "check" };
  }
  if (!hasValidCheckDigit(digits)) return { ok: false, problem: "check" };
  return { ok: true, code: digits.length === 12 ? `0${digits}` : digits };
}
