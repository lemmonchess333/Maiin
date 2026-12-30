/**
 * The online half of the food search: Open Food Facts, asked only when the
 * person asks for it.
 *
 * Open Food Facts forbids a search on every keystroke and refuses more than
 * ten searches a minute from one address, so a search runs from the
 * "Search online" row or Return, the answers of this visit are kept, and the
 * phone holds itself under the limit and says so in words.
 *
 * It asks search.openfoodfacts.org. The older address
 * (world.openfoodfacts.org/cgi/search.pl) answers people who are not signed
 * in to Open Food Facts with a sign-in page. The barcode lookup
 * (FoodAnalyzer) stays on world.openfoodfacts.org, which still serves it.
 *
 * The new address lets a web page read its answer and does not name the
 * iPhone app's own origin (capacitor://localhost), so the phone asks through
 * Capacitor's native request, which is outside the browser's rule.
 *
 * No country is asked for. Products are sorted by whether every word typed
 * is in the name or brand, then by how many people have scanned them, which
 * puts the British packs first for British brands and leaves everything
 * else findable.
 */
import { CapacitorHttp } from "@capacitor/core";
import type { MealMicros } from "@/hooks/useMeals";
import { offHasNutrition, offProductToPortion } from "@/lib/offNutrition";
import { isNativePlatform } from "@/lib/platform";

export const OFF_SEARCH_ORIGIN = "https://search.openfoodfacts.org";

/** Open Food Facts allows ten a minute; two are left for the scanner and
 *  for a second phone on the same wifi. */
export const OFF_SEARCHES_A_MINUTE = 8;
const MINUTE_MS = 60_000;
const TIMEOUT_MS = 12_000;
/** Asked for many and shown few: half the entries for a common food are
 *  the same product again or hold no nutrition. */
const PAGE_SIZE = 50;
const SHOWN = 8;
const REMEMBERED = 30;

const FIELDS =
  "code,product_name,brands,nutriments,serving_size,unique_scans_n";

export interface OFFResult {
  name: string;
  brand: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  sodium?: number;
  micros?: MealMicros;
  servingSize: string;
  /** One of the foods the app itself knows, not an Open Food Facts product:
   *  no credit, and nothing was looked up online. */
  known?: true;
  /** F2: signal from the OFF mapper that a real serving size was
   *  available ('high') vs the fall-back per-100g default ('low').
   *  Drives the "Per-100g data only · Confirm serving size" banner
   *  in ServingSizeDrawer so the user knows the macro numbers are
   *  per 100g, not per actual serving. Optional for back-compat
   *  with existing fixtures. */
  unitConfidence?: "high" | "low";
}

/** What a search came to. `busy` is this phone holding itself back; nothing
 *  was asked. */
export type OffSearchAnswer =
  | { kind: "found"; foods: OFFResult[] }
  | { kind: "none" }
  | { kind: "busy" }
  | { kind: "failed" };

/** What the list says when a search gave no answer. */
export const OFF_SEARCH_TROUBLE = {
  failed: "Couldn’t search online.",
  busy: "Too many searches. Try again in a minute.",
} as const;

interface OffSearchHit {
  product_name?: unknown;
  brands?: unknown;
  serving_size?: unknown;
  nutriments?: unknown;
  unique_scans_n?: unknown;
}

const answers = new Map<string, OFFResult[]>();
let askedAt: number[] = [];

export function __resetOffSearchForTests(): void {
  answers.clear();
  askedAt = [];
}

/** One key for one search, however it was typed. The characters the search
 *  reads as instructions (a colon, brackets, a slash) are spaces, or
 *  "50/50 bread" comes back as an error. */
