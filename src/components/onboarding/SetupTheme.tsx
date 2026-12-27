import { Moon, Sun } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { applyTheme } from "@/lib/themePreference";
import "@/styles/archivo-cover.css";

/** A signed-out choice for this device. Signing in restores the account's theme. */
export default function SetupTheme({ photo = false }: { photo?: boolean }) {
  const dark = useIsDarkTheme();
  return (
    <IconButton
      aria-label={dark ? "Use light mode" : "Use dark mode"}
      icon={dark ? <Sun /> : <Moon />}
      className={
        photo ? "bg-stage/70 text-stage-foreground hover:bg-stage" : undefined
      }
      onClick={() => applyTheme(dark ? "light" : "dark")}
    />
  );
}
