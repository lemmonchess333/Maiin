import { useRef, useState } from "react";
import { filterIdentifiableAiItems } from "@/lib/aiFoodIdentification";
import { auth } from "@/lib/firebase";
import { logger } from "@/lib/logger";
import { functionEndpoint } from "@/lib/functionEndpoint";
import type { User } from "firebase/auth";
import { describeReason, traceBoot } from "@/lib/bootTrace";
import {
  classifyCallableError,
  classifyHttpStatus,
  recordCallableLatency,
} from "@/lib/perfTelemetry";
import {
  AI_ANALYSIS_OFF_MESSAGE,
  AI_ANALYSIS_OFF_REASON,
} from "@/lib/aiConsent";
import { AI_LIMIT_REASON } from "@/lib/dailyAiLimits";
import { nextScanQuotaReset } from "@/lib/scanQuotaDay";
import { formatTimeOfDay } from "@/utils/formatters";

const FUNCTION_URL = functionEndpoint("analyzeFood");
const TEXT_FUNCTION_URL = functionEndpoint("analyzeFoodText");

/* A stalled request (accepted, response never arrives) is different from
   offline: nothing rejects until the TCP stack gives up, which can be
   minutes of dead laser. The cap turns that into an honest, actionable
   failure while staying far above a slow-but-working Gemini round-trip
   (typically 5-15s). */
const ANALYZE_TIMEOUT_MS = 45_000;

/**
 * A request as the step list sees it (bootTrace.ts), under `label`: the
 * signed request, the server's answer with its status, and a failure with
 * the error's own name and words, each with the time since `started`. The
 * first TestFlight scan failed with only "Couldn't reach the server",
 * which is what the person reads for any TypeError; here a token that
 * never comes and a server that never answers read apart.
 */
async function tracedPost(
  label: string,
  endpoint: "analyzeFood" | "analyzeFoodText",
  user: User,
  url: string,
  body: unknown,
  signal: AbortSignal,
  started: number
): Promise<Response> {
  const since = () => `${Date.now() - started} ms`;
  const perfStart =
    typeof performance !== "undefined" ? performance.now() : started;
  try {
    const token = await user.getIdToken();
    traceBoot(`${label}: signed the request in ${since()}`);
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
      signal,
    });
    traceBoot(`${label}: server answered ${response.status} in ${since()}`);
    recordCallableLatency({
      endpoint,
      callMs:
        (typeof performance !== "undefined" ? performance.now() : Date.now()) -
        perfStart,
      ok: response.ok,
      status: classifyHttpStatus(response.status),
    });
    return response;
  } catch (err) {
    traceBoot(`${label}: failed after ${since()} (${describeReason(err)})`);
    recordCallableLatency({
      endpoint,
      callMs:
        (typeof performance !== "undefined" ? performance.now() : Date.now()) -
        perfStart,
      ok: false,
      status: classifyCallableError(err),
    });
    throw err;
  }
}

/**
 * The AI model's own status under a failed answer, as the step list sees
 * it. The server sends it as `modelStatus` (aiScanQuota.failedScanResponse)
 * when the model refused, so "server answered 500" says who refused: the
 * first TestFlight scans failed with a 404 from the model, which read only
 * as a 500 here.
 */
function traceModelStatus(label: string, errorBody: unknown): void {
  const status =
    errorBody && typeof errorBody === "object"
      ? (errorBody as { modelStatus?: unknown }).modelStatus
      : undefined;
  if (typeof status === "number")
    traceBoot(`${label}: the AI model answered ${status}`);
}

/** The fields of a refused answer this hook reads. */
interface FoodErrorBody {
  message?: string;
  error?: string;
  reason?: string;
  limit?: number;
}

/* Map the HTTP status returned by the analyzeFood callable into copy
   the user can act on. The server message is preferred when present
   (e.g. rate-limit and quota failures carry the useful text); otherwise
   we fall back to status-based phrasing so the failure beat never shows
   "[object Object]" or a raw "Analysis failed". These strings surface
   VERBATIM in the scan modal's failure beat via `errorMessage` — keep
   them user-facing. */
