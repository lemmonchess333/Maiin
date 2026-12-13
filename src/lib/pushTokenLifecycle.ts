/**
 * In-memory push token lifecycle fencing (packets 17 + 19).
 *
 * Kept separate from `pushNotifications.ts` so `AuthProvider` and
 * `usePushTokenRefresh` coordinate credential transitions without statically
 * importing `firebase/functions`, `nativePush`, or service-worker registration
 * on every cold start.
 */
import { auth } from "@/lib/firebaseApp";
import { logger } from "@/lib/logger";

let tokenLifecycleGeneration = 0;
let activeCredentialTransitions = 0;
const lifecycleReadyListeners = new Set<() => void>();
const pendingRegistrations = new Map<string, Promise<unknown>>();

export function isPushUserCurrent(uid: string, generation?: number): boolean {
  return (
    auth.currentUser?.uid === uid &&
    (generation === undefined || generation === tokenLifecycleGeneration)
  );
}

export function isPushRegistrationCurrent(
  uid: string,
  generation?: number
): boolean {
  return (
    activeCredentialTransitions === 0 && isPushUserCurrent(uid, generation)
  );
}

export function invalidatePushTokenLifecycle(): void {
  tokenLifecycleGeneration += 1;
}

export function getPushTokenLifecycleGeneration(): number {
  return tokenLifecycleGeneration;
}

export function onPushTokenLifecycleReady(listener: () => void): () => void {
  lifecycleReadyListeners.add(listener);
  return () => {
    lifecycleReadyListeners.delete(listener);
  };
}

export function getPendingPushRegistration<T>(
  uid: string
): Promise<T> | undefined {
  return pendingRegistrations.get(uid) as Promise<T> | undefined;
}

export function setPendingPushRegistration(
  uid: string,
  operation: Promise<unknown>
): void {
  pendingRegistrations.set(uid, operation);
}

export function deletePendingPushRegistration(
  uid: string,
  operation: Promise<unknown>
): void {
  if (pendingRegistrations.get(uid) === operation) {
    pendingRegistrations.delete(uid);
  }
}

export async function waitForPendingPushRegistration(
  uid: string
): Promise<void> {
  const pending = pendingRegistrations.get(uid);
  if (pending) await pending;
}

/** Suspend new claims through revoke AND the credential replacement. A failed
 * release, cancelled sign-in or failed sign-out resumes the same account. */
export async function withPushTokenLifecycleTransition<T>(
  operation: () => Promise<T>
): Promise<T> {
  const outgoingUid = auth.currentUser?.uid;
  activeCredentialTransitions += 1;
  invalidatePushTokenLifecycle();
  try {
    return await operation();
  } finally {
    activeCredentialTransitions -= 1;
    invalidatePushTokenLifecycle();
    const notify = () => {
      if (activeCredentialTransitions !== 0) return;
      for (const listener of lifecycleReadyListeners) {
        try {
          listener();
        } catch (error) {
          logger.warn("[push] lifecycle-ready callback failed", error);
        }
      }
    };
    const pending = outgoingUid
      ? pendingRegistrations.get(outgoingUid)
      : undefined;
    if (pending) void pending.then(notify, notify);
    else notify();
  }
}
