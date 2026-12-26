import type { ReactNode } from "react";
import { List } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";

/**
 * The hero's Start (`children`, the screen's one filled button) and, beside
 * it, the way to look the session over first. A tap on the photograph has
 * always opened the session in Train, and nothing on the screen said so.
 * The disc is a fixed 44 px, so its icon and the gap beside it are px too:
 * larger text is for Start's words.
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
    <div className="flex items-center gap-[10px]">
      {children}
      <IconButton
        variant="secondary"
        aria-label={openLabel}
        icon={<List className="size-[20px]" />}
        onClick={onOpen}
        className="hero-look pointer-events-auto rounded-full"
      />
    </div>
  );
}
