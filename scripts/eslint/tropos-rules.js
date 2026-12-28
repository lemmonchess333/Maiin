/**
 * Tropos's own lint rules: the one way the app prints a date, a time of
 * day and a unit (CLAUDE.md, Conventions). They were file scans
 * (dateTreatment, timeTreatment and unitTreatment tests under
 * src/utils/__tests__) until #3815 removed them; as rules they read the
 * syntax tree, so a comment never matches and a call Prettier wrapped
 * reads as one call.
 *
 * An exception goes at its site, as an eslint-disable-next-line with the
 * reason. `npm run lint` fails on a directive that disables nothing, so an
 * exception cannot outlive the code it excuses.
 *
 * Tests: scripts/eslint/tropos-rules.test.ts, one valid and one invalid
 * case for every shape each rule exists to refuse.
 */

/* ── Shared readers ──────────────────────────────────────────────────── */

/** `a.b()` and `a?.b()`: the name of the method called, or null. */
function methodName(node) {
  const callee =
    node.callee.type === "ChainExpression"
      ? node.callee.expression
      : node.callee;
  if (callee.type !== "MemberExpression" || callee.computed) return null;
  return callee.property.type === "Identifier" ? callee.property.name : null;
}

/** An expression with the wrappers that print nothing taken off. */
function unwrap(node) {
  let n = node;
  while (
    n &&
    (n.type === "ChainExpression" ||
      n.type === "TSNonNullExpression" ||
      n.type === "TSAsExpression" ||
      n.type === "TSSatisfiesExpression")
  )
    n = n.expression;
  return n;
}

/** A string literal's text, or null. */
function stringValue(node) {
  const n = unwrap(node);
  if (!n) return null;
  if (n.type === "Literal" && typeof n.value === "string") return n.value;
  if (n.type === "TemplateLiteral" && n.expressions.length === 0)
    return n.quasis[0].value.cooked ?? n.quasis[0].value.raw;
  return null;
}

/** A call to the function named `name`: `paceUnitLabel(unit)`. */
function isCallTo(node, name) {
  const n = unwrap(node);
  return (
    n?.type === "CallExpression" &&
    n.callee.type === "Identifier" &&
    n.callee.name === name
  );
}

/** A quasi's text. */
const quasiText = (q) => q.value.cooked ?? q.value.raw;

/** The children of a JSX element or fragment around `node`. */
function jsxSiblings(node) {
  const parent = node.parent;
  if (parent?.type !== "JSXElement" && parent?.type !== "JSXFragment")
    return null;
  return parent.children;
}

/** JSX whitespace that holds a line break, which JSX drops. */
const isDroppedWhitespace = (n) =>
  n.type === "JSXText" && /^\s*$/.test(n.value) && n.value.includes("\n");

/** Every text node a rule reads: a string, a template's quasis, JSX text.
 *  `follows` is true when an expression sits right before the text, so
 *  `${x}kg` and `{x}kg` read as a figure glued to its unit. `precedes`
 *  is true when one sits right after it. */
function textVisitors(check) {
  return {
    Literal(node) {
      // A file's address ("@/website/data/week") is not text the app shows.
      if (typeof node.value === "string" && node.parent.source !== node)
        check(node, node.value, { follows: false, precedes: false });
    },
    TemplateElement(node) {
      const index = node.parent.quasis.indexOf(node);
      check(node, quasiText(node), {
        follows: index > 0,
        precedes: !node.tail,
      });
    },
    JSXText(node) {
      const siblings = jsxSiblings(node);
      const index = siblings ? siblings.indexOf(node) : -1;
      const before = index > 0 ? siblings[index - 1] : null;
      const after = siblings && index >= 0 ? siblings[index + 1] : null;
      check(node, node.value, {
        follows: before?.type === "JSXExpressionContainer",
        precedes: after?.type === "JSXExpressionContainer",
      });
    },
  };
}

/** Merge visitor objects; two handlers for one node type both run. */
function mergeVisitors(...visitors) {
  const merged = {};
  for (const visitor of visitors)
    for (const [type, handler] of Object.entries(visitor)) {
      const prev = merged[type];
      merged[type] = prev
        ? (node) => {
            prev(node);
            handler(node);
          }
        : handler;
    }
  return merged;
}

