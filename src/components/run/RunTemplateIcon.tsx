import { RunIcon } from "@/components/icons/TroposIcons";
import { RUN_TEMPLATE_ICONS } from "./runTemplateIcons";

/**
 * A run template's glyph, drawn: a plain run where the key is missing or
 * unknown.
 *
 * The lookup is a read of the table here, not a call to a helper: a
 * component that comes back from a call in render is one React's lint
 * cannot prove stable, so it fails the build
 * (react-hooks/static-components).
 */
export default function RunTemplateIcon({
  icon,
  className,
}: {
  icon?: string | null;
  className?: string;
}) {
  const Glyph = (icon && RUN_TEMPLATE_ICONS[icon]) || RunIcon;
  return <Glyph className={className} aria-hidden="true" />;
}
