/**
 * The artwork releases in force, read from their release records.
 *
 * A release record, docs/exercise-art/releases/<folder>/<id>.json, is
 * where a set's release is reviewed and decided: its version, its canvas,
 * its six delivered frames and its reference frame, each pinned by hash.
 * The registry used to copy those facts by hand, twelve lines per release
 * beside the record they had to agree with. `npm run art:releases` now
 * writes them to src/lib/formArtReleases.data.ts, formArtwork.ts builds
 * each set's entry from that file, and form-art-releases.test.ts fails
 * when the file is not what the records say.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { formFramePaths } from "../../src/lib/formArtwork";
import type { FormArtRelease } from "../../src/lib/formArtReleases.data";

export const RELEASES_DIR = "docs/exercise-art/releases";
export const RELEASES_MODULE = "src/lib/formArtReleases.data.ts";

/** A release record and where it sits. */
export interface ReleaseRecordFile {
  /** Its folder under docs/exercise-art/releases. */
  folder: string;
  /** Its file name without `.json`. */
  name: string;
  record: Record<string, unknown>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Every release record: a JSON file directly inside a release folder that
 * carries a review decision. The provenance, validation and evidence files
 * kept beside the records carry none.
 */
export function readReleaseRecords(root: string): ReleaseRecordFile[] {
  const dir = join(root, RELEASES_DIR);
  const records: ReleaseRecordFile[] = [];
  const folders = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const folder of folders) {
    const files = readdirSync(join(dir, folder), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => entry.name)
      .sort();
    for (const file of files) {
      const record: unknown = JSON.parse(
        readFileSync(join(dir, folder, file), "utf8")
      );
      if (isObject(record) && "decision" in record)
        records.push({ folder, name: file.slice(0, -".json".length), record });
    }
  }
  return records;
}

/** A record's delivered facts, checked: its six ordered frames, its
 *  reference among them, its version and its canvas. */
