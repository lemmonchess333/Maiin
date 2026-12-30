import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  normalizeCreateReportInput,
  resolveReportTarget,
  isReportTargetError,
  queueContentHide,
  queueOrder,
  HIDEABLE_TARGET_TYPES,
  TARGET_TYPES,
} = require("../lib/reportTargets");

/**
 * Fake Firestore. `docs` maps a path → data (or null for "missing").
 * `firestore.doc(path)` returns a ref carrying its path + a .get() (the
 * creation/queue read mode). A separate `reader` with .get(ref) models the
 * transaction read mode.
 */
function makeFs(docs) {
  const snap = (path) => ({
    exists: docs[path] !== undefined && docs[path] !== null,
    data: () => docs[path] || null,
  });
  const firestore = {
    doc: (path) => ({ _path: path, get: async () => snap(path) }),
  };
  const txReader = { get: async (ref) => snap(ref._path) };
  return { firestore, txReader };
}

async function expectFail(promise, code) {
  await expect(promise).rejects.toMatchObject({ code });
  await promise.catch((e) => expect(isReportTargetError(e)).toBe(true));
}

describe("normalizeCreateReportInput", () => {
  it("accepts a valid activity report and maps impersonation→other", () => {
    const out = normalizeCreateReportInput({
      targetType: "activity",
      targetId: "act1",
      category: "impersonation",
      freeformNote: "x".repeat(500),
    });
    expect(out.targetType).toBe("activity");
    expect(out.category).toBe("impersonation");
    expect(out.reason).toBe("other");
    expect(out.freeformNote).toHaveLength(500);
    expect(out.hideFromFeed).toBe(false);
  });

  it("rejects an unknown create key (forgeable field)", () => {
    expect(() =>
      normalizeCreateReportInput({
        targetType: "activity",
        targetId: "a",
        category: "spam",
        targetUid: "victim", // forbidden
      })
    ).toThrow();
  });

  it("rejects a 501-char note but accepts 500", () => {
    const base = { targetType: "user", targetId: "u", category: "spam" };
    expect(() =>
      normalizeCreateReportInput({ ...base, freeformNote: "x".repeat(501) })
    ).toThrow();
    expect(
      normalizeCreateReportInput({ ...base, freeformNote: "x".repeat(500) })
        .freeformNote
    ).toHaveLength(500);
  });

  it("rejects an unknown target type, category, and malformed compound id", () => {
    expect(() =>
      normalizeCreateReportInput({
        targetType: "ufo",
        targetId: "a",
        category: "spam",
      })
    ).toThrow();
    expect(() =>
      normalizeCreateReportInput({
        targetType: "activity",
        targetId: "a",
        category: "nope",
      })
    ).toThrow();
    expect(() =>
      normalizeCreateReportInput({
        targetType: "comment",
        targetId: "no-colon",
        category: "spam",
      })
    ).toThrow();
  });
});

