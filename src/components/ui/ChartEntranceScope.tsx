import { useState, type ReactNode } from "react";
import { ChartEntranceContext } from "@/lib/chartEntrance";

/**
 * One visit to a page, for its charts' entrances (`useChartEntrance`): a
 * chart that has come in once does not come in again while the page is
 * open, though a view switch unmounts it and brings it back. Leaving the
 * page ends the visit.
 */
export default function ChartEntranceScope({
  children,
}: {
  children: ReactNode;
}) {
  const [played] = useState(() => new Set<string>());
  return (
    <ChartEntranceContext.Provider value={played}>
      {children}
    </ChartEntranceContext.Provider>
  );
}
