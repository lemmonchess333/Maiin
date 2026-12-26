/** Mockup only: our real share sheet, drawn on its own with a test run. */
import { useEffect } from "react";
import { MemoryRouter } from "react-router-dom";
import ShareComposerSheet from "@/components/social/ShareComposerSheet";
import { AuthProvider } from "@/lib/auth";
import { compose } from "@/lib/shareComposer";
import { runPostRoute } from "@/lib/runCompletion";
import pts from "./assets/points.json";
import { Finish } from "./q";

export const SnowShare = () => {
  useEffect(() => {
    const route = runPostRoute(pts as never, { withheld: false, showEnds: false });
    void compose("", { type: "run", title: "Long run", meta: ["13.50 km", "80:40", "1148 kcal"], routePreview: route.routePreview, routePrivacyNote: route.note });
  }, []);
  return (
    <MemoryRouter>
      <AuthProvider>
        <div className="relative h-[852px] w-full overflow-hidden bg-background text-foreground">
          <Finish />
        </div>
        <ShareComposerSheet />
      </AuthProvider>
    </MemoryRouter>
  );
};

/** The post's own map, made by the app's own code, once for each theme. */
export const SnowMap = () => {
  useEffect(() => {
    void (async () => {
      const route = runPostRoute(pts as never, { withheld: false, showEnds: false });
      const { renderRouteMapImages } = await import("@/lib/routeMapImage");
      const made = await renderRouteMapImages(route.mapLine);
      const url = (b: Blob) => new Promise<string>((r) => { const f = new FileReader(); f.onload = () => r(String(f.result)); f.readAsDataURL(b); });
      (window as unknown as { made: unknown }).made = made ? { dark: await url(made.dark), light: await url(made.light) } : "none";
    })();
  }, []);
  return <p>map</p>;
};
