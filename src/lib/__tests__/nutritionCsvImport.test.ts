import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { Timestamp } from "firebase/firestore";
import {
  readDoc,
  resetFirestore,
  seedFirestore,
  writeLog,
} from "@/test/firestoreHarness";
import { localDateString } from "@/lib/dateHelpers";
import { exportMealsCSV } from "@/lib/export";
import { UnclearDateOrderError } from "@/lib/importResult";
import {
  MAX_IMPORTED_MEALS,
  NutritionCsvImportError,
  importNutritionCsv,
  parseNutritionCsv,
} from "@/lib/nutritionCsvImport";

const TODAY = "2026-10-25";

beforeEach(() => {
  resetFirestore();
});

describe("parseNutritionCsv", () => {
  it("parses Tropos exported meals CSV with exact macros and deterministic IDs", () => {
    const csv = [
      "Date,Meal,Calories,Protein (g),Carbs (g),Fat (g)",
      '2026-10-20,"Oats, whey & berries",520,42.5,61,11.2',
      '2026-10-20,"Oats, whey & berries",520,42.5,61,11.2',
      "2026-10-21,Chicken rice bowl,680,55,74,16",
      "2026-11-15,Future meal,400,30,40,10",
    ].join("\n");

    const { meals: first, futureRows } = parseNutritionCsv(csv, {
      todayKey: TODAY,
    });
    const { meals: second } = parseNutritionCsv(csv, { todayKey: TODAY });

    expect(first).toHaveLength(3);
    expect(futureRows).toBe(1);
    expect(first[0].data.foodName).toBe("Oats, whey & berries");
    expect(first[0].data.totalCalories).toBe(520);
    expect(first[0].data.totalProtein).toBe(42.5);
    // Duplicate meals on the same day receive distinct deterministic IDs.
    expect(first[0].docId).not.toBe(first[1].docId);
    expect(first.map((m) => m.docId)).toEqual(second.map((m) => m.docId));
  });

  it("parses MyFitnessPal diary export with Carbohydrates (g) and extra columns", () => {
    const csv = [
      "Date,Meal,Calories,Fat (g),Saturated Fat,Sodium (mg),Carbohydrates (g),Fiber,Sugar,Protein (g)",
      "2026-10-18,Breakfast,485,12.5,3,310,58,6,14,34",
      "2026-10-18,Lunch,710,18,4,620,82,9,7,52",
      "2026-10-18,Water,0,0,0,0,0,0,0,0",
    ].join("\n");

    const { meals: parsed } = parseNutritionCsv(csv, { todayKey: TODAY });
    expect(parsed).toHaveLength(2);
    expect(parsed[0].data.foodName).toBe("Breakfast");
    expect(parsed[0].data.totalCarbs).toBe(58);
    expect(parsed[1].data.totalProtein).toBe(52);
  });

  it("parses Cronometer and Lose It! exports with Energy (kcal), Day, and European decimals", () => {
    const cronometer = [
      "Day;Food Name;Energy (kcal);Protein (g);Carbs (g);Fat (g)",
      "19/10/2026;Greek yoghurt & honey;290,4;24,5;31,2;6,5",
      "20/10/2026;Salmon & sweet potato;640;46;52;24",
    ].join("\n");

    const { meals: parsed } = parseNutritionCsv(cronometer, {
      todayKey: TODAY,
    });
    expect(parsed).toHaveLength(2);
    expect(parsed[0].date).toBe("2026-10-19");
    expect(parsed[0].data.totalCalories).toBe(290);
    expect(parsed[0].data.totalProtein).toBe(24.5);

    const loseIt = [
      "Date,Name,Type,Quantity,Units,Calories,Fat (g),Protein (g),Carbohydrates (g)",
      "10/21/2026,Egg white scramble,Breakfast,1,serving,310,8,38,12",
    ].join("\n");
    const { meals: parsedLoseIt } = parseNutritionCsv(loseIt, {
      todayKey: TODAY,
    });
    expect(parsedLoseIt).toHaveLength(1);
    expect(parsedLoseIt[0].date).toBe("2026-10-21");
    expect(parsedLoseIt[0].data.foodName).toBe("Egg white scramble");
  });

  it("throws typed NutritionCsvImportError for empty, unrecognized, or zero-entry CSVs", () => {
    expect(() => parseNutritionCsv("Date,Meal,Calories")).toThrowError(
      NutritionCsvImportError
    );
    try {
      parseNutritionCsv("Foo,Bar\n1,2");
    } catch (err) {
      expect(err).toBeInstanceOf(NutritionCsvImportError);
      expect((err as NutritionCsvImportError).code).toBe(
        "CSV_UNRECOGNIZED_FORMAT"
      );
    }
    try {
      parseNutritionCsv(
        "Date,Meal,Calories,Protein (g)\n2026-10-20,Water,0,0",
        { todayKey: TODAY }
      );
    } catch (err) {
      expect(err).toBeInstanceOf(NutritionCsvImportError);
      expect((err as NutritionCsvImportError).code).toBe("CSV_NO_ENTRIES");
    }
  });
});