function friendlyFoodAnalysisError(
  status: number,
  body: FoodErrorBody | null
): string {
  /* The account has turned AI analysis off (functions/lib/aiConsent.js
     refuses it by this reason). The client asks before it sends, so this
     is the server's backstop: the answer was changed on another device,
     or the profile here is out of date. Say how to turn it back on. */
  if (body?.reason === AI_ANALYSIS_OFF_REASON) return AI_ANALYSIS_OFF_MESSAGE;
  /* The day's reads are used: say how many there were and when they come
     back. The server counts by the UTC day and does not know the phone's
     zone, so the time is added here. */
  if (body?.reason === AI_LIMIT_REASON) {
    const reads = body.limit ? `${body.limit} AI reads` : "AI reads";
    return `You’ve used today’s ${reads}. They come back at ${formatTimeOfDay(nextScanQuotaReset())}.`;
  }
  const serverMessage = body?.message || body?.error;
  if (serverMessage) return serverMessage;
  if (status === 401 || status === 403) return "Sign in again to log food.";
  if (status === 429)
    return "Too many photos analysed. Wait a moment and try again.";
  if (status >= 500)
    return "Food analysis is temporarily unavailable. Try again.";
  return "Couldn’t analyse this photo. Try again.";
}

export interface FoodItem {
  name: string;
  portionSize: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FoodAnalysis {
  foodName: string;
  items: FoodItem[];
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  confidence: string;
}

/** What one analyzeFood round-trip resolves to. `errorMessage` is the
 *  user-facing reason when `data` is null — the scan failure beat shows
 *  it verbatim, so a rate-limited user reads "wait a moment" instead of
 *  a generic connection line telling them to retry a closed window. */
export interface FoodAnalysisOutcome {
  data: FoodAnalysis | null;
  errorMessage: string | null;
  /** The day's AI reads are used, so another try cannot work until they
   *  come back: the scanner offers typing first, and a typed meal read on
   *  the phone says why. */
  limitReached?: boolean;
}

/** A refused request, carrying whether the day's reads were the reason. */
class FoodAnalysisRefused extends Error {
  readonly limitReached: boolean;
  constructor(status: number, body: FoodErrorBody | null) {
    super(friendlyFoodAnalysisError(status, body));
    this.limitReached = body?.reason === AI_LIMIT_REASON;
  }
}

export function useFoodAnalysis() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FoodAnalysis | null>(null);
  /** Bumped by `reset`, so a second read outlived by its result is dropped. */
  const session = useRef(0);

