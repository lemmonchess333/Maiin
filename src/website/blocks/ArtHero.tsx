import type { ReactNode } from "react";
import AppStoreBadge from "@/website/AppStoreBadge";
import SiteHeadline from "@/website/blocks/SiteHeadline";

/** Product pages pair the App Store badge and a short introduction
 * with a training photograph or an app screen. */
export default function ArtHero({
  kicker,
  kickerClass,
  title,
  lede,
  picture,
}: {
  kicker: string;
  kickerClass: string;
  title: string;
  lede: string;
  picture: ReactNode;
}) {
  return (
    <section className="site-container grid items-center gap-6 pt-2 pb-8 md:grid-cols-2 md:gap-12 md:py-12">
      <div className="art-hero-frame md:order-2">{picture}</div>
      <div className="md:order-1">
        <p className={`site-kicker ${kickerClass}`}>{kicker}</p>
        <SiteHeadline className="mt-2">{title}</SiteHeadline>
        <p className="site-lede mt-4 text-muted-foreground max-w-[34rem]">
          {lede}
        </p>
        <div className="mt-5">
          <AppStoreBadge />
        </div>
      </div>
    </section>
  );
}