const HOME_OPTION = [
  {
    type: "object",
    properties: { home: { type: "boolean" } },
    additionalProperties: false,
  },
];

/* ── Dates: en-GB, day before month, printed by formatters.ts ────────── */

/** The fields that hold a stored day key ("2026-10-17") by name. `date`
 *  is not among them: the app also calls a formatted string `date`. */
const DAY_KEY_FIELDS = new Set([
  "targetDate",
  "recoveryEndDate",
  "dateKey",
  "dayKey",
  "weekKey",
  "weekStartKey",
]);

/** A date-fns pattern that prints a day of the month and a month's name.
 *  'Quoted' text is not tokens, so it goes first. A numeric month
 *  ("d/M", the chart axis), a weekday alone ("EEEEE") and a day key
 *  ("yyyy-MM-dd") never match. */
export function isDayFirstPattern(pattern) {
  const tokens = pattern.replace(/'[^']*'/g, "");
  return (
    /(?<![A-Za-z])(?:d{1,2}|do)(?![A-Za-z])/.test(tokens) &&
    /M{3,}|L{3,}/.test(tokens)
  );
}

/** `raceGoal.targetDate`, `day?.dateKey`, `plan.weekKey ?? "soon"`: a
 *  plain member chain ending in a day key field, printed as stored. */
function isStoredDayKey(node) {
  let n = unwrap(node);
  if (n?.type === "LogicalExpression" && n.operator === "??")
    n = unwrap(n.left);
  if (n?.type !== "MemberExpression" || n.computed) return false;
  if (n.property.type !== "Identifier" || !DAY_KEY_FIELDS.has(n.property.name))
    return false;
  let object = unwrap(n.object);
  while (object?.type === "MemberExpression" && !object.computed)
    object = unwrap(object.object);
  return object?.type === "Identifier" || object?.type === "ThisExpression";
}

/** Intl options that ask for a short month, or a weekday with a year. */
function writesItsOwnDate(node) {
  const options = unwrap(node);
  if (options?.type !== "ObjectExpression") return false;
  const asked = new Map();
  for (const p of options.properties)
    if (p.type === "Property" && p.key.type === "Identifier")
      asked.set(p.key.name, stringValue(p.value));
  return (
    asked.get("month") === "short" ||
    (asked.has("weekday") && asked.has("year"))
  );
}

const dateTreatment = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Dates are en-GB, day before month, printed by src/utils/formatters.ts",
    },
    schema: HOME_OPTION,
    messages: {
      deviceLocale:
        "toLocaleDateString without a locale follows the DEVICE ('Aug 22' on a US phone). Use a helper from src/utils/formatters.ts (formatDayMonth, formatDayMonthYear, formatWeekdayDayMonth) or pass \"en-GB\".",
      monthFirst:
        "A month-before-day date pattern. The app's dates are day first ('d MMM', 'EEEE d MMMM'), printed by a helper from src/utils/formatters.ts.",
      dayFirstAtSite:
        "A date pattern written at the site. Print the date with a helper from src/utils/formatters.ts (formatDayMonth, formatDayMonthYear, formatShortWeekdayDayMonth, formatWeekdayDayMonth, formatDayMonthLong, formatDayMonthYearLong, formatWeekdayDayMonthYear), or add one there: two routes to one date disagree ('Sep' and 'Sept').",
      intlAtSite:
        "Intl writes 'Friday, 23 October 2026' with a comma and '4 Sept' in four letters. Print a date with a short month, or a weekday and a year, with a helper from src/utils/formatters.ts, which write neither.",
      rawDayKey:
        "A stored day key (YYYY-MM-DD) printed as it is stored. Parse it (parseLocalDate) and print it with a helper from src/utils/formatters.ts.",
    },
  },
  create(context) {
    const home = context.options[0]?.home === true;
    const checkPattern = (node, text) => {
      if (/MMM+ d\b/.test(text))
        context.report({ node, messageId: "monthFirst" });
      else if (!home && isDayFirstPattern(text))
        context.report({ node, messageId: "dayFirstAtSite" });
    };
    return {
      CallExpression(node) {
        const method = methodName(node);
        const dates = method === "toLocaleDateString";
        if (!dates && method !== "toLocaleString") return;
        const first = node.arguments[0];
        if (
          dates &&
          (!first ||
            (first.type === "Identifier" && first.name === "undefined") ||
            first.type === "ObjectExpression")
        )
          context.report({ node, messageId: "deviceLocale" });
        else if (!home && writesItsOwnDate(node.arguments[1]))
          context.report({ node, messageId: "intlAtSite" });
      },
      Literal(node) {
        if (typeof node.value === "string") checkPattern(node, node.value);
      },
      TemplateLiteral(node) {
        checkPattern(node, node.quasis.map(quasiText).join(""));
        // A line of copy: text with a space outside its expressions. A
        // key, an id or a URL has none, and a log line opens with its
        // [tag].
        const outside = node.quasis.map(quasiText).join("");
        if (!/\s/.test(outside) || outside.trimStart().startsWith("[")) return;
        for (const expression of node.expressions)
          if (isStoredDayKey(expression))
            context.report({ node: expression, messageId: "rawDayKey" });
      },
      JSXExpressionContainer(node) {
        if (!jsxSiblings(node)) return; // an attribute's value is data
        if (isStoredDayKey(node.expression))
          context.report({ node, messageId: "rawDayKey" });
      },
    };
  },
};

