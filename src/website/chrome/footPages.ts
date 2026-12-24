import { WEB_ACCOUNT } from "@/website/switches";

interface FootColumn {
  heading: string;
  links: readonly { to: string; label: string; account?: boolean }[];
}

const COLUMNS: readonly FootColumn[] = [
  {
    heading: "The app",
    links: [
      { to: "/lifting", label: "Lifting" },
      { to: "/running", label: "Running" },
      { to: "/food", label: "Food" },
      { to: "/social", label: "Social" },
      { to: "/pro", label: "Tropos Pro" },
    ],
  },
  {
    heading: "Plans and tools",
    links: [
      { to: "/race-plans", label: "Race plans" },
      { to: "/hybrid", label: "Lift and run" },
      { to: "/tools", label: "Calculators" },
      { to: "/bring-your-history", label: "Bring your history" },
    ],
  },
  {
    heading: "Help",
    links: [
      { to: "/help", label: "Help" },
      { to: "/account", label: "Your subscription", account: true },
      { to: "/about", label: "About" },
      { to: "/press", label: "Press kit" },
    ],
  },
  {
    heading: "Legal",
    links: [
      { to: "/privacy", label: "Privacy Policy" },
      { to: "/terms", label: "Terms of Service" },
      { to: "/pro/information", label: "Buying Pro here", account: true },
    ],
  },
];

/** The foot's columns, with the owner's switch off or on. */
export function footColumns(webAccount: boolean): readonly FootColumn[] {
  return COLUMNS.map((column) => ({
    ...column,
    links: column.links.filter((link) => webAccount || !link.account),
  }));
}

export const FOOT_COLUMNS = footColumns(WEB_ACCOUNT);

/** The checkout's foot: help, the terms, and nothing that sells. */
export const BUYING_LINKS = [
  { to: "/help", label: "Help" },
  { to: "/privacy", label: "Privacy Policy" },
  { to: "/terms", label: "Terms of Service" },
  { to: "/pro/information", label: "Buying Pro here" },
] as const;

/** Pages that carry the sign-in's wider policy are opened by a full load:
 *  a policy belongs to a document (`pageHtml.ts`). */
export function needsFullLoad(to: string): boolean {
  return to === "/account" || to === "/pro/buy";
}
