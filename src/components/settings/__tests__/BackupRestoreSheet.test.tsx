/** The preview names every kind of record a backup can hold, so none of them
 *  goes back into an account without having been listed. */
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { BACKUP_KINDS } from "@/lib/backupFormat";
import BackupRestoreSheet from "../BackupRestoreSheet";

it("lists every kind a backup holds, with how many", () => {
  render(
    <BackupRestoreSheet
      backup={{
        kinds: BACKUP_KINDS.map((kind, index) => ({
          kind,
          records: new Map(
            Array.from({ length: index + 101 }, (_, i) => [String(i), {}])
          ),
        })),
        unread: 0,
        measurements: [],
        unreadMeasurements: 0,
      }}
      onClose={vi.fn()}
      onRestore={vi.fn()}
    />
  );
  for (const [index] of BACKUP_KINDS.entries())
    expect(screen.getByText(String(index + 101))).toBeInTheDocument();
});
