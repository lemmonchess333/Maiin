/**
 * A sentence as the voice should read it: figures in words, the way a
 * runner says them. The app's own sentence stays the clip's key.
 */
const ONES =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " "
  );
const TENS = "- - twenty thirty forty fifty sixty seventy eighty ninety".split(
  " "
);

export function inWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) {
    const rest = n % 10;
    return TENS[Math.floor(n / 10)] + (rest ? `-${ONES[rest]}` : "");
  }
  const rest = n % 100;
  return `${ONES[Math.floor(n / 100)]} hundred${rest ? ` and ${inWords(rest)}` : ""}`;
}

/** 5:44 "five forty-four", 5:04 "five oh four", 5:00 "five flat". */
function paceWords(minutes: number, seconds: number): string {
  const tail =
    seconds === 0
      ? "flat"
      : seconds < 10
        ? `oh ${inWords(seconds)}`
        : inWords(seconds);
  return `${inWords(minutes)} ${tail}`;
}

/** 163 "one sixty-three", as a heart rate is said. */
function beats(n: number): string {
  return `one ${inWords(n - 100)}`;
}

/** Names a voice misreads as they are written. */
const NAMES: [string, string][] = [
  ["EZ Bar", "easy bar"],
  ["JM Press", "J M press"],
  ["Lu Raise", "Loo raise"],
  ["Push/Pull", "push and pull"],
  ["T-Bar", "T bar"],
  ["L-Sit", "L sit"],
];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function spokenForm(clip: string): string {
  const said = NAMES.reduce((s, [as, read]) => s.replace(as, read), clip)
    .replace(/^Pace (\d+):(\d+)\./, (_, m, s) => `Pace, ${paceWords(+m, +s)}.`)
    .replace(
      /^Heart rate over (\d+)\./,
      (_, n) => `Heart rate over ${beats(+n)}.`
    )
    .replace(/\b(\d+)\.5\b/, (_, n) => `${inWords(+n)} and a half`)
    .replace(/\b(\d+)K\b/g, (_, n) => `${inWords(+n)} K`)
    .replace(/\d+/g, (n) => inWords(+n));
  return capital(said);
}
