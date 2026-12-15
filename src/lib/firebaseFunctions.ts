/**
 * Lazy Firebase Cloud Functions handle.
 *
 * Kept separate from `firebase.ts` so screens that only read Firestore (`db`)
 * never initialize the Cloud Functions SDK on cold start.
 */
import * as firebaseFunctions from "firebase/functions";
import type { Functions } from "firebase/functions";

let instance: Functions | null = null;

function readFn<K extends keyof typeof firebaseFunctions>(
  key: K
): (typeof firebaseFunctions)[K] | null {
  try {
    const value = firebaseFunctions[key];
    return typeof value === "function" ? value : null;
  } catch {
    // Vitest's strict module mock Proxy throws on missing named exports when a
    // unit test partially mocks `firebase/functions` (e.g. only `httpsCallable`).
    return null;
  }
}

/**
 * Returns the default-app Functions handle, initializing it and wiring the
 * local emulator on first access when `VITE_USE_EMULATORS === "true"`.
 * Uses the default Firebase App initialized by `firebaseApp.ts` at boot
 * without forcing `firebaseApp.ts` to evaluate eagerly in isolated unit tests.
 */
export function getFirebaseFunctions(): Functions {
  if (!instance) {
    const getFunctions = readFn("getFunctions");
    if (!getFunctions) {
      return {} as Functions;
    }
    instance = getFunctions();
    if (import.meta.env.VITE_USE_EMULATORS === "true") {
      const connectFunctionsEmulator = readFn("connectFunctionsEmulator");
      if (connectFunctionsEmulator) {
        connectFunctionsEmulator(instance, "127.0.0.1", 5001);
      }
    }
  }
  return instance;
}
