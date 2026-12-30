/**
 * Whether an account is the owner's, on the client. Mirrors `isAdminUid` in
 * `functions/adminAuth.js`: the server is the trust boundary, and this only
 * decides what is shown. A moderator the owner added is not in it
 * (src/hooks/useModeratorAccess.ts reads that).
 *
 * The list comes from `VITE_ADMIN_UIDS` at build time. Empty, and nobody is
 * the owner here. Operator sets the env via a `.env.production` entry or the
 * deploy workflow's `env:` block.
 */

function getAdminAllowlist(): Set<string> {
  const raw = (import.meta.env.VITE_ADMIN_UIDS as string | undefined) || "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function isAdminUid(uid: string | null | undefined): boolean {
  if (typeof uid !== "string" || !uid) return false;
  return getAdminAllowlist().has(uid);
}
