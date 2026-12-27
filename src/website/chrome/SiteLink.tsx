import type { AnchorHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { needsFullLoad } from "@/website/chrome/footPages";

/** A link to one of the site's pages: a move inside the site, or a full
 *  load for a page whose policy differs, and out of one. */
export default function SiteLink({
  to,
  fullLoad = false,
  children,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  to: string;
  /** The page this link is on signs a person in. */
  fullLoad?: boolean;
}) {
  return fullLoad || needsFullLoad(to) ? (
    <a href={to} {...rest}>
      {children}
    </a>
  ) : (
    <Link to={to} {...rest}>
      {children}
    </Link>
  );
}
