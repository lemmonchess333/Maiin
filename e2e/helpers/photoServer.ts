/**
 * What `uploadPhoto` and `readActivityMedia` reach outside Firestore, for a
 * spec that answers them by their real handlers (`realCallables.ts`): the
 * rig has no Storage emulator, and a photo check is a paid request to Cloud
 * Vision. The bucket is the functions suite's, in this process's memory, and
 * every photo passes the check unless `verdict` says otherwise.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

interface StoredPhoto {
  bytes: Buffer;
  /** The file's own metadata: a download token, if it was given one. */
  custom?: Record<string, string>;
}

export interface PhotoServer {
  files: Map<string, StoredPhoto>;
  /** SafeSearch's answer for the next photos. */
  verdict: string;
  /** Puts the real Storage and Vision back. */
  restore: () => void;
}

export function servePhotosInMemory(): PhotoServer {
  const admin = require("../../functions/lib/adminSdk.js");
  const photoScreen = require("../../functions/lib/photoScreen.js");
  const {
    memoryBucket,
  } = require("../../functions/__tests__/helpers/memoryBucket.cjs");
  const bucket = memoryBucket("adaptive-fitness-af8bb.firebasestorage.app");
  const realSafeSearch = photoScreen.safeSearch;
  const server: PhotoServer = {
    files: bucket.files,
    verdict: "VERY_UNLIKELY",
    restore: () => {
      delete admin.storage;
      delete admin.credential;
      photoScreen.safeSearch = realSafeSearch;
    },
  };
  Object.defineProperty(admin, "storage", {
    configurable: true,
    value: () => ({ bucket: () => bucket }),
  });
  Object.defineProperty(admin, "credential", {
    configurable: true,
    value: {
      applicationDefault: () => ({
        getAccessToken: async () => ({ access_token: "none" }),
      }),
    },
  });
  photoScreen.safeSearch = async () => ({ adult: server.verdict });
  return server;
}