/* ── Times of day: 24-hour "HH:mm", printed by formatTimeOfDay ───────── */

const DATE_FNS_FORMATTERS = new Set(["format", "formatDate", "lightFormat"]);
const TIME_OPTION_KEYS = new Set([
  "hour",
  "minute",
  "second",
  "dayPeriod",
  "timeStyle",
  "hour12",
  "hourCycle",
]);

/** An hour, minute or second token, a day period (a, b, B) or a
 *  localised time (p). 'Quoted' text is not tokens, so it goes first. */
export function printsAClock(pattern) {
  return /[hHkKmsSabBp]/.test(pattern.replace(/'[^']*'/g, ""));
}

/** "PM" as a word (not "PM2.5", not `isPM`) or am/pm against a digit
 *  ("7am", "7 p.m.", not "I am" or "npm"). */
const DAY_PERIOD = /\b(?:AM|PM)\b|\d\s?[ap]\.?m\.?(?!\w)/;
/** A string that is a day period alone: "pm". */
const BARE_DAY_PERIOD = /^\s*[ap]\.?m\.?\s*$/;

function isDateTimeFormat(callee) {
  const n = unwrap(callee);
  if (n.type === "Identifier") return n.name === "DateTimeFormat";
  return (
    n.type === "MemberExpression" &&
    !n.computed &&
    n.property.type === "Identifier" &&
    n.property.name === "DateTimeFormat"
  );
}

function asksForATime(args) {
  return args.some(
    (arg) =>
      arg.type === "ObjectExpression" &&
      arg.properties.some(
        (p) =>
          p.type === "Property" &&
          ((p.key.type === "Identifier" && TIME_OPTION_KEYS.has(p.key.name)) ||
            (p.key.type === "Literal" && TIME_OPTION_KEYS.has(p.key.value)))
      )
  );
}

const timeTreatment = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Times of day are 24-hour HH:mm, printed by formatTimeOfDay in src/utils/formatters.ts",
    },
    schema: HOME_OPTION,
    messages: {
      clockPattern:
        "A clock pattern written at the site. Print a time of day with formatTimeOfDay from src/utils/formatters.ts (24-hour 'HH:mm').",
      unreadPattern:
        "A date-fns format call whose pattern this rule cannot read. Write the pattern at the call or in a const in the same file; for a time of day, call formatTimeOfDay.",
      intlTime:
        "Intl prints a time in the locale's convention ('1:13 PM' on one phone, '13:13' on the next). Use formatTimeOfDay from src/utils/formatters.ts.",
      dayPeriod:
        "The app's times are 24-hour ('19:42', 'before 07:00'), with no AM or PM.",
    },
  },
  create(context) {
    const home = context.options[0]?.home === true;
    /** Local names of date-fns' formatter in this file. */
    const formatters = new Set();

    /** The patterns an argument can hand the formatter: its string
     *  literals (both arms of a ternary), or those of the same-file const
     *  it names. null when none can be seen. */
    const patternsOf = (arg, depth = 0) => {
      const n = unwrap(arg);
      if (!n) return null;
      const text = stringValue(n);
      if (text !== null) return [text];
      if (n.type === "TemplateLiteral")
        return [n.quasis.map(quasiText).join("")];
      if (n.type === "ConditionalExpression") {
        const found = [
          ...(patternsOf(n.consequent, depth) ?? []),
          ...(patternsOf(n.alternate, depth) ?? []),
        ];
        return found.length ? found : null;
      }
      if (n.type === "Identifier" && depth === 0) {
        for (let s = context.sourceCode.getScope(n); s; s = s.upper) {
          const variable = s.set.get(n.name);
          if (!variable) continue;
          const def = variable.defs[0];
          if (
            def?.type === "Variable" &&
            def.parent?.kind === "const" &&
            def.node.init
          )
            return patternsOf(def.node.init, depth + 1);
          return null;
        }
      }
      return null;
    };

    return mergeVisitors(
      {
        ImportDeclaration(node) {
          const source = node.source.value;
          if (typeof source !== "string" || !/^date-fns(\/|$)/.test(source))
            return;
          for (const spec of node.specifiers) {
            if (
              spec.type === "ImportSpecifier" &&
              spec.imported.type === "Identifier" &&
              DATE_FNS_FORMATTERS.has(spec.imported.name)
            )
              formatters.add(spec.local.name);
            if (
              spec.type === "ImportDefaultSpecifier" &&
              /^date-fns\/(format|formatDate|lightFormat)$/.test(source)
            )
              formatters.add(spec.local.name);
          }
        },
        CallExpression(node) {
          if (home) return;
          const method = methodName(node);
          if (method === "toLocaleTimeString") {
            context.report({ node, messageId: "intlTime" });
            return;
          }
          if (
            (method === "toLocaleString" ||
              method === "toLocaleDateString" ||
              isDateTimeFormat(node.callee)) &&
            asksForATime(node.arguments)
          ) {
            context.report({ node, messageId: "intlTime" });
            return;
          }
          if (
            node.callee.type === "Identifier" &&
            formatters.has(node.callee.name)
          ) {
            const patterns = patternsOf(node.arguments[1]);
            if (patterns === null)
              context.report({ node, messageId: "unreadPattern" });
            else if (patterns.some(printsAClock))
              context.report({ node, messageId: "clockPattern" });
          }
        },
        NewExpression(node) {
          if (
            !home &&
            isDateTimeFormat(node.callee) &&
            asksForATime(node.arguments)
          )
            context.report({ node, messageId: "intlTime" });
        },
      },
      textVisitors((node, text) => {
        if (
          DAY_PERIOD.test(text) ||
          (node.type === "Literal" && BARE_DAY_PERIOD.test(text))
        )
          context.report({ node, messageId: "dayPeriod" });
      })
    );
  },
};

