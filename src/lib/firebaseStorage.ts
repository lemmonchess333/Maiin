/**
 * Lazy Firebase Storage handle.
 *
 * Kept separate from `firebase.ts` so screens that only read Firestore (`db`)
 * never initialize — or even download — the Firebase Storage SDK on cold start.
 * Only photo/map upload flows load this module.
 */
import * as firebaseStorage from "firebase/storage";
import type { FirebaseStorage } from "firebase/storage";
import { logger } from "@/lib/logger";

let instance: FirebaseStorage | null = null;

function readFn<K extends keyof typeof firebaseStorage>(
  key: K
): (typeof firebaseStorage)[K] | null {
  try {
    const value = firebaseStorage[key];
    return typeof value === "function" ? value : null;
  } catch {
    // Vitest's strict module mock Proxy throws on missing named exports when a
    // unit test partially mocks `firebase/storage` (e.g. only `ref`/`uploadBytes`).
    return null;
  }
}

/**
 * Returns the default-app Storage handle, initializing it and wiring the
 * local emulator on first access. Uses the default Firebase App initialized
 * by `firebaseApp.ts` at boot without forcing `firebaseApp.ts` to evaluate
 * eagerly in isolated unit tests.
 */
export function getFirebaseStorage(): FirebaseStorage {
  if (!instance) {
    const getStorage = readFn("getStorage");
    if (!getStorage) {
      return {} as FirebaseStorage;
    }
    instance = getStorage();
    if (!import.meta.env.VITE_FIREBASE_STORAGE_BUCKET) {
      logger.warn(
        "[Firebase] VITE_FIREBASE_STORAGE_BUCKET is not set — file uploads will fail."
      );
    }
    if (import.meta.env.VITE_USE_EMULATORS === "true") {
      const connectStorageEmulator = readFn("connectStorageEmulator");
      if (connectStorageEmulator) {
        connectStorageEmulator(instance, "127.0.0.1", 9199);
      }
    }
  }
  return instance;
}
