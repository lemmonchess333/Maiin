/** The share sheet's code. `ShareCardSheetLazy` draws from it, and a screen
 *  with a Share button passes it to `useLoadAhead`, so the first tap opens
 *  the sheet instead of waiting on the download. */
export const loadShareCardSheet = () => import("./ShareCardSheet");
