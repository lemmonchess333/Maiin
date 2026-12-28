import { RuleTester, type Rule } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";
import tropos, { isDayFirstPattern, printsAClock } from "./tropos-rules.js";

/* Each rule is run against the shapes it exists to refuse before its
   silence on the tree is believed: the date, time and unit file scans
   these rules replace carried the same controls. */

const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const rule = (name: string) => tropos.rules![name] as Rule.RuleModule;
const at = (code: string, options?: unknown[]) => ({
  code,
  filename: "src/x.tsx",
  ...(options ? { options } : {}),
});
const bad = (code: string, messageId: string, options?: unknown[]) => ({
  ...at(code, options),
  errors: [{ messageId }],
});

describe("isDayFirstPattern", () => {
  it.each(["d MMM", "EEE d MMM", "EEEE d MMMM yyyy", "d MMM yyyy", "do MMMM"])(
    "reads %s as a day-first date",
    (pattern) => expect(isDayFirstPattern(pattern)).toBe(true)
  );
  it.each(["yyyy-MM-dd", "d/M", "EEEEE", "EEE", "'day' d", "Add MMM"])(
    "does not read %s as one",
    (pattern) => expect(isDayFirstPattern(pattern)).toBe(false)
  );
});

describe("printsAClock", () => {
  it.each(["h:mm a", "HH:mm", "p", "EEEE HH:mm"])("%s prints a clock", (p) =>
    expect(printsAClock(p)).toBe(true)
  );
  it.each(["EEE d MMM", "yyyy-MM-dd", "EEEE 'the' d"])("%s does not", (p) =>
    expect(printsAClock(p)).toBe(false)
  );
});

tester.run("tropos/date-treatment", rule("date-treatment"), {
  valid: [
    at(`d.toLocaleDateString("en-GB", { weekday: "long" })`),
    at(`const n = Math.round(x).toLocaleString();`),
    at(`// was "EEE d MMM"\nconst a = 1;`),
    at(`format(parseLocalDate(d), "d MMM yyyy")`, [{ home: true }]),
    at(`format(addDays(new Date(), -30), "yyyy-MM-dd")`),
    at(`format(d, "d/M")`),
    // Formatted first.
    at(`<p>{formatDayMonth(parseLocalDate(raceGoal.targetDate))}</p>`),
    at("const t = `Week of ${formatDayMonth(parseLocalDate(w.weekKey))}`;"),
    // An attribute value, a key, an id or a URL: data, not copy.
    at(`<RaceCard targetDate={raceGoal.targetDate} />`),
    at(
      'const key = `${uid}:tropos.dismiss.${raceGoal?.targetDate ?? "none"}`;'
    ),
    at("const id = `perf-detail-${currentWeek.weekKey}`;"),
    at("navigate(`/program?tab=run&rday=${day.dateKey}`)"),
    // A log line, tagged as the codebase tags them.
    at("logger.log(`[rollover] moved to ${plan.weekKey} today`)"),
  ],
  invalid: [
    bad(`new Date(at).toLocaleDateString()`, "deviceLocale"),
    bad(
      `d.toLocaleDateString(\n  undefined,\n  { day: "numeric", month: "short" }\n)`,
      "deviceLocale"
    ),
    bad(`d.toLocaleDateString({ day: "numeric" })`, "deviceLocale"),
    bad(
      `d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })`,
      "intlAtSite"
    ),
    bad(
      `d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })`,
      "intlAtSite"
    ),
    bad(`format(d, "MMM d")`, "monthFirst"),
    bad(`format(d, "EEE, MMMM d")`, "monthFirst"),
    bad(`format(d, "MMM d")`, "monthFirst", [{ home: true }]),
    bad(`format(\n  parseLocalDate(d),\n  "d MMM yyyy"\n)`, "dayFirstAtSite"),
    bad(`const p = "EEE d MMM";`, "dayFirstAtSite"),
    bad(`<p>{raceGoal.distance} on {raceGoal.targetDate}.</p>`, "rawDayKey"),
    bad(`<span>{ day?.dateKey }</span>`, "rawDayKey"),
    bad(
      "const t = `${raceGoal.distance} · ${raceGoal.targetDate}`;",
      "rawDayKey"
    ),
    bad(
      'const l = `Recovery ends ${runPlan.recoveryEndDate ?? "soon"}`;',
      "rawDayKey"
    ),
  ],
});

