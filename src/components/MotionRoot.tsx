import { createContext, use, type ReactNode } from "react";
import { domAnimation, LazyMotion, MotionConfig } from "framer-motion";

const Content = createContext<ReactNode>(null);

/** What MotionRoot was given, drawn under the two providers. */
function ContentSlot() {
  return use(Content);
}

/* One element for the life of the app, so React has nothing to draw again
   in it when App.tsx draws. LazyMotion makes a new context value every time
   it renders and it sits above the router's pages, so each tab change drew
   every `m.*` on every kept tab again, the four off screen included. The
   pages reach the slot by context instead, and only the slot is drawn. */
const providers = (
  <LazyMotion features={domAnimation} strict>
    <MotionConfig reducedMotion="user">
      <ContentSlot />
    </MotionConfig>
  </LazyMotion>
);

/**
 * The motion settings for every signed-in surface: Reduce Motion is
 * honoured by each framer animation below this, and `LazyMotion` loads
 * only `domAnimation` synchronously so startup stays off `domMax`'s
 * drag/layout projection engine (surfaces that need drag/layout opt in
 * via `MotionMaxRoot`).
 *
 * App.tsx loads this lazily, around the signed-in branches only. framer
 * is about a fifth of a new visitor's bytes before the login form
 * paints, and nothing signed out animates with it: Login, the legal
 * pages and the root-level overlays draw without framer. A static import
 * anywhere on App.tsx's eager graph puts the whole library back ahead of
 * that paint, which `eagerGraph.test.ts` fails on.
 */
export default function MotionRoot({ children }: { children: ReactNode }) {
  return <Content value={children}>{providers}</Content>;
}
