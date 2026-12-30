import { BEFORE_RELEASE } from "@/website/switches";

/** What stands beside the badge. */
export const DOWNLOAD_LINE = BEFORE_RELEASE
  ? "It will be free to download."
  : "Free to download.";

/** The same as a sentence of its own. */
export const FREE_TO_DOWNLOAD = BEFORE_RELEASE
  ? "Tropos will be free to download on iPhone."
  : "Tropos is free to download on iPhone.";
