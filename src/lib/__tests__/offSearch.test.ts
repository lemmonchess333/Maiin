import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { capacitorPlugin } from "@/test/capacitorPlugin";
import {
  __resetOffSearchForTests,
  offBrandName,
  offSearchKey,
  offSearchUrl,
  OFF_SEARCHES_A_MINUTE,
  OFF_SEARCH_ORIGIN,
  rankOffHits,
  searchOpenFoodFacts,
} from "@/lib/offSearch";

const native = vi.hoisted(() => ({ on: false, get: vi.fn() }));
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => native.on }));
vi.mock("@capacitor/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@capacitor/core")>()),
  CapacitorHttp: capacitorPlugin({ get: native.get }),
}));

const FIGURES = {
  "energy-kcal_100g": 362,
  proteins_100g: 12,
  carbohydrates_100g: 69,
  fat_100g: 2,
};
/** A product as search.openfoodfacts.org sends it. */
const hit = (over: Record<string, unknown> = {}) => ({
  code: "5010029000016",
  product_name: "Weetabix",
  brands: ["Weetabix"],
  serving_size: "37.5 g",
  unique_scans_n: 900,
  nutriments: FIGURES,
  ...over,
});
const answer = (body: unknown, init?: ResponseInit) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), init);

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  __resetOffSearchForTests();
  native.on = false;
  native.get.mockReset();
  fetchMock = vi.fn(async () => answer({ hits: [hit()] }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the address", () => {
  it("asks for the words and for no country or tag", () => {
    const url = new URL(offSearchUrl("Heinz baked beans"));
    expect(url.origin).toBe(OFF_SEARCH_ORIGIN);
    expect(url.pathname).toBe("/search");
    expect(url.searchParams.get("q")).toBe("heinz baked beans");
    /* `countries_tags_contains=en` asked for food from a country called
       "en", and every search came back empty. */
    expect(url.search).not.toMatch(/countr|_tags_|tag_/i);
    expect([...url.searchParams.keys()].sort()).toEqual([
      "fields",
      "langs",
      "page_size",
      "q",
    ]);
  });

  it("is one the page's own policy lets it reach", () => {
    const html = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../../../index.html"),
      "utf8"
    );
    const policy = html.match(
      /http-equiv="Content-Security-Policy"\s+content="([\s\S]*?)"/
    )![1];
    const connect = policy
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .find(([name]) => name === "connect-src")!;
    expect(connect).toContain(OFF_SEARCH_ORIGIN);
    // The barcode lookup's own host.
    expect(connect).toContain("https://world.openfoodfacts.org");
  });

  it("drops the marks the search reads as instructions", () => {
    expect(offSearchKey("  50/50   Bread ")).toBe("50 50 bread");
    expect(offSearchKey("brands:heinz (tomato)")).toBe("brands heinz tomato");
    expect(offSearchKey("Sainsbury’s -light")).toBe("sainsbury's light");
  });
});

describe("what comes back", () => {
  it("is a food the page can open, per the serving it names", async () => {
    const result = await searchOpenFoodFacts("weetabix");
    expect(result).toEqual({
      kind: "found",
      foods: [
        expect.objectContaining({
          name: "Weetabix",
          brand: "Weetabix",
          servingSize: "37.5 g",
          calories: 136,
          unitConfidence: "high",
        }),
      ],
    });
  });

  it("leaves out products with no nutrition or no name", () => {
    expect(
      rankOffHits(
        [
          hit({ product_name: "No figures", nutriments: {} }),
          hit({ product_name: "No list", nutriments: undefined }),
          hit({ product_name: "  " }),
          hit({ product_name: undefined }),
          null,
          hit(),
        ],
        "weetabix"
      ).map((food) => food.name)
    ).toEqual(["Weetabix"]);
  });

  it("puts what holds every word first, then what most people scan", () => {
    const names = rankOffHits(
      [
        hit({
          product_name: "Tomato soup",
          brands: ["Other"],
          unique_scans_n: 9000,
        }),
        hit({
          product_name: "Baked beans",
          brands: ["Corner shop"],
          unique_scans_n: 3,
        }),
        hit({
          product_name: "Baked Beanz",
          brands: ["Heinz"],
          unique_scans_n: 700,
        }),
        hit({
          product_name: "Beans baked in sauce",
          brands: ["Heinz"],
          unique_scans_n: 40,
        }),
      ],
      "heinz baked bean"
    ).map((food) => food.name);
    expect(names).toEqual([
      "Baked Beanz",
      "Beans baked in sauce",
      "Tomato soup",
      "Baked beans",
    ]);
  });

  it("shows one product once, and at most eight", () => {
    expect(
      rankOffHits(
        [hit(), hit({ code: "2" }), hit({ product_name: "WEETABIX " })],
        "w"
      )
    ).toHaveLength(1);
    expect(
      rankOffHits(
        Array.from({ length: 30 }, (_, i) =>
          hit({ product_name: `Food ${i}` })
        ),
        "food"
      )
    ).toHaveLength(8);
  });

  it("names a brand as it is written", () => {
    expect(offBrandName("xx:sainsbury-s")).toBe("Sainsbury’s");
    expect(offBrandName("en:uncle-ben-s")).toBe("Uncle Ben’s");
    expect(offBrandName("Marks & Spencer")).toBe("Marks & Spencer");
  });

  it("tells nothing found from no answer", async () => {
    fetchMock.mockImplementationOnce(async () => answer({ hits: [] }));
    expect(await searchOpenFoodFacts("qqq")).toEqual({ kind: "none" });
    // A sign-in page with a 200 on it, as the old address gave.
    fetchMock.mockImplementationOnce(async () => answer("<html>Log in</html>"));
    expect(await searchOpenFoodFacts("a1")).toEqual({ kind: "failed" });
    fetchMock.mockImplementationOnce(async () => answer({ errors: ["no"] }));
    expect(await searchOpenFoodFacts("a2")).toEqual({ kind: "failed" });
    fetchMock.mockImplementationOnce(async () => answer("", { status: 503 }));
    expect(await searchOpenFoodFacts("a3")).toEqual({ kind: "failed" });
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError("offline");
    });
    expect(await searchOpenFoodFacts("a4")).toEqual({ kind: "failed" });
  });
});