const imports = `import { format } from "date-fns";\n`;

tester.run("tropos/time-treatment", rule("time-treatment"), {
  valid: [
    at(imports + `format(parseLocalDate(dateKey), "EEE d MMM")`),
    at(imports + `format(addDays(new Date(), -30), "yyyy-MM-dd")`),
    at(imports + `format(d, "EEEE 'the' d")`),
    at(imports + `// format(at, "h:mm a") was the diary's`),
    // Same-file const, as raceDates.ts does.
    at(
      imports +
        `const pattern = long ? "EEEE d MMMM yyyy" : "d MMM yyyy";\nformat(parseLocalDate(key), pattern);`
    ),
    // A format that is not date-fns'.
    at(
      `function format(a: string, b: string) { return a + b; }\nformat(x, "h:mm a");`
    ),
    // The home writes the one clock pattern.
    at(imports + `format(at, "HH:mm")`, [{ home: true }]),
    at(`new Intl.DateTimeFormat("en-GB", { timeStyle: "short" })`, [
      { home: true },
    ]),
    at(`d.toLocaleDateString("en-GB", { weekday: "long" })`),
    at(`Intl.DateTimeFormat().resolvedOptions().timeZone`),
    at(`Math.round(n).toLocaleString()`),
    // Not a day period.
    at(`// a US phone reads 1:13 PM`),
    at(`/* "Breakfast · 8:12 AM" */`),
    at(`const air = "PM2.5"; const isPM = h >= 12; run("npm test");`),
    at(`const s = "I am at camp";`),
    at(`const t = "13:13";`),
  ],
  invalid: [
    bad(imports + `format(new Date(group.latestMs), "h:mm a")`, "clockPattern"),
    bad(imports + `format(new Date(drink.at), "HH:mm")`, "clockPattern"),
    bad(
      imports +
        `format(\n  addDays(parseLocalDate(weekStartKey), -1),\n  "HH:mm"\n)`,
      "clockPattern"
    ),
    bad(imports + `format(at, "d MMM, h:mm a")`, "clockPattern"),
    bad(
      imports + 'format(new Date(`${day}T${time}`), "HH:mm")',
      "clockPattern"
    ),
    bad(imports + `format(at, "p")`, "clockPattern"),
    bad(imports + `format(at, long ? "EEEE HH:mm" : "HH:mm")`, "clockPattern"),
    bad(
      imports + `const pattern = "h:mm a";\nformat(at, pattern);`,
      "clockPattern"
    ),
    bad(
      `import { format as fmt } from "date-fns";\nfmt(at, "HH:mm")`,
      "clockPattern"
    ),
    bad(
      imports + `import { TIME } from "./patterns";\nformat(at, TIME);`,
      "unreadPattern"
    ),
    bad(`new Date(at).toLocaleTimeString()`, "intlTime"),
    bad(
      `at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })`,
      "intlTime"
    ),
    bad(
      `at.toLocaleString(\n  "en-US",\n  { hour: "numeric", minute: "2-digit" }\n)`,
      "intlTime"
    ),
    bad(
      `new Intl.DateTimeFormat("en-GB", { timeStyle: "short" }).format(at)`,
      "intlTime"
    ),
    bad(
      `at.toLocaleDateString("en-GB", { day: "numeric", hour: "numeric" })`,
      "intlTime"
    ),
    bad(`const meta = "Snacks · 4:24 PM";`, "dayPeriod"),
    bad("const meta = `${r.meal} · 7:42 PM`;", "dayPeriod"),
    bad(`<p>Tomorrow at 8:00 AM</p>`, "dayPeriod"),
    bad(`const description = "Log before 7am for 5 days";`, "dayPeriod"),
    bad(`const label = "7 p.m.";`, "dayPeriod"),
    bad(`const suffix = "pm";`, "dayPeriod"),
    bad(
      `const u = "https://tropos.app"; const t = "7:42";\nconst p = "PM";`,
      "dayPeriod"
    ),
    // A day period has no home.
    bad(`const t = "7:42 PM";`, "dayPeriod", [{ home: true }]),
  ],
});

