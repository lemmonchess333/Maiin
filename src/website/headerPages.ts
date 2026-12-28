import type { SiteSection } from "@/website/sitePages";

/** The pages the header names, in the order a visitor meets them. */
export const HEADER_PAGES = [
  { to: "/lifting", label: "Lifting", section: "lifting" },
  { to: "/running", label: "Running", section: "running" },
  { to: "/food", label: "Food", section: "food" },
  { to: "/social", label: "Social", section: "social" },
  { to: "/race-plans", label: "Race plans", section: "racePlans" },
  { to: "/pro", label: "Pro", section: "pro" },
] as const satisfies readonly {
  to: string;
  label: string;
  section: SiteSection;
}[];
