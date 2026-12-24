import { cn } from "@/lib/utils";
import { MACRO_ICON, type MacroIconKey } from "@/components/icons/macroIcons";

/**
 * A macro's own mark beside its name, where a macro is named without a bar.
 * It was a dot of the macro's colour, and protein, carbs and fat share one
 * food orange, so three identical dots told nothing apart. The marks do, in
 * the grey of the words beside them, as Home and Food draw them.
 */
export default function MacroSwatch({
  macro,
  className,
}: {
  macro: MacroIconKey;
  className?: string;
}) {
  const Icon = MACRO_ICON[macro];
  return (
    <Icon
      filled
      className={cn("size-3.5 shrink-0 text-muted-foreground", className)}
    />
  );
}
