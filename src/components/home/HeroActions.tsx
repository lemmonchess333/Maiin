import type { ReactNode } from "react";
import { List } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";

/**
 * The hero's Start (`children`, the screen's one filled button) and, beside
 * it, the way to look the session over first. A tap on the photograph has
 * always opened the session in Train, and nothing on the screen said so.
 */
export default function HeroActions({
  children,
  openLabel,
  onOpen,
}: {
  children: ReactNode;
  openLabel: string;
  onOpen: () => void;
}) {
  return (
    <div className="flex items-center gap-2.5">
      {children}
      <IconButton
        variant="secondary"
        aria-label={openLabel}
        icon={<List className="size-5" />}
        onClick={onOpen}
        className="pointer-events-auto rounded-full"
      />
    </div>
  );
}
