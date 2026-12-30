/**
 * Whatever a document holds goes into the backup file and comes back the
 * same: text, figures, lists, maps, nulls and dates, however deep.
 */
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { Timestamp } from "firebase/firestore";
import { fromBackupValue, toBackupValue } from "@/lib/backupFormat";
import { assertProperty } from "@/test/property";

const stamp = fc
  .integer({ min: 0, max: Date.UTC(2100, 0, 1) })
  .map((ms) => Timestamp.fromMillis(ms));

const { value } = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: "small", withCrossShrink: true },
    fc.string(),
    fc.double({ noNaN: true, noDefaultInfinity: true }).map((n) => n + 0),
    fc.boolean(),
    fc.constant(null),
    stamp,
    fc.array(tie("value"), { maxLength: 4 }),
    fc.dictionary(
      fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9]{0,8}$/),
      tie("value"),
      {
        maxKeys: 4,
        noNullPrototype: true,
      }
    )
  ),
}));

describe("a backup’s values", () => {
  it("come back as they went", () => {
    assertProperty(
      fc.property(value, (stored) => {
        const file = JSON.stringify(toBackupValue(stored));
        expect(fromBackupValue(JSON.parse(file))).toStrictEqual(stored);
      })
    );
  });
});
