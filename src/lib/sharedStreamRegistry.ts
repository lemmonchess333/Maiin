/**
 * Registry of module-level shared Firestore stream pools so test teardown
 * (`resetFirestore`) can cleanly detach and clear cached streams between
 * runs even if an earlier hook mount wasn't unmounted first.
 */
const resetters = new Set<() => void>();

export function registerSharedStreamReset(reset: () => void): void {
  resetters.add(reset);
}

export function resetSharedStreams(): void {
  for (const reset of resetters) reset();
}