describe("resolveReportTarget — target uid comes from the stored doc", () => {
  it("activity: derives targetUid from the current activity author (public)", async () => {
    const { firestore } = makeFs({
      "activities/a1": {
        authorId: "author-9",
        visibility: "public",
        authorName: "Bo",
      },
    });
    const r = await resolveReportTarget({
      firestore,
      reporterUid: "stranger",
      targetType: "activity",
      targetId: "a1",
    });
    expect(r.targetUid).toBe("author-9");
    expect(r.targetRef._path).toBe("activities/a1");
    expect(r.preview.authorName).toBe("Bo");
  });

  it("activity: the preview carries the post's own photos (Soc15 call 2), nothing else it names", async () => {
    const bucket =
      "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/";
    const own = (id) => ({
      id,
      url: `${bucket}post-photos%2Fauthor-9%2Fa1%2F${id}.jpg?alt=media&token=t`,
      w: 1600,
      h: 1200,
    });
    const { firestore } = makeFs({
      "activities/a1": {
        authorId: "author-9",
        visibility: "public",
        photos: [
          own("Aaaaaaaa1"),
          // Not this post's upload: never shown, whatever the post holds.
          { ...own("Bbbbbbbb2"), url: "https://evil.example/p.gif" },
          own("Cccccccc3"),
        ],
      },
      "activities/a2": { authorId: "author-9", visibility: "public" },
    });
    const withPhotos = await resolveReportTarget({
      firestore,
      reporterUid: "stranger",
      targetType: "activity",
      targetId: "a1",
    });
    expect(withPhotos.preview.photos).toEqual([
      own("Aaaaaaaa1").url,
      own("Cccccccc3").url,
    ]);
    const without = await resolveReportTarget({
      firestore,
      reporterUid: "stranger",
      targetType: "activity",
      targetId: "a2",
    });
    expect(without.preview.photos).toEqual([]);
  });

  it("comment: derives from the comment author + requires the parent readable", async () => {
    const { firestore, txReader } = makeFs({
      "comments/a1/items/c1": { authorId: "commenter", text: "hi" },
      "activities/a1": { authorId: "author-9", visibility: "public" },
    });
    const r = await resolveReportTarget({
      firestore,
      reader: txReader,
      targetType: "comment",
      targetId: "a1:c1",
    });
    expect(r.targetUid).toBe("commenter");
    expect(r.targetRef._path).toBe("comments/a1/items/c1");
  });

  it("user: derives targetUid from the reported uid", async () => {
    const { firestore } = makeFs({
      "users/u5/public/profile": { displayName: "Dana" },
    });
    const r = await resolveReportTarget({
      firestore,
      targetType: "user",
      targetId: "u5",
    });
    expect(r.targetUid).toBe("u5");
    expect(r.preview.displayName).toBe("Dana");
  });

  it("space_post: derives from the post author", async () => {
    const { firestore } = makeFs({
      "spaces/s1/posts/p1": { authorId: "poster", title: "T", body: "B" },
    });
    const r = await resolveReportTarget({
      firestore,
      targetType: "space_post",
      targetId: "s1:p1",
    });
    expect(r.targetUid).toBe("poster");
    expect(r.preview.spaceId).toBe("s1");
  });

  it("space_post: the preview carries the post's photo when it is the author's own Space upload, and no other", async () => {
    const own = (bucket, author = "poster") =>
      `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/space-photos%2F${author}%2F1764590000000.jpg?alt=media&token=t`;
    const { firestore } = makeFs({
      "spaces/s1/posts/p1": {
        authorId: "poster",
        title: "Saturday long run",
        body: "Who is in",
        photoUrl: own("adaptive-fitness-af8bb.firebasestorage.app"),
      },
      "spaces/s1/posts/p2": {
        authorId: "poster",
        photoUrl: own("adaptive-fitness-af8bb.appspot.com"),
      },
      // Not the author's own upload: never shown, whatever the post names.
      "spaces/s1/posts/p3": {
        authorId: "poster",
        photoUrl: own("adaptive-fitness-af8bb.firebasestorage.app", "other"),
      },
      "spaces/s1/posts/p4": {
        authorId: "poster",
        photoUrl: "https://evil.example/space-photos%2Fposter%2Fx.jpg",
      },
      "spaces/s1/posts/p5": {
        authorId: "poster",
        photoUrl: own("someone-elses-bucket.appspot.com"),
      },
      "spaces/s1/posts/p6": { authorId: "poster", title: "No photo" },
    });
    const photos = async (postId) =>
      (
        await resolveReportTarget({
          firestore,
          targetType: "space_post",
          targetId: "s1:" + postId,
        })
      ).preview.photos;
    const first = await resolveReportTarget({
      firestore,
      targetType: "space_post",
      targetId: "s1:p1",
    });
    expect(first.preview).toMatchObject({
      title: "Saturday long run",
      body: "Who is in",
      photos: [own("adaptive-fitness-af8bb.firebasestorage.app")],
    });
    expect(await photos("p2")).toEqual([
      own("adaptive-fitness-af8bb.appspot.com"),
    ]);
    for (const postId of ["p3", "p4", "p5", "p6"]) {
      expect(await photos(postId)).toEqual([]);
    }
  });

  it("a missing target and a missing authorId both surface as unavailable", async () => {
    const missing = makeFs({});
    await expectFail(
      resolveReportTarget({
        firestore: missing.firestore,
        targetType: "activity",
        targetId: "gone",
      }),
      "report-target-unavailable"
    );
    const noAuthor = makeFs({ "activities/a1": { visibility: "public" } });
    await expectFail(
      resolveReportTarget({
        firestore: noAuthor.firestore,
        targetType: "activity",
        targetId: "a1",
      }),
      "report-target-unavailable"
    );
  });
});

