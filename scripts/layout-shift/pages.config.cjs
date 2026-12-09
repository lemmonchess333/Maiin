// Every page, loaded cold on Slow 4G.
//
//   PAGES  signed-in (the default), signed-out, or main (the tabs and Settings)
//   WIDTH  mobile (the default, 390 × 844) or desktop (1440 × 900)
//   HALF   1 or 2: every other page, so two runs can share the machine
//   ONLY   routes as routes.cjs spells them, comma-separated, to record a
//          few pages again (ONLY='history?view=food,social')
const common = require("./common.cjs");
const routes = require("./routes.cjs");

const pages = {
  "signed-in": routes.signedIn,
  "signed-out": routes.signedOut,
  main: routes.main,
};
const name = process.env.PAGES || "signed-in";
if (!pages[name])
  throw new Error(`PAGES must be one of ${Object.keys(pages).join(", ")}`);
const half = Number(process.env.HALF || 0);
const only = (process.env.ONLY || "")
  .split(",")
  .filter(Boolean)
  .map((route) => "/Maiin/" + route);
const widths = { mobile: [390, 844], desktop: [1440, 900] };
const width = process.env.WIDTH || "mobile";

module.exports = {
  ...common,
  storageState: name === "signed-out" ? undefined : common.sessionFile,
  widths: { [width]: widths[width] },
  routes: only.length
    ? pages[name].filter((route) => only.includes(route))
    : pages[name].filter((_, i) => !half || i % 2 === half - 1),
};