tester.run("tropos/unit-treatment", rule("unit-treatment"), {
  valid: [
    at(`const w = "60 kg";`),
    at("const d = `${km} km`;"),
    at(`<span>{weight} kg</span>`),
    at(`const r = "5K"; const t = "2.6t"; const v = "1.5k";`),
    at(`const g = "128g";`),
    at("const p = `${pace} /km`;"),
    at(`const f = "12 s/km faster";`),
    at(`<span>{pace}{" "}{paceUnitLabel(unit)}</span>`),
    at(`<span>{pace} {paceUnitLabel(unit)}</span>`),
    at("const r = `${paceBandLabel(lo, hi, unit)}`;"),
    at(`const label = "6 × 3 min";`),
    at(`if (frequency === "every_5min") go();`),
    at(`const t = "1 h 5 min";`),
    at("const r = `${n} days a week`;"),
    at(`<h2>Runs per week</h2>`),
    at(`const route = "/week/previous"; const api = "/weekly";`),
    at("const w = `${days}d`;"),
    at(`const c = "23:41";`),
    // A plus that is not a sign: added load on a bodyweight lift, a cap.
    at(`<span>{bodyweight ? "+" : ""}</span>`),
    at('const n = `${count}${capped ? "+" : ""} posts`;'),
    at(`withSign(delta, String(Math.abs(delta)))`),
    // Comments are prose, and a file's address is not text.
    at(`// a 60kg squat at 5:34/km in 3min`),
    at(
      `import { WEEK6 } from "@/website/data/week"; export * from "./a/week";`
    ),
    at(`const page = () => import("@/website/data/week");`),
  ],
  invalid: [
    bad(`const w = "60kg";`, "unspacedUnit"),
    bad("const d = `${x}km`;", "unspacedUnit"),
    bad(`<span>{weight}kg</span>`, "unspacedUnit"),
    bad(`const d = "0.5km";`, "unspacedUnit"),
    bad("const p = `${pace}${paceUnitLabel(unit)}`;", "gluedPace"),
    bad(`const p = "2:00/km";`, "gluedPace"),
    bad("const p = `${x}/km`;", "gluedPace"),
    bad(`<span>{pace}\n  {paceUnitLabel(unit)}</span>`, "gluedPace"),
    bad(
      `<p><span>{pace}</span>\n  <span className="u">{paceUnitLabel(unit)}</span></p>`,
      "gluedPace"
    ),
    bad("const r = `${paceLabel(lo, u)}–${paceLabel(hi, u)}`;", "paceRange"),
    bad("const l = `${reps} × ${Math.round(s / 60)}min`;", "gluedMinutes"),
    bad(`const l = "6 × 3min";`, "gluedMinutes"),
    bad('const t = `${h}h ${String(mm).padStart(2, "0")}m`;', "gluedHour"),
    bad("const t = `Started ${hours}h ${remMins}m ago`;", "gluedHour"),
    bad(`const t = "1h 05m";`, "gluedHour"),
    bad("const r = `${n} days/week`;", "slashRate"),
    bad(`<span>{n}×/wk</span>`, "slashRate"),
    bad(`<p>Run days / week</p>`, "slashRate"),
    bad(`<span>{delta > 0 ? "+" : ""}{delta}</span>`, "plusOnly"),
    bad("const s = `${x >= 0 ? '+' : ''}${x}`;", "plusOnly"),
    bad("const s = `${kg > 0 ? `+` : ``}${kg}`;", "plusOnly"),
  ],
});
