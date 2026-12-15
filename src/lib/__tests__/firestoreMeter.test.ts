import { describe, it, expect, vi, beforeEach } from "vitest";
import { getPerfSnapshot } from "../perfReport";
import { resetPerfTelemetryForTests } from "../perfTelemetry";

const mockGetDoc = vi.fn();
const mockGetDocFromCache = vi.fn();
const mockGetDocFromServer = vi.fn();
const mockGetDocs = vi.fn();
const mockGetDocsFromServer = vi.fn();
const mockGetCountFromServer = vi.fn();
const mockOnSnapshot = vi.fn();

vi.mock("firebase/firestore", () => ({
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  getDocFromCache: (...args: unknown[]) => mockGetDocFromCache(...args),
  getDocFromServer: (...args: unknown[]) => mockGetDocFromServer(...args),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  getDocsFromServer: (...args: unknown[]) => mockGetDocsFromServer(...args),
  getCountFromServer: (...args: unknown[]) => mockGetCountFromServer(...args),
  onSnapshot: (...args: unknown[]) => mockOnSnapshot(...args),
}));

import {
  getCountFromServer,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
} from "../firestoreMeter";

describe("firestoreMeter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPerfTelemetryForTests();
  });

  it("counts getDoc, getDocFromCache, and getDocFromServer reads by source", async () => {
    mockGetDoc
      .mockResolvedValueOnce({
        metadata: { fromCache: false },
        exists: () => true,
      })
      .mockResolvedValueOnce({
        metadata: { fromCache: true },
        exists: () => true,
      });
    mockGetDocFromCache.mockResolvedValueOnce({
      metadata: { fromCache: true },
    });
    mockGetDocFromServer.mockResolvedValueOnce({
      metadata: { fromCache: false },
    });

    await getDoc({} as never);
    await getDoc({} as never);
    await getDocFromCache({} as never);
    await getDocFromServer({} as never);

    expect(getPerfSnapshot().firestore).toEqual({
      serverDocs: 2,
      cacheDocs: 2,
      readOps: 4,
      activeListeners: 0,
      listenerPeak: 0,
      listenerMounts: 0,
    });
  });

  it("counts getDocs, empty server queries (min 1 billed read), and getCountFromServer", async () => {
    mockGetDocs
      .mockResolvedValueOnce({ metadata: { fromCache: false }, size: 0 })
      .mockResolvedValueOnce({ metadata: { fromCache: true }, size: 7 });
    mockGetDocsFromServer.mockResolvedValueOnce({
      metadata: { fromCache: false },
      size: 4,
    });
    mockGetCountFromServer.mockResolvedValueOnce({
      data: () => ({ count: 42 }),
    });

    await getDocs({} as never);
    await getDocs({} as never);
    await getDocsFromServer({} as never);
    await getCountFromServer({} as never);

    expect(getPerfSnapshot().firestore).toEqual({
      serverDocs: 6, // 1 (empty server) + 4 (server query) + 1 (count)
      cacheDocs: 7,
      readOps: 4,
      activeListeners: 0,
      listenerPeak: 0,
      listenerMounts: 0,
    });
  });

  it("instruments onSnapshot across callback, options+callback, and observer overloads", () => {
    const delivered: unknown[] = [];
    const rawUnsub = vi.fn();

    mockOnSnapshot.mockImplementationOnce((_ref, cb: (s: unknown) => void) => {
      // Cache initial snapshot (3 docs), then server initial (3 docs), then 1 live delta doc.
      cb({
        metadata: { fromCache: true },
        size: 3,
        docChanges: () => [{}, {}, {}],
      });
      cb({ metadata: { fromCache: false }, size: 3, docChanges: () => [] });
      cb({ metadata: { fromCache: false }, size: 4, docChanges: () => [{}] });
      return rawUnsub;
    });

    const unsub1 = onSnapshot({} as never, (snap: unknown) => {
      delivered.push(snap);
    });
    expect(delivered).toHaveLength(3);
    expect(getPerfSnapshot().firestore).toMatchObject({
      serverDocs: 4, // 3 initial server + 1 delta
      cacheDocs: 3,
      activeListeners: 1,
      listenerPeak: 1,
      listenerMounts: 1,
    });

    // Options + observer overload on a document snapshot.
    mockOnSnapshot.mockImplementationOnce(
      (_ref, _opts, observer: { next?: (s: unknown) => void }) => {
        observer.next?.({ metadata: { fromCache: false }, exists: () => true });
        return vi.fn();
      }
    );
    const unsub2 = onSnapshot(
      {} as never,
      { includeMetadataChanges: true },
      { next: () => {} }
    );
    expect(getPerfSnapshot().firestore).toMatchObject({
      serverDocs: 5,
      activeListeners: 2,
      listenerPeak: 2,
      listenerMounts: 2,
    });

    // Double unsubscribe only detaches once.
    unsub1();
    unsub1();
    expect(rawUnsub).toHaveBeenCalledTimes(2);
    expect(getPerfSnapshot().firestore.activeListeners).toBe(1);

    unsub2();
    expect(getPerfSnapshot().firestore.activeListeners).toBe(0);
  });

  it("detaches cleanly when raw onSnapshot throws synchronously", () => {
    mockOnSnapshot.mockImplementationOnce(() => {
      throw new Error("boom");
    });

    expect(() => onSnapshot({} as never, () => {})).toThrow("boom");
    expect(getPerfSnapshot().firestore.activeListeners).toBe(0);
  });
});
