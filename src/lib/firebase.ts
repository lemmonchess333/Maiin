/**
 * The data-service handles: Firestore, Storage, Functions.
 *
 * `app`, `auth` and `firebaseConfig` now live in `firebaseApp.ts` and are
 * re-exported here, so every existing `import { auth, db } from
 * "@/lib/firebase"` keeps working. The split exists so that importing
 * AUTH alone does not drag the Firestore SDK onto the critical path —
 * see the header of `firebaseApp.ts` for why, and `eagerGraph.test.ts`
 * for the guard.
 *
 * Importing anything from THIS module pulls Firestore. That is correct
 * for a signed-in surface and wrong for the login screen; if you only
 * need `auth`, import from `@/lib/firebaseApp`.
 */
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  memoryLocalCache,
  connectFirestoreEmulator,
  clearIndexedDbPersistence,
} from "firebase/firestore";
import { logger } from "@/lib/logger";
import { isNativePlatform } from "@/lib/platform";
import { takeFirestoreCacheClearMark } from "./firestoreCacheClear";
import { app } from "./firebaseApp";

// Re-exported so existing call sites are untouched by the split. App Check
// is installed by firebaseApp's module body, which runs before this one.
export { app, auth, firebaseConfig } from "./firebaseApp";

// Try persistent cache first; fall back to memory cache if IndexedDB is unavailable
// (e.g. Safari private browsing, restricted environments).
// Native Capacitor shells (iOS WKWebView) always run a single instance, so
// skip multi-tab BroadcastChannel/IndexedDB lease coordination there.
let db_: ReturnType<typeof initializeFirestore>;
let persistent = false;
try {
  db_ = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: isNativePlatform()
        ? persistentSingleTabManager({})
        : persistentMultipleTabManager(),
    }),
  });
  persistent = true;
} catch (e) {
  logger.warn("Persistent cache unavailable, falling back to memory cache:", e);
  db_ = initializeFirestore(app, {
    localCache: memoryLocalCache(),
  });
}
export const db = db_;

// Emulator wiring for Firestore. Auth connects in firebaseApp.ts; Storage and
// Functions connect lazily on first access in firebaseStorage.ts / firebaseFunctions.ts.
if (import.meta.env.VITE_USE_EMULATORS === "true") {
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

// The last sign-out asked for the device's copy to go
// (firestoreCacheClear.ts). Here, with the instance configured and before
// anything has used it, is the one moment Firestore allows that: the clear
// is queued ahead of every later operation. Another tab still holding the
// database terminates its own instance so the delete can finish.
if (persistent && takeFirestoreCacheClearMark()) {
  void clearIndexedDbPersistence(db).catch((err) =>
    logger.warn("[Firebase] could not clear the signed-out cache:", err)
  );
}
