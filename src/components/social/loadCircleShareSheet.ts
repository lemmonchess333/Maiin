/** The "Share to a circle" sheet's code, for `CircleShareSheetLazy` and for
 *  `useLoadAhead` on a screen that offers it. Loading it reads nothing from
 *  the circles: the sheet does that once it is open. */
export const loadCircleShareSheet = () => import("./CircleShareSheet");
