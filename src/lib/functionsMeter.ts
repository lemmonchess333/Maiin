/**
 * Transparent Firebase Cloud Functions callable latency meter.
 *
 * Wired into browser/iOS builds by `telemetryMeterPlugin()` in `vite.config.ts`
 * (and bypassed in Vitest so existing `vi.mock("firebase/functions")` suites
 * keep working unchanged). Instruments every `httpsCallable()` round-trip
 * across the codebase from one place with zero per-file churn.
 */
import { httpsCallable as rawHttpsCallable } from "firebase/functions";
import { classifyCallableError, recordCallableLatency } from "./perfTelemetry";

export * from "firebase/functions";

function nowMs(): number {
  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  )
    return performance.now();
  return Date.now();
}

export const httpsCallable: typeof rawHttpsCallable = ((
  functionsInstance: Parameters<typeof rawHttpsCallable>[0],
  name: Parameters<typeof rawHttpsCallable>[1],
  options?: Parameters<typeof rawHttpsCallable>[2]
) => {
  const inner = rawHttpsCallable(functionsInstance, name, options);
  return async (data?: unknown) => {
    const startedAt = nowMs();
    try {
      const result = await inner(data);
      try {
        recordCallableLatency({
          endpoint: name,
          callMs: nowMs() - startedAt,
          ok: true,
          status: "ok",
        });
      } catch {
        // Telemetry must never break callable delivery.
      }
      return result;
    } catch (err) {
      try {
        recordCallableLatency({
          endpoint: name,
          callMs: nowMs() - startedAt,
          ok: false,
          status: classifyCallableError(err),
        });
      } catch {
        // Telemetry must never hide callable errors.
      }
      throw err;
    }
  };
}) as typeof rawHttpsCallable;