describe("how often it asks", () => {
  it("answers the same words from memory, however they were typed", async () => {
    await searchOpenFoodFacts("Weetabix");
    await searchOpenFoodFacts(" weetabix ");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not remember a failure", async () => {
    fetchMock.mockImplementationOnce(async () => answer("", { status: 503 }));
    await searchOpenFoodFacts("weetabix");
    expect((await searchOpenFoodFacts("weetabix")).kind).toBe("found");
  });

  it("holds itself to eight a minute, and says so without asking", async () => {
    expect(OFF_SEARCHES_A_MINUTE).toBe(8);
    const start = 1_000_000;
    for (let i = 0; i < OFF_SEARCHES_A_MINUTE; i++)
      expect((await searchOpenFoodFacts(`food ${i}`, start + i)).kind).toBe(
        "found"
      );
    expect(await searchOpenFoodFacts("one more", start + 1000)).toEqual({
      kind: "busy",
    });
    expect(fetchMock).toHaveBeenCalledTimes(OFF_SEARCHES_A_MINUTE);
    // What is already known is still there to be read.
    expect((await searchOpenFoodFacts("food 0", start + 1000)).kind).toBe(
      "found"
    );
    // A minute after the first of them there is room for one.
    expect((await searchOpenFoodFacts("one more", start + 60_000)).kind).toBe(
      "found"
    );
    expect(await searchOpenFoodFacts("two more", start + 60_000)).toEqual({
      kind: "busy",
    });
  });

  it("is not shut for good by a clock put back", async () => {
    for (let i = 0; i < OFF_SEARCHES_A_MINUTE; i++)
      await searchOpenFoodFacts(`food ${i}`, 9_000_000);
    expect((await searchOpenFoodFacts("later", 1_000_000)).kind).toBe("found");
  });
});

describe("on the iPhone", () => {
  it("asks outside the web view, which the new address does not answer", async () => {
    native.on = true;
    native.get.mockResolvedValue({ status: 200, data: { hits: [hit()] } });
    expect((await searchOpenFoodFacts("weetabix")).kind).toBe("found");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(native.get).toHaveBeenCalledTimes(1);
    const [options] = native.get.mock.calls[0];
    expect(options.url).toBe(offSearchUrl("weetabix"));
    expect(options.headers["User-Agent"]).toMatch(/^Tropos\/\S+$/);
  });

  it("reads an answer that came as text, and refuses an error", async () => {
    native.on = true;
    native.get.mockResolvedValueOnce({
      status: 200,
      data: JSON.stringify({ hits: [hit()] }),
    });
    expect((await searchOpenFoodFacts("one")).kind).toBe("found");
    native.get.mockResolvedValueOnce({ status: 429, data: "" });
    expect((await searchOpenFoodFacts("two")).kind).toBe("failed");
    native.get.mockRejectedValueOnce(new Error("offline"));
    expect((await searchOpenFoodFacts("three")).kind).toBe("failed");
  });
});
