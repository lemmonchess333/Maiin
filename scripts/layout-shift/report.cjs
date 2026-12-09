// Prints a recorded run's shifts, one page at a time.
//
//   node scripts/layout-shift/report.cjs <label>            every page's total
//   node scripts/layout-shift/report.cjs <label> <part>     the pages whose name has <part>, shift by shift
//   node scripts/layout-shift/report.cjs --flow <label>     only what moved during a flow's steps
//
// A rect is clipped to the screen, so a block near the bottom edge that
// seems to change height has only been pushed past it.
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const flowOnly = args[0] === "--flow";
const [label, part] = flowOnly ? args.slice(1) : args;
if (!label)
  throw new Error("usage: report.cjs [--flow] <label> [part of a page's name]");

const file = path.join(
  process.cwd(),
  "out",
  "layout-shift",
  label,
  "report.json"
);
const pages = JSON.parse(fs.readFileSync(file, "utf8"));
const box = (rect) => `(${rect.x},${rect.y} ${rect.w}x${rect.h})`;

for (const page of pages.filter(
  (entry) => !part || entry.name.includes(part)
)) {
  const shifts = page.shifts.filter(
    (shift) => !flowOnly || shift.phase === "flow"
  );
  const total = shifts.reduce((sum, shift) => sum + shift.value, 0).toFixed(4);
  console.log(
    `${page.name} (${page.width}): ${shifts.length} shifts, ${total} ${page.error || ""}`
  );
  if (!part && !flowOnly) continue;
  for (const shift of shifts) {
    console.log(
      `  ${shift.t} ms  ${shift.value}  ${shift.phase}${shift.afterInput ? "  after a tap" : ""}`
    );
    for (const source of shift.sources.slice(0, 4)) {
      const control = source.interactive ? "[control] " : "";
      console.log(
        `      ${control}${source.node} ${box(source.from)} -> ${box(source.to)}`
      );
    }
  }
}
