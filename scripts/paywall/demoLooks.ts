/**
 * What the Pro offer's demo copies by hand, and how each copy is kept in
 * step with the app.
 *
 * `src/components/paywall/ScanDemo.tsx` draws a meal logged from a photo
 * at a phone's size. Some of it is the app's own parts, rendered live
 * (the calorie wheel, the week, the macros), and needs nothing. The rest
 * is drawn by hand after the app's screens: the camera, the result
 * sheet, the Food page's header, field and food log, the food's flight
 * to the wheel, and both tab bars. A hand-drawn copy goes stale the day
 * its screen changes: the demo showed the Food page from before Food11
 * for weeks, and the web's tab bar after the iPhone got its own.
 *
 * So each screen it copies is listed here with a fingerprint of how it
 * looks: the elements, their classes and attributes and the words they
 * show, and nothing of the logic around them. `demoLooks.test.ts` fails
 * when a fingerprint moves. Then look at the demo beside the screen
 * (`/dev/ui`, "Pro offer demo", in a dev or test build), change the demo
 * if it no longer matches, and write the new fingerprints with
 * `npm run pin:pro-demo`. A Swift file has no JSX, so its whole text is
 * the fingerprint.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

export const DEMO_LOOKS_MANIFEST = "scripts/paywall/demoLooks.manifest.json";

/** The screens the demo copies by hand, and what of each it draws. */
export const DEPICTED: Readonly<Record<string, string>> = {
  "src/pages/Food.tsx": "the Food page: its order, wheel to food log",
  "src/components/food/FoodDateBar.tsx": "the Food page's header row",
  "src/components/food/FoodComposerCard.tsx": "the field: pencil and camera",
  "src/components/food/FoodRow.tsx": "a meal's row in the food log",
  "src/components/food/FoodTimeline.tsx": "the food log's card and captions",
  "src/components/food/FoodLogFlight.tsx": "the food's flight to the wheel",
  "src/components/FoodCameraModal.tsx": "the camera and its reading",
  "src/components/FoodAnalyzer.tsx": "the result sheet",
  "src/components/BottomNavigation.tsx": "the web's tab bar",
  "ios/App/App/TroposTabBarPlugin.swift": "the iPhone's tab bar",
};

function jsxLook(path: string, source: string): string {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const parts: string[] = [];
  const insideJsx = (node: ts.Node): boolean => {
    for (let at = node.parent; at; at = at.parent) {
      if (ts.isJsxElement(at) || ts.isJsxSelfClosingElement(at)) return true;
      if (ts.isJsxFragment(at)) return true;
    }
    return false;
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      parts.push(`<${node.tagName.getText(file)}`);
      for (const attr of node.attributes.properties) {
        if (ts.isJsxAttribute(attr)) parts.push(`@${attr.name.getText(file)}`);
      }
    } else if (ts.isJsxText(node)) {
      const text = node.getText(file).replace(/\s+/g, " ").trim();
      if (text) parts.push(`"${text}"`);
    } else if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      insideJsx(node)
    ) {
      parts.push(`'${node.text}'`);
    } else if (ts.isTemplateExpression(node) && insideJsx(node)) {
      parts.push(`\`${node.head.text}`);
      for (const span of node.templateSpans) parts.push(span.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return parts.join("\n");
}

/** How a file looks, as a short hash: for TSX the JSX it draws, for
 *  anything else its whole text. */
export function lookFingerprint(path: string, source: string): string {
  const look = path.endsWith(".tsx") ? jsxLook(path, source) : source;
  return createHash("sha256").update(look).digest("hex").slice(0, 16);
}

export function currentLooks(root = process.cwd()): Record<string, string> {
  return Object.fromEntries(
    Object.keys(DEPICTED).map((path) => [
      path,
      lookFingerprint(path, readFileSync(resolve(root, path), "utf8")),
    ])
  );
}
