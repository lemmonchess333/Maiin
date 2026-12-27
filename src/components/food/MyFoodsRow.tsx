import { BookOpen, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/Card";

/**
 * The way to the foods and recipes a person keeps: a row like Water's
 * above it. It was a grey button across the page, which among white cards
 * read as switched off.
 */
export default function MyFoodsRow({
  count,
  onOpen,
}: {
  count: number;
  onOpen: () => void;
}) {
  return (
    <Card size="compact" tone="flat">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg text-left transition-opacity active:opacity-80"
      >
        <BookOpen
          className="size-[20px] shrink-0 text-nutrition-strong"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 text-base font-semibold text-foreground">
          My foods and recipes
        </span>
        {count > 0 && (
          <span className="shrink-0 text-sm text-muted-foreground">
            {count}
          </span>
        )}
        <ChevronRight
          className="size-[20px] shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </button>
    </Card>
  );
}