export function offSearchKey(query: string): string {
  return query
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[+!(){}[\]^"“”~*?:\\/|&=<>,;]/g, " ")
    .replace(/(^|\s)-+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function offSearchUrl(query: string): string {
  return `${OFF_SEARCH_ORIGIN}/search?q=${encodeURIComponent(offSearchKey(query))}&langs=en&page_size=${PAGE_SIZE}&fields=${FIELDS}`;
}

/** "xx:sainsbury-s" to "Sainsbury’s". The search gives a brand as its tag,
 *  or as it was typed in where there is no tag. */
export function offBrandName(raw: string): string {
  const tag = raw.replace(/^[a-z]{2}:/, "").trim();
  if (tag !== tag.toLowerCase() || tag.includes(" ")) return tag;
  return tag
    .replace(/-s(?=-|$)/g, "’s")
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function firstBrand(brands: unknown): string {
  const first = Array.isArray(brands)
    ? brands[0]
    : typeof brands === "string"
      ? brands.split(",")[0]
      : "";
  return typeof first === "string" ? offBrandName(first) : "";
}

function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * The products worth showing, best first: those with a name and figures,
 * each once.
 */
export function rankOffHits(hits: unknown, query: string): OFFResult[] {
  if (!Array.isArray(hits)) return [];
  const asked = words(query);
  const rows = hits.flatMap((raw: OffSearchHit | null, order) => {
    const name =
      typeof raw?.product_name === "string" ? raw.product_name.trim() : "";
    if (!raw || !name) return [];
    const product = {
      product_name: name,
      brands: firstBrand(raw.brands),
      serving_size:
        typeof raw.serving_size === "string" ? raw.serving_size : "",
      nutriments: (raw.nutriments ?? {}) as Record<string, unknown>,
    };
    if (!offHasNutrition(product)) return [];
    const said = words(`${name} ${product.brands}`);
    const scans = Number(raw.unique_scans_n);
    return [
      {
        product,
        order,
        scans: Number.isFinite(scans) ? scans : 0,
        // "bean" is in "beans", as the person means it.
        whole: asked.every((w) => said.some((s) => s.startsWith(w))),
      },
    ];
  });
  rows.sort(
    (a, b) =>
      Number(b.whole) - Number(a.whole) ||
      b.scans - a.scans ||
      a.order - b.order
  );
  const seen = new Set<string>();
  const foods: OFFResult[] = [];
  for (const { product } of rows) {
    const key = `${words(product.product_name).join(" ")}|${product.brands.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { servingGrams: _grams, ...food } = offProductToPortion(product);
    foods.push(food);
    if (foods.length === SHOWN) break;
  }
  return foods;
}

async function askOpenFoodFacts(url: string): Promise<unknown> {
  if (isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url,
      headers: {
        Accept: "application/json",
        // Open Food Facts asks an app to say which it is.
        "User-Agent": `Tropos/${typeof __APP_VERSION__ === "undefined" ? "dev" : __APP_VERSION__}`,
      },
      responseType: "json",
      connectTimeout: TIMEOUT_MS,
      readTimeout: TIMEOUT_MS,
    });
    if (res.status !== 200) throw new Error(`OFF HTTP ${res.status}`);
    return typeof res.data === "string" ? JSON.parse(res.data) : res.data;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`OFF HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Searches Open Food Facts for `query`, or answers from what it said
 *  earlier in this visit. Never throws. A search the person has typed past
 *  is let finish: it has been counted already, and its answer is kept for
 *  when they come back to it. */
export async function searchOpenFoodFacts(
  query: string,
  now = Date.now()
): Promise<OffSearchAnswer> {
  const key = offSearchKey(query);
  if (!key) return { kind: "none" };
  const known = answers.get(key);
  if (known) return answerOf(known);
  askedAt = askedAt.filter((at) => at <= now && now - at < MINUTE_MS);
  if (askedAt.length >= OFF_SEARCHES_A_MINUTE) return { kind: "busy" };
  askedAt.push(now);
  try {
    const data = (await askOpenFoodFacts(offSearchUrl(query))) as {
      hits?: unknown;
    } | null;
    // A page of HTML, or an error object, is not "no foods".
    if (!Array.isArray(data?.hits)) return { kind: "failed" };
    const foods = rankOffHits(data.hits, query);
    if (answers.size >= REMEMBERED) {
      const oldest = answers.keys().next();
      if (!oldest.done) answers.delete(oldest.value);
    }
    answers.set(key, foods);
    return answerOf(foods);
  } catch {
    return { kind: "failed" };
  }
}

function answerOf(foods: OFFResult[]): OffSearchAnswer {
  return foods.length > 0 ? { kind: "found", foods } : { kind: "none" };
}