function releaseRow(
  { folder, name, record }: ReleaseRecordFile,
  status: FormArtRelease["status"]
): FormArtRelease {
  const where = `${RELEASES_DIR}/${folder}/${name}.json`;
  const defaultFrames = formFramePaths(name);
  const recorded = Array.isArray(record.frames)
    ? record.frames.map((frame) => (isObject(frame) ? frame.path : null))
    : [];
  if (
    recorded.length !== defaultFrames.length ||
    recorded.some(
      (path, i) =>
        typeof path !== "string" ||
        !new RegExp(
          `^form-frames/${name}/(?:[0-9]{4}-[0-9]{2}-[0-9]{2}/)?${i + 1}\\.webp$`
        ).test(path)
    )
  )
    throw new Error(
      `${where}: the frames must be six ordered paths for ${name}`
    );
  const reference = isObject(record.reference)
    ? recorded.indexOf(String(record.reference.path)) + 1
    : 0;
  if (reference === 0)
    throw new Error(`${where}: the reference must be one of the six frames`);
  const { version, width, height } = record;
  if (
    typeof version !== "string" ||
    !version.trim() ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error(`${where}: the version, width and height are required`);
  return {
    status,
    folder,
    version,
    width,
    height,
    reference,
    ...(recorded.some((path, i) => path !== defaultFrames[i])
      ? { frames: recorded as string[] }
      : {}),
  };
}

/** `withoutPriorApproval` holds only on an owner decision, and only while true. */
function checkWithoutPriorApproval(
  { folder, name, record }: ReleaseRecordFile,
  records: readonly ReleaseRecordFile[]
): void {
  const where = `${RELEASES_DIR}/${folder}/${name}.json`;
  if (
    record.withoutPriorApproval !== true ||
    record.decision !== "owner-released-with-findings" ||
    Object.hasOwn(record, "supersedesApprovedRelease")
  )
    throw new Error(
      `${where}: withoutPriorApproval is true, on an owner decision that supersedes nothing`
    );
  const reviewedAt = Date.parse(String(record.reviewedAt));
  if (!Number.isFinite(reviewedAt))
    throw new Error(`${where}: an owner decision needs its review date`);
  if (
    records.some(
      (other) =>
        other.name === name &&
        other.record.decision === "approved" &&
        Date.parse(String(other.record.reviewedAt)) <= reviewedAt
    )
  )
    throw new Error(
      `${where}: this set has a strict approval, so name it in supersedesApprovedRelease`
    );
}

/**
 * The release in force for each set, keyed and sorted by exercise ID: its
 * newest strict approval, or the newest owner decision that supersedes that
 * approval. A set that has never had a strict approval is released by an
 * owner decision that says so (`withoutPriorApproval`). Ordinary owner
 * records, which say neither, are history.
 */
export function releasesInForce(
  records: readonly ReleaseRecordFile[]
): Record<string, FormArtRelease> {
  const approved = approvedReleases(records);
  const owner = new Map<string, { at: number; release: FormArtRelease }>();
  for (const file of records) {
    if (Object.hasOwn(file.record, "withoutPriorApproval"))
      checkWithoutPriorApproval(file, records);
    else if (!Object.hasOwn(file.record, "supersedesApprovedRelease")) continue;
    if (Object.hasOwn(approved, file.name)) continue;
    const at = Date.parse(String(file.record.reviewedAt));
    const current = owner.get(file.name);
    if (current && current.at >= at) continue;
    owner.set(file.name, {
      at,
      release: releaseRow(file, "owner-released-with-findings"),
    });
  }
  const rows = {
    ...approved,
    ...Object.fromEntries([...owner].map(([id, { release }]) => [id, release])),
  };
  return Object.fromEntries(
    Object.keys(rows)
      .sort()
      .map((id) => [id, rows[id]])
  );
}

/**
 * The strict release in force for each set, keyed and sorted by exercise ID.
 * An explicit owner decision can withdraw its latest prior approval; a later
 * strict approval restores the row. Ordinary owner records do not withdraw
 * approval. Every historical approval is validated, including withdrawn ones.
 */
export function approvedReleases(
  records: readonly ReleaseRecordFile[]
): Record<string, FormArtRelease> {
  type ApprovedDecision = {
    reviewedAt: number;
    where: string;
    release: FormArtRelease;
  };
  const newest = new Map<string, ApprovedDecision>();
  const approvedByPath = new Map<string, { id: string; reviewedAt: number }>();
  const approvedById = new Map<
    string,
    { where: string; reviewedAt: number }[]
  >();
  const eligibleDates = new Map<string, Map<number, string>>();
  const seenPaths = new Set<string>();
  const markDecision = (id: string, reviewedAt: number, where: string) => {
    const dates = eligibleDates.get(id) ?? new Map<number, string>();
    if (dates.has(reviewedAt))
      throw new Error(
        `${where}: two release decisions for ${id} share a review date`
      );
    dates.set(reviewedAt, where);
    eligibleDates.set(id, dates);
  };

  // Validate every historical approval, even if a later decision withdraws it.
  for (const { folder, name, record } of records) {
    const where = `${RELEASES_DIR}/${folder}/${name}.json`;
    if (seenPaths.has(where))
      throw new Error(`${where}: repeated release path`);
    seenPaths.add(where);
    if (record.exerciseId !== name)
      throw new Error(`${where}: a release record is named for its exerciseId`);
    if (
      Object.hasOwn(record, "supersedesApprovedRelease") &&
      record.decision !== "owner-released-with-findings"
    )
      throw new Error(
        `${where}: only an explicit owner decision may supersede an approval`
      );
    if (record.decision !== "approved") continue;
    const reviewedAt = Date.parse(String(record.reviewedAt));
    if (!Number.isFinite(reviewedAt))
      throw new Error(`${where}: an approved record needs its review date`);
    const release = releaseRow({ folder, name, record }, "approved");
    markDecision(name, reviewedAt, where);
    approvedByPath.set(where, { id: name, reviewedAt });
    const prior = approvedById.get(name) ?? [];
    prior.push({ where, reviewedAt });
    approvedById.set(name, prior);
    const current = newest.get(name);
    if (!current || reviewedAt > current.reviewedAt)
      newest.set(name, { reviewedAt, where, release });
  }

  // Plain owner records never withdraw strict approval. A newer explicit
  // decision must identify the latest approval at that owner's review date.
  // A later genuine approval can therefore restore the strict output row.
  for (const { folder, name, record } of records) {
    if (!Object.hasOwn(record, "supersedesApprovedRelease")) continue;
    const where = `${RELEASES_DIR}/${folder}/${name}.json`;
    const targetPath = record.supersedesApprovedRelease;
    if (typeof targetPath !== "string" || !targetPath.trim())
      throw new Error(
        `${where}: supersedesApprovedRelease must name a prior approved record`
      );
    if (typeof record.reviewedAt !== "string" || !record.reviewedAt.trim())
      throw new Error(
        `${where}: an explicit owner decision needs its review date`
      );
    const reviewedAt = Date.parse(record.reviewedAt);
    if (!Number.isFinite(reviewedAt))
      throw new Error(
        `${where}: an explicit owner decision needs its review date`
      );
    markDecision(name, reviewedAt, where);
    const target = approvedByPath.get(targetPath);
    if (!target || target.id !== name)
      throw new Error(
        `${where}: supersession must name an existing approved record for the same exercise`
      );
    if (reviewedAt <= target.reviewedAt)
      throw new Error(
        `${where}: an owner supersession must be newer than its approved target`
      );
    const preceding = (approvedById.get(name) ?? []).reduce<
      { where: string; reviewedAt: number } | undefined
    >((latest, fact) => {
      if (fact.reviewedAt >= reviewedAt) return latest;
      return !latest || fact.reviewedAt > latest.reviewedAt ? fact : latest;
    }, undefined);
    if (preceding?.where !== targetPath)
      throw new Error(
        `${where}: supersession must name the latest approved record at the owner review date`
      );
    const current = newest.get(name);
    if (current && reviewedAt > current.reviewedAt) newest.delete(name);
  }
  return Object.fromEntries(
    [...newest.keys()].sort().map((id) => [id, newest.get(id)!.release])
  );
}

/** The data module's source, before formatting. */
export function renderReleasesModule(
  releases: Record<string, FormArtRelease>
): string {
  const rows = Object.entries(releases).map(
    ([id, release]) =>
      `  ${JSON.stringify(id)}: { status: ${JSON.stringify(release.status)}, folder: ${JSON.stringify(release.folder)}, version: ${JSON.stringify(release.version)}, width: ${release.width}, height: ${release.height}, reference: ${release.reference}${release.frames ? `, frames: ${JSON.stringify(release.frames)}` : ""} },`
  );
  return `/* GENERATED by \`npm run art:releases\` (scripts/art/gen-form-art-releases.ts)
   from the release records in docs/exercise-art/releases. Do not edit by
   hand: add or correct the record, then re-run the script.
   scripts/art/form-art-releases.test.ts fails when this file is not what
   the records say. */

/** What a released set's registry entry is built from. */
export interface FormArtRelease {
  /** A strict review, or the owner's decision with its findings kept. */
  status: "approved" | "owner-released-with-findings";
  /** The release record's folder under docs/exercise-art/releases. */
  folder: string;
  version: string;
  width: number;
  height: number;
  /** Which of the six frames is the reference, 1 to 6. */
  reference: number;
  /** The delivered paths, when they are not form-frames/<id>/1 to 6. */
  frames?: readonly string[];
}

export const FORM_ART_RELEASES: Record<string, FormArtRelease> = {
${rows.join("\n")}
};
`;
}
