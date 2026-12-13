import { Timestamp } from "firebase/firestore";
import { createMealEntry, undoMealEntries } from "@/lib/mealEntry";
import { scopedKey, readString, writeString, remove } from "@/lib/localStore";
import { stripUndefined } from "@/lib/firestoreGuards";
import {
  buildQuickAddMealPayload,
  type QuickAddItem,
} from "@/lib/quickAddOrder";

function scaleOpt(val: number | undefined, mult: number): number | undefined {
  if (val === undefined || !Number.isFinite(val)) return undefined;
  return Math.round(val * mult * 10) / 10;
}

function scaleMicrosBag(
  micros: Record<string, number> | undefined,
  mult: number
): Record<string, number> | undefined {
  if (!micros) return undefined;
  const out: Record<string, number> = {};
  let any = false;
  for (const [k, v] of Object.entries(micros)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      out[k] = Math.round(v * mult * 10) / 10;
      any = true;
    }
  }
  return any ? out : undefined;
}

export function scaleQuickMeal(
  meal: QuickAddItem,
  multiplier: number
): QuickAddItem {
  if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 20)
    throw new Error("Choose a portion greater than 0 and no more than 20.");
  const portion = (label: string) =>
    multiplier === 1 ? label : `${multiplier} × ${label}`;
  const scaledFiber = scaleOpt(meal.fiber, multiplier);
  const scaledSugar = scaleOpt(meal.sugar, multiplier);
  const scaledSodium = scaleOpt(meal.sodium, multiplier);
  const scaledMicros = scaleMicrosBag(meal.micros, multiplier);
  return {
    ...meal,
    cal: meal.cal * multiplier,
    pro: meal.pro * multiplier,
    carb: meal.carb * multiplier,
    fat: meal.fat * multiplier,
    ...(scaledFiber !== undefined ? { fiber: scaledFiber } : {}),
    ...(scaledSugar !== undefined ? { sugar: scaledSugar } : {}),
    ...(scaledSodium !== undefined ? { sodium: scaledSodium } : {}),
    ...(scaledMicros ? { micros: scaledMicros } : {}),
    portionSize: portion(meal.portionSize),
    ...(meal.bundle
      ? {
          bundle: {
            ...meal.bundle,
            items: meal.bundle.items.map((i) => {
              const iFiber = scaleOpt(i.fiber, multiplier);
              const iSugar = scaleOpt(i.sugar, multiplier);
              const iSodium = scaleOpt(i.sodium, multiplier);
              const iMicros = scaleMicrosBag(i.micros, multiplier);
              return {
                ...i,
                portionSize: portion(i.portionSize),
                calories: i.calories * multiplier,
                protein: i.protein * multiplier,
                carbs: i.carbs * multiplier,
                fat: i.fat * multiplier,
                ...(iFiber !== undefined ? { fiber: iFiber } : {}),
                ...(iSugar !== undefined ? { sugar: iSugar } : {}),
                ...(iSodium !== undefined ? { sodium: iSodium } : {}),
                ...(iMicros ? { micros: iMicros } : {}),
              };
            }),
          },
        }
      : {}),
  };
}

/** The retry identity is retained until this phone has accepted the write. */
export async function saveQuickMeal(
  uid: string,
  meal: QuickAddItem,
  date: string,
  slot?: string | null
) {
  if (meal.example) throw new Error("Describe your own meal before logging.");
  const payload = buildQuickAddMealPayload(meal);
  const data = stripUndefined({
    date,
    foodName: payload.foodName,
    items: payload.items,
    totalCalories: meal.cal,
    totalProtein: meal.pro,
    totalCarbs: meal.carb,
    totalFat: meal.fat,
    ...(meal.fiber !== undefined ? { totalFiber: meal.fiber } : {}),
    ...(meal.sugar !== undefined ? { totalSugar: meal.sugar } : {}),
    ...(meal.sodium !== undefined ? { totalSodium: meal.sodium } : {}),
    ...(meal.micros && Object.keys(meal.micros).length > 0
      ? { totalMicros: meal.micros }
      : {}),
    confidence: "quick-add",
    ...(slot ? { meal: slot } : {}),
  });
  const key = scopedKey(`tropos-quick-meal-retry:${JSON.stringify(data)}`, uid);
  const id = readString(key) ?? crypto.randomUUID();
  if (!writeString(key, id))
    throw new Error(
      "Couldn’t keep this entry for retry. Check device storage."
    );
  await createMealEntry(uid, { ...data, createdAt: Timestamp.now() }, id);
  remove(key);
  return () => undoMealEntries(uid, [id]);
}
