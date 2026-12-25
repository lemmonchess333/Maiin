import { PageContentSkeleton } from "@/components/LoadingSkeleton";
import { useAuth } from "@/lib/auth";
import { noCountedSessionYet } from "@/lib/noCountedSession";

/**
 * The placeholder a route shows while its page's code is fetched, in the
 * shape that page will have for this account.
 *
 * `PageContentSkeleton` picks the shape from the address and knows
 * nothing of the account, so a light test or chunk that draws a skeleton
 * pulls in no auth. This reads the profile for it: Progress on an account
 * with no counted session waits in its first-week card's shape, so the
 * placeholder and the page that replaces it are the same height. It is
 * mounted only while a page is on its way, so reading the profile here
 * costs the layout no redraw when the profile changes.
 */
export default function RoutePlaceholder({ pathname }: { pathname: string }) {
  const { profile } = useAuth();
  return (
    <PageContentSkeleton
      pathname={pathname}
      progressDayOne={noCountedSessionYet(profile)}
    />
  );
}