describe("resolveReportTarget — reporter visibility on private/followers", () => {
  const priv = () => ({
    authorId: "author-9",
    visibility: "private",
    authorName: "Bo",
  });
  const fol = () => ({ authorId: "author-9", visibility: "followers" });

  it("owner and public are always visible; a stranger on private is not", async () => {
    const owner = makeFs({ "activities/a1": priv() });
    await expect(
      resolveReportTarget({
        firestore: owner.firestore,
        reporterUid: "author-9",
        targetType: "activity",
        targetId: "a1",
      })
    ).resolves.toMatchObject({ targetUid: "author-9" });

    const stranger = makeFs({ "activities/a1": priv() });
    await expectFail(
      resolveReportTarget({
        firestore: stranger.firestore,
        reporterUid: "mallory",
        targetType: "activity",
        targetId: "a1",
      }),
      "report-target-unavailable"
    );
  });

  it("a follower can see a followers-only activity; a former follower cannot", async () => {
    const follower = makeFs({
      "activities/a1": fol(),
      "followers/author-9/users/carol": { since: 1 },
    });
    await expect(
      resolveReportTarget({
        firestore: follower.firestore,
        reader: follower.txReader,
        reporterUid: "carol",
        targetType: "activity",
        targetId: "a1",
      })
    ).resolves.toMatchObject({ targetUid: "author-9" });

    const former = makeFs({ "activities/a1": fol() }); // no follower doc
    await expectFail(
      resolveReportTarget({
        firestore: former.firestore,
        reader: former.txReader,
        reporterUid: "dave",
        targetType: "activity",
        targetId: "a1",
      }),
      "report-target-unavailable"
    );
  });

  it("the admin path (no reporterUid) skips the visibility gate", async () => {
    const { firestore } = makeFs({ "activities/a1": priv() });
    await expect(
      resolveReportTarget({ firestore, targetType: "activity", targetId: "a1" })
    ).resolves.toMatchObject({ targetUid: "author-9" });
  });
});

describe("space_post_comment — the Space comment target", () => {
  it("is a target type, and one Hide content can act on", () => {
    expect(TARGET_TYPES).toContain("space_post_comment");
    expect(HIDEABLE_TARGET_TYPES).toContain("space_post_comment");
    // A profile has no content of its own; its action is Restrict user.
    expect(HIDEABLE_TARGET_TYPES).not.toContain("user");
  });

  it("takes exactly three ids, space:post:comment", () => {
    const out = normalizeCreateReportInput({
      targetType: "space_post_comment",
      targetId: "runners:p1:c1",
      category: "harassment",
    });
    expect(out).toMatchObject({
      targetType: "space_post_comment",
      targetId: "runners:p1:c1",
    });
    for (const targetId of ["runners:p1", "runners:p1:c1:x", "runners::c1"]) {
      expect(() =>
        normalizeCreateReportInput({
          targetType: "space_post_comment",
          targetId,
          category: "spam",
        })
      ).toThrow();
    }
  });

  it("leaves the two-part ids of comment and space_post as they were", () => {
    expect(() =>
      normalizeCreateReportInput({
        targetType: "comment",
        targetId: "a1:c1:extra",
        category: "spam",
      })
    ).toThrow();
    expect(
      normalizeCreateReportInput({
        targetType: "space_post",
        targetId: "runners:p1",
        category: "spam",
      }).targetId
    ).toBe("runners:p1");
  });

  it("resolves the comment's author, its text, and the post holding its count", async () => {
    const { firestore, txReader } = makeFs({
      "spaces/runners/posts/p1": { authorId: "poster", body: "B" },
      "spaces/runners/posts/p1/comments/c1": {
        authorId: "commenter",
        authorName: "Sam",
        text: "rude words",
      },
    });
    const r = await resolveReportTarget({
      firestore,
      reader: txReader,
      reporterUid: "stranger",
      targetType: "space_post_comment",
      targetId: "runners:p1:c1",
    });
    expect(r.targetUid).toBe("commenter");
    expect(r.targetRef._path).toBe("spaces/runners/posts/p1/comments/c1");
    expect(r.parentRef._path).toBe("spaces/runners/posts/p1");
    expect(r.preview).toEqual({
      authorId: "commenter",
      authorName: "Sam",
      text: "rude words",
      spaceId: "runners",
      postId: "p1",
    });
  });

  it("is unavailable when the comment or its post is gone", async () => {
    const noComment = makeFs({ "spaces/runners/posts/p1": { authorId: "x" } });
    await expectFail(
      resolveReportTarget({
        firestore: noComment.firestore,
        targetType: "space_post_comment",
        targetId: "runners:p1:c1",
      }),
      "report-target-unavailable"
    );
    const noPost = makeFs({
      "spaces/runners/posts/p1/comments/c1": { authorId: "commenter" },
    });
    await expectFail(
      resolveReportTarget({
        firestore: noPost.firestore,
        targetType: "space_post_comment",
        targetId: "runners:p1:c1",
      }),
      "report-target-unavailable"
    );
  });

  it("an activity comment also resolves the activity holding its count", async () => {
    const { firestore } = makeFs({
      "comments/a1/items/c1": { authorId: "commenter", text: "hi" },
      "activities/a1": { authorId: "author-9", visibility: "public" },
    });
    const r = await resolveReportTarget({
      firestore,
      targetType: "comment",
      targetId: "a1:c1",
    });
    expect(r.parentRef._path).toBe("activities/a1");
  });
});

