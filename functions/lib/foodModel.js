"use strict";

/**
 * The Gemini model behind both food analyses (`analyzeFood`, a photo, and
 * `analyzeFoodText`, a typed meal), and the parts of a request and a
 * response that depend on which model it is.
 *
 * Both called `gemini-2.0-flash` until Vertex AI retired it, and
 * `gemini-2.5-flash` is retiring too, so the next step is the 3.x line:
 * `gemini-3.8-flash`, with no retirement date announced, the owner's choice
 * over 3.5 Flash and 3.1 Flash-Lite (Ship1 in the plan file has the dates).
 *
 * 3.8 Flash is not served from single regions. Google's model page lists
 * the global endpoint and the `us` and `eu` multi-regions only, so asking
 * us-central1 (where the functions run, and where 2.0 Flash was served)
 * failed every scan and every typed meal with a 4xx from the first
 * TestFlight build. `us` keeps the processing in one jurisdiction, which
 * the global endpoint does not promise. A multi-region has its own host,
 * `aiplatform.us.rep.googleapis.com`, not a `us-` prefix.
 *
 * Gemini 3 and later models think before they answer, which changes three
 * settings:
 *   - Thinking is set by level; the old token budget is deprecated and can
 *     fail a request with 400. 3.8 Flash takes LOW, MEDIUM or HIGH and
 *     defaults to MEDIUM. LOW, because a person is waiting at the camera
 *     and reading a plate is a short task.
 *   - The output cap counts the thinking as well as the answer, so it has
 *     room for both: a cap the thinking used up would cut the JSON short.
 *   - Temperature stays at the model's default. Google advises against
 *     lowering it on Gemini 3, which the old 0.1 and 0.2 did.
 * The answer is asked for as JSON, which the parsers downstream still
 * defend against anyway.
 */
const FOOD_MODEL = "gemini-3.8-flash";
const FOOD_MODEL_LOCATION = "us";

/** The generateContent endpoint for the food model in this project. */
function foodModelUrl(projectId) {
  return (
    `https://aiplatform.${FOOD_MODEL_LOCATION}.rep.googleapis.com/v1/projects/` +
    `${projectId}/locations/${FOOD_MODEL_LOCATION}/publishers/google/models/` +
    `${FOOD_MODEL}:generateContent`
  );
}

/** Generation settings shared by both food requests. */
function foodGenerationConfig() {
  return {
    responseMimeType: "application/json",
    maxOutputTokens: 8192,
    thinkingConfig: { thinkingLevel: "LOW" },
  };
}

/**
 * The answer's text: every text part of the first candidate that is not
 * the model's own thinking, joined. Null when the response has no parts.
 */
function foodResponseText(data) {
  const parts =
    data &&
    data.candidates &&
    data.candidates[0] &&
    data.candidates[0].content &&
    data.candidates[0].content.parts;
  if (!Array.isArray(parts)) return null;
  return parts
    .filter((part) => part && typeof part.text === "string" && !part.thought)
    .map((part) => part.text)
    .join("");
}

/**
 * Validate and normalize the JSON returned by Gemini for analyzeFood and
 * analyzeFoodText so prompt-injected responses cannot return arbitrary JSON
 * payloads, unbounded strings/arrays, or malformed non-object shapes as HTTP 200.
 *
 * Returns null when the payload is not a valid nutrition analysis object.
 */
const MAX_FOOD_ITEMS = 25;
const MAX_NAME_CHARS = 120;
const MAX_PORTION_CHARS = 80;
const VALID_CONFIDENCE = new Set(["high", "medium", "low"]);

function clampFoodNumber(value, max) {
  if (typeof value === "string" && value.trim() !== "") {
    value = Number(value);
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(Math.round(value * 10) / 10, max);
}

function sanitizeFoodAnalysisResponse(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rawName = typeof raw.foodName === "string" ? raw.foodName.trim() : "";
  if (!rawName) return null;
  if (!Array.isArray(raw.items)) return null;

  const items = [];
  for (const entry of raw.items.slice(0, MAX_FOOD_ITEMS)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!name) continue;
    const portionSize =
      typeof entry.portionSize === "string"
        ? entry.portionSize.trim().slice(0, MAX_PORTION_CHARS)
        : "1 serving";
    items.push({
      name: name.slice(0, MAX_NAME_CHARS),
      portionSize: portionSize || "1 serving",
      calories: clampFoodNumber(entry.calories, 15000),
      protein: clampFoodNumber(entry.protein, 1000),
      carbs: clampFoodNumber(entry.carbs, 2000),
      fat: clampFoodNumber(entry.fat, 1000),
    });
  }

  const rawConfidence =
    typeof raw.confidence === "string"
      ? raw.confidence.trim().toLowerCase()
      : "medium";
  const confidence = VALID_CONFIDENCE.has(rawConfidence)
    ? rawConfidence
    : "medium";

  const sum = (field) =>
    Math.round(items.reduce((acc, it) => acc + it[field], 0) * 10) / 10;

  return {
    foodName: rawName.slice(0, MAX_NAME_CHARS),
    items,
    totalCalories:
      items.length > 0 && !(Number(raw.totalCalories) > 0)
        ? sum("calories")
        : clampFoodNumber(raw.totalCalories, 25000),
    totalProtein:
      items.length > 0 && !(Number(raw.totalProtein) > 0)
        ? sum("protein")
        : clampFoodNumber(raw.totalProtein, 1500),
    totalCarbs:
      items.length > 0 && !(Number(raw.totalCarbs) > 0)
        ? sum("carbs")
        : clampFoodNumber(raw.totalCarbs, 3000),
    totalFat:
      items.length > 0 && !(Number(raw.totalFat) > 0)
        ? sum("fat")
        : clampFoodNumber(raw.totalFat, 1500),
    confidence,
  };
}

module.exports = {
  FOOD_MODEL,
  FOOD_MODEL_LOCATION,
  foodModelUrl,
  foodGenerationConfig,
  foodResponseText,
  sanitizeFoodAnalysisResponse,
};