  /**
   * `detail` is a few words typed on the photo's result, sent with the
   * same photo (functions/lib/foodPhotoDetail.js). `keepResult` leaves the
   * result on screen and the hook's result and error alone while the photo
   * is read again: a second read is a refinement, not a fresh scan, so the
   * sheet showing the first answer does not close under the person. The
   * caller is `refine`, which puts a better answer on screen.
   */
  const analyzeFood = async (
    imageBase64: string,
    options: { detail?: string | null; keepResult?: boolean } = {}
  ): Promise<FoodAnalysisOutcome> => {
    const { detail = null, keepResult = false } = options;
    setLoading(true);
    if (!keepResult) {
      setError(null);
      setResult(null);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);
    const started = Date.now();
    traceBoot(
      `Scan: sending a ${Math.round((imageBase64.length * 3) / 4 / 1024)} KB photo`
    );

    try {
      const user = auth.currentUser;
      if (!user) throw new Error("Not logged in");

      const response = await tracedPost(
        "Scan",
        "analyzeFood",
        user,
        FUNCTION_URL,
        detail ? { imageBase64, detail } : { imageBase64 },
        controller.signal,
        started
      );

      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        traceModelStatus("Scan", errorBody);
        throw new FoodAnalysisRefused(response.status, errorBody);
      }

      const data = await response.json();
      /* Boundary assertion (the d.data() rule, applied to our own API):
         the server forwards Gemini's JSON with no shape validation, so a
         200 body is NOT proof of the contract. A missing/non-array
         `items` used to ship straight into React state and crash the
         Food page inside a render memo (`filterIdentifiableAiItems` on
         undefined). Malformed now reads as an ordinary failure. */
      if (
        !data ||
        typeof data !== "object" ||
        !Array.isArray((data as FoodAnalysis).items)
      ) {
        logger.error("[analyzeFood] malformed 200 body", data);
        throw new Error("The scan came back garbled. Try again.");
      }

      if (!keepResult) setResult(data);
      return { data, errorMessage: null };
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === "AbortError"
          ? "This is taking too long. Check your signal and try again."
          : err instanceof TypeError
            ? "Couldn’t reach the server. Check your connection and try again."
            : err instanceof Error
              ? err.message
              : "Couldn’t analyse this photo. Try again.";
      if (!keepResult) setError(message);
      return {
        data: null,
        errorMessage: message,
        ...(err instanceof FoodAnalysisRefused && err.limitReached
          ? { limitReached: true }
          : {}),
      };
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  };

  /* No message for a failure: the composer reads the meal on the phone and
     logs it. The one thing it says is that the day's reads are used, since
     every typed meal until they come back is read that way. */
  const analyzeFoodText = async (
    text: string
  ): Promise<Pick<FoodAnalysisOutcome, "data" | "limitReached">> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);
    const started = Date.now();
    traceBoot("Typed meal: sending");
    try {
      const user = auth.currentUser;
      if (!user) return { data: null };

      const response = await tracedPost(
        "Typed meal",
        "analyzeFoodText",
        user,
        TEXT_FUNCTION_URL,
        { text },
        controller.signal,
        started
      );

      if (!response.ok) {
        /* A refusal because AI analysis is off is the person's own
           setting doing its job, and one because the day's reads are used
           is the limit doing its: each is noted, not reported. */
        const errorBody = await response.json().catch(() => null);
        traceModelStatus("Typed meal", errorBody);
        if (errorBody?.reason === AI_ANALYSIS_OFF_REASON) {
          logger.warn("[analyzeFoodText] AI analysis is off for this account");
        } else if (errorBody?.reason === AI_LIMIT_REASON) {
          logger.warn("[analyzeFoodText] the day's AI reads are used");
          return { data: null, limitReached: true };
        } else {
          logger.error("[analyzeFoodText] HTTP error", response.status);
        }
        return { data: null };
      }
      return { data: await response.json() };
    } catch (e) {
      logger.error("[analyzeFoodText] failed", e);
      return { data: null };
    } finally {
      clearTimeout(timeout);
    }
  };

  const reset = () => {
    session.current += 1;
    setResult(null);
    setError(null);
  };

  /**
   * A second read of the same photo with a detail (Mob2, call 3). The
   * first answer stays on screen while it runs. An answer that names a
   * food replaces it (`adopted`); anything else leaves it, and the caller
   * says so. A reset while it runs (the result closed or retaken) drops
   * the answer, so a late one cannot reopen a closed result.
   */
  const refine = async (
    imageBase64: string,
    detail: string
  ): Promise<FoodAnalysisOutcome & { adopted: boolean }> => {
    const started = session.current;
    const outcome = await analyzeFood(imageBase64, {
      detail,
      keepResult: true,
    });
    const adopted =
      started === session.current &&
      !!outcome.data &&
      filterIdentifiableAiItems(outcome.data.items ?? []).length > 0;
    if (adopted && outcome.data) {
      setError(null);
      setResult(outcome.data);
    }
    return { ...outcome, adopted };
  };

  return {
    analyzeFood,
    analyzeFoodText,
    loading,
    error,
    result,
    reset,
    refine,
  };
}