/* ── Units: spaced ("60 kg", "5.2 km", "5:34 /km", "1 h 5 min") ─────── */

const unitTreatment = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Units are spaced: '60 kg', '5.2 km', '5:34 /km', '3 min', '1 h 5 min', and a sign is '−0.27'",
    },
    schema: [],
    messages: {
      unspacedUnit:
        "An unspaced unit. The app writes '60 kg' and '5.2 km', a space before the unit. Grams on the food surface ('128g') are their own house style and are not checked.",
      gluedPace:
        "A pace glued to its unit. The app writes '5:34 /km', and a range '5:05–5:12 /km' with the unit once: use paceLabel or paceBandLabel from runLabels, or put {\" \"} before the unit in JSX.",
      paceRange:
        "Two paceLabels say the unit twice ('5:05 /km–5:12 /km'). paceBandLabel says it once, at the end.",
      gluedMinutes:
        "Minutes glued to their figure. The app writes '3 min': use formatDuration from src/utils/formatters.ts.",
      gluedHour:
        "An hour glued to its figure. The app writes '1 h 5 min': use formatDuration from src/utils/formatters.ts.",
      slashRate:
        "A rate written as '3 days/week' or '6/wk'. The app says '3 days a week', and a heading 'Runs per week'.",
      plusOnly:
        "A sign written for the positive case only leaves a negative to print a hyphen ('-0.27'). Use withSign or formatSigned from src/utils/formatters.ts, which write '−0.27' and '+0.25'.",
    },
  },
  create(context) {
    const report = (node, messageId) => context.report({ node, messageId });

    /** The node that stands for a paceUnitLabel(...) in JSX: its
     *  container, or the <span>s it opens. */
    const paceUnitTarget = (container) => {
      let target = container;
      for (;;) {
        const parent = target.parent;
        if (
          parent?.type !== "JSXElement" ||
          parent.openingElement.name.type !== "JSXIdentifier" ||
          parent.openingElement.name.name !== "span"
        )
          return target;
        const before = parent.children.slice(
          0,
          parent.children.indexOf(target)
        );
        if (!before.every((c) => c.type === "JSXText" && /^\s*$/.test(c.value)))
          return target;
        target = parent;
      }
    };

    return mergeVisitors(
      textVisitors((node, text, { follows, precedes }) => {
        if (/\d(kg|km)\b/.test(text) || (follows && /^(kg|km)\b/.test(text)))
          report(node, "unspacedUnit");
        if (
          /\d\/(km|mi)\b/.test(text) ||
          (follows && /^\/(km|mi)\b/.test(text))
        )
          report(node, "gluedPace");
        if (
          /(?<![\w.$])\d+(?:\.\d+)?min\b/.test(text) ||
          (follows && /^min\b/.test(text))
        )
          report(node, "gluedMinutes");
        if (
          /\dh\s+\d/.test(text) ||
          (precedes && /\dh\s+$/.test(text)) ||
          (follows &&
            (/^h\s+\d/.test(text) || (precedes && /^h\s+$/.test(text))))
        )
          report(node, "gluedHour");
        if (/[a-z×]\s?\/\s?(?:wk|week)\b(?!\/)/.test(text))
          report(node, "slashRate");
      }),
      {
        TemplateLiteral(node) {
          node.expressions.forEach((expression, i) => {
            const before = quasiText(node.quasis[i]);
            if (i > 0 && before === "" && isCallTo(expression, "paceUnitLabel"))
              report(expression, "gluedPace");
            if (
              i > 0 &&
              isCallTo(expression, "paceLabel") &&
              isCallTo(node.expressions[i - 1], "paceLabel") &&
              /^\s*[–-]\s*$/.test(before)
            )
              report(expression, "paceRange");
          });
        },
        JSXExpressionContainer(node) {
          if (!isCallTo(node.expression, "paceUnitLabel")) return;
          const target = paceUnitTarget(node);
          const siblings = jsxSiblings(target);
          if (!siblings) return;
          let i = siblings.indexOf(target) - 1;
          while (i >= 0 && isDroppedWhitespace(siblings[i])) i--;
          const value = siblings[i];
          if (!value) return;
          const spacer = stringValue(
            value.type === "JSXExpressionContainer" ? value.expression : null
          );
          if (spacer !== null && /\s$/.test(spacer)) return; // {" "}
          if (
            value.type === "JSXExpressionContainer" ||
            value.type === "JSXElement"
          )
            report(node, "gluedPace");
        },
        ConditionalExpression(node) {
          const test = unwrap(node.test);
          if (
            test?.type === "BinaryExpression" &&
            /^[<>]=?$/.test(test.operator) &&
            test.right.type === "Literal" &&
            test.right.value === 0 &&
            stringValue(node.consequent) === "+" &&
            stringValue(node.alternate) === ""
          )
            report(node, "plusOnly");
        },
      }
    );
  },
};

export default {
  meta: { name: "tropos" },
  rules: {
    "date-treatment": dateTreatment,
    "time-treatment": timeTreatment,
    "unit-treatment": unitTreatment,
  },
};