describe("queueContentHide — what Hide content writes", () => {
  function recorder() {
    const writes = [];
    return {
      writes,
      transaction: {
        update: (ref, data) => writes.push(["update", ref._path, data]),
        delete: (ref) => writes.push(["delete", ref._path]),
      },
    };
  }
  const ref = (path) => ({ _path: path });
  const deps = {
    adminUid: "admin-1",
    serverTimestamp: () => "SERVER_TS",
    increment: (n) => ({ increment: n }),
    deleteField: () => "DELETE",
  };
  const hideActivity = (stored) => {
    const { writes, transaction } = recorder();
    const outcome = queueContentHide({
      transaction,
      target: {
        targetType: "activity",
        targetRef: ref("activities/a1"),
        stored,
      },
      ...deps,
    });
    return { writes, outcome };
  };

  it("makes an activity private and flags it, keeping the document and who could see it", () => {
    const { writes, outcome } = hideActivity({ visibility: "followers" });
    expect(outcome).toBe("flagged-private");
    expect(writes).toEqual([
      [
        "update",
        "activities/a1",
        {
          hiddenFrom: "followers",
          autoFlagged: "DELETE",
          flagged: true,
          flaggedBy: "admin",
          flaggedByAdminUid: "admin-1",
          flaggedAt: "SERVER_TS",
          visibility: "private",
        },
      ],
    ]);
  });

  it("leaves the audience recorded when it was hidden the first time", () => {
    const { writes } = hideActivity({
      visibility: "private",
      flagged: true,
      hiddenFrom: "public",
    });
    expect(writes[0][2]).not.toHaveProperty("hiddenFrom");
  });

  it.each([
    ["comment", "comments/a1/items/c1", "activities/a1"],
    [
      "space_post_comment",
      "spaces/runners/posts/p1/comments/c1",
      "spaces/runners/posts/p1",
    ],
  ])(
    "deletes a %s and takes one off its parent's commentCount",
    (targetType, path, parentPath) => {
      const { writes, transaction } = recorder();
      const outcome = queueContentHide({
        transaction,
        target: {
          targetType,
          targetRef: ref(path),
          parentRef: ref(parentPath),
        },
        ...deps,
      });
      expect(outcome).toBe("deleted");
      expect(writes).toEqual([
        ["delete", path],
        ["update", parentPath, { commentCount: { increment: -1 } }],
      ]);
    }
  );

  it("deletes a space post (it has no visibility to turn off)", () => {
    const { writes, transaction } = recorder();
    expect(
      queueContentHide({
        transaction,
        target: {
          targetType: "space_post",
          targetRef: ref("spaces/runners/posts/p1"),
        },
        ...deps,
      })
    ).toBe("deleted");
    expect(writes).toEqual([["delete", "spaces/runners/posts/p1"]]);
  });

  it("refuses a profile, which has no content to hide", () => {
    const { writes, transaction } = recorder();
    expect(() =>
      queueContentHide({
        transaction,
        target: {
          targetType: "user",
          targetRef: ref("users/u1/public/profile"),
        },
        ...deps,
      })
    ).toThrow(TypeError);
    expect(writes).toEqual([]);
  });
});

