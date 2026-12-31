const NUMBERS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

/** A count as a heading says it: in words to twelve ("six"), then "13". */
export function inWords(n: number): string {
  return NUMBERS[n] ?? String(n);
}
