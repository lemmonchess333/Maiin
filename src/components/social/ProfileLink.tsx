import type { ReactNode } from "react";
import { Link, useInRouterContext } from "react-router-dom";

/**
 * Links an avatar/name surface to `/user/:uid`. Falls back cleanly to a plain
 * wrapper when rendered outside a Router (e.g. isolated component tests) or
 * when `uid` is absent (deleted comments, official Tropos Team notes).
 */
export default function ProfileLink({
  uid,
  to,
  className,
  ariaLabel,
  onClick,
  children,
}: {
  uid?: string | null;
  /** Optional override path (defaults to `/user/${uid}`). */
  to?: string;
  className?: string;
  /** Accessible name when children contain no visible text (e.g. avatar-only links). */
  ariaLabel?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const inRouter = useInRouterContext();
  const target = to ?? (uid ? `/user/${uid}` : null);
  if (!inRouter || !target) {
    return <span className={className}>{children}</span>;
  }
  return (
    <Link
      to={target}
      onClick={onClick}
      className={className}
      aria-label={ariaLabel}
    >
      {children}
    </Link>
  );
}