describe("segment — a segment someone else made", () => {
  const seed = () => ({
    "segments/hill": { name: "Common hill", lengthMeters: 800 },
    "segmentOwners/hill": { uid: "maker", sourceRunId: "r1" },
    "users/maker/public/profile": { displayName: "Mo" },
  });

  it("is a target type, and one the moderator can remove", () => {
    expect(TARGET_TYPES).toContain("segment");
    expect(HIDEABLE_TARGET_TYPES).toContain("segment");
  });

  it("takes the segment's plain id, as an activity's is", () => {
    expect(
      normalizeCreateReportInput({
        targetType: "segment",
        targetId: "hill",
        category: "inappropriate",
        subReason: "Illegal content",
      })
    ).toMatchObject({
      targetType: "segment",
      targetId: "hill",
      subReason: "Illegal content",
    });
    for (const targetId of ["", " hill", "a/b", "..", 7]) {
      expect(() =>
        normalizeCreateReportInput({
          targetType: "segment",
          targetId,
          category: "spam",
        })
      ).toThrow();
    }
  });

  it("resolves its maker from the owner record, with the name the moderator reads", async () => {
    const { firestore, txReader } = makeFs(seed());
    for (const reader of [undefined, txReader]) {
      const r = await resolveReportTarget({
        firestore,
        reader,
        reporterUid: "stranger",
        targetType: "segment",
        targetId: "hill",
      });
      expect(r.targetUid).toBe("maker");
      expect(r.targetRef._path).toBe("segments/hill");
      expect(r.preview).toEqual({
        authorId: "maker",
        authorName: "Mo",
        name: "Common hill",
        segmentId: "hill",
      });
    }
  });

  it("still resolves a maker with no public profile, unnamed", async () => {
    const docs = seed();
    delete docs["users/maker/public/profile"];
    const { firestore } = makeFs(docs);
    const r = await resolveReportTarget({
      firestore,
      targetType: "segment",
      targetId: "hill",
    });
    expect(r.targetUid).toBe("maker");
    expect(r.preview.authorName).toBeNull();
  });

  it("is unavailable when the segment or its maker is gone", async () => {
    const noSegment = seed();
    delete noSegment["segments/hill"];
    await expectFail(
      resolveReportTarget({
        firestore: makeFs(noSegment).firestore,
        reporterUid: "stranger",
        targetType: "segment",
        targetId: "hill",
      }),
      "report-target-unavailable"
    );
    const noOwner = seed();
    delete noOwner["segmentOwners/hill"];
    await expectFail(
      resolveReportTarget({
        firestore: makeFs(noOwner).firestore,
        targetType: "segment",
        targetId: "hill",
      }),
      "report-target-unavailable"
    );
  });

  it("is removed by deleting the segment, in the transaction", () => {
    const writes = [];
    const outcome = queueContentHide({
      transaction: {
        update: (ref, data) => writes.push(["update", ref._path, data]),
        delete: (ref) => writes.push(["delete", ref._path]),
      },
      target: { targetType: "segment", targetRef: { _path: "segments/hill" } },
      adminUid: "admin-1",
      serverTimestamp: () => "SERVER_TS",
      increment: (n) => ({ increment: n }),
    });
    expect(outcome).toBe("deleted");
    expect(writes).toEqual([["delete", "segments/hill"]]);
  });
});

describe("the moderation queue's order", () => {
  it("is urgent ones first, and the longest waiting first within each part", () => {
    const report = (id, createdAt, subReason = "Spam") => ({
      id,
      createdAt,
      subReason,
    });
    const reports = [
      report("old", 1),
      report("urgent-old", 2, "Child safety"),
      report("undated", null),
      report("new", 9),
      report("urgent-new", 8, "Intimate image shared without consent"),
    ];
    expect(reports.sort(queueOrder).map((r) => r.id)).toEqual([
      "urgent-old",
      "urgent-new",
      "undated",
      "old",
      "new",
    ]);
  });
});