describe("dates written as three numbers", () => {
  const breakfasts = (rows: string[]) =>
    [
      "Date,Meal,Calories,Protein (g),Carbohydrates (g),Fat (g)",
      ...rows.map((date) => `${date},Porridge,350,12,55,8`),
    ].join("\n");
  const days = (csv: string, options = {}) =>
    parseNutritionCsv(csv, {
      todayKey: TODAY,
      region: null,
      ...options,
    }).meals.map((meal) => meal.date);

  it("reads every row the way the whole file is written", () => {
    expect(
      days(breakfasts(["03/04/2026", "04/04/2026", "13/04/2026"]))
    ).toEqual(["2026-04-03", "2026-04-04", "2026-04-13"]);
    expect(
      days(breakfasts(["04/03/2026", "04/04/2026", "04/13/2026"]))
    ).toEqual(["2026-04-03", "2026-04-04", "2026-04-13"]);
  });

  it("asks where neither the file nor the phone can say", () => {
    const csv = breakfasts(["03/04/2026"]);
    expect(() => days(csv)).toThrowError(UnclearDateOrderError);
    expect(days(csv, { dateOrder: "mdy" })).toEqual(["2026-03-04"]);
  });
});

describe("importNutritionCsv", () => {
  const MEALS = "users/u-1/meals";
  const HEAD = "Date,Meal,Calories,Protein (g),Carbs (g),Fat (g)";
  const run = (rows: string[]) =>
    importNutritionCsv("u-1", [HEAD, ...rows].join("\n"), { todayKey: TODAY });
  const coffee = {
    date: "2026-10-18",
    foodName: "Flat white",
    totalCalories: 120,
    totalProtein: 6.5,
    totalCarbs: 9,
    totalFat: 6,
    items: [],
    createdAt: Timestamp.fromMillis(Date.UTC(2026, 9, 18, 8)),
  };
  const COFFEE = "2026-10-18,Flat white,120,6.5,9,6";
  const savedMeals = () =>
    writeLog().filter((write) => write.path.startsWith(MEALS));

  it("saves each meal in the diary", async () => {
    expect(
      await run([
        "2026-10-18,Oats,450,35,55,9",
        "2026-10-20,Pasta,720,40,95,18",
      ])
    ).toEqual({
      importedCount: 2,
      newCount: 2,
      alreadyHere: 0,
      futureRows: 0,
      unreadRows: 0,
      earliestDate: "2026-10-18",
      latestDate: "2026-10-20",
    });
    const [oats] = savedMeals();
    expect(oats.path).toMatch(/^users\/u-1\/meals\/csv-[0-9a-f]{8}$/);
    expect(readDoc(oats.path)).toMatchObject({
      date: "2026-10-18",
      foodName: "Oats",
      totalCalories: 450,
    });
  });

  it("names the dates where they are all that is wrong with a file", async () => {
    await expect(run(["2031-04-13,Oats,450,35,55,9"])).rejects.toThrow(
      "No valid meal entries were found in this CSV. 1 row had a date in the future, so it was left out."
    );
  });

  it("adds nothing with the file Tropos exported", async () => {
    seedFirestore({
      [`${MEALS}/a`]: coffee,
      [`${MEALS}/b`]: coffee,
      [`${MEALS}/c`]: {
        ...coffee,
        foodName: "=Porridge, oats",
        totalFat: 7.34,
      },
    });
    const file = await exportMealsCSV("u-1");
    expect(
      await importNutritionCsv("u-1", file, { todayKey: TODAY })
    ).toMatchObject({ importedCount: 0, alreadyHere: 3 });
    expect(savedMeals()).toEqual([]);
  });

  it("lets a meal in the diary stand for one in the file, not for every one like it", async () => {
    seedFirestore({ [`${MEALS}/a`]: coffee });
    expect(await run([COFFEE, COFFEE, COFFEE])).toMatchObject({
      importedCount: 2,
      alreadyHere: 1,
    });
    // And the same file again finds all three.
    expect(await run([COFFEE, COFFEE, COFFEE])).toMatchObject({
      importedCount: 0,
      alreadyHere: 3,
    });
  });

  it("brings back a meal that was imported and then deleted", async () => {
    await run([COFFEE]);
    const [{ path }] = savedMeals();
    seedFirestore({
      [path]: { ...readDoc(path), deletedAt: Timestamp.now() },
    });
    expect(await run([COFFEE])).toMatchObject({ importedCount: 1 });
    expect(readDoc(path)).toMatchObject({
      foodName: "Flat white",
      deletedAt: null,
    });
  });

  it("keeps the newest of more meals than it takes, and counts the rest", async () => {
    const start = new Date(2022, 0, 1);
    const rows = Array.from({ length: MAX_IMPORTED_MEALS + 40 }, (_, i) => {
      const day = new Date(start);
      day.setDate(day.getDate() + Math.floor(i / 4));
      return `${localDateString(day)},Meal ${i},400,30,40,10`;
    });
    const result = await run(rows);
    expect(result).toMatchObject({
      importedCount: MAX_IMPORTED_MEALS,
      newCount: MAX_IMPORTED_MEALS + 40,
      earliestDate: "2022-01-11",
      latestDate: rows[rows.length - 1].slice(0, 10),
    });
  });
});
