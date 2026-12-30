/**
 * ReportReceivedDialog — a report's confirmation over the page it was sent
 * from, whose post may be gone by now (src/lib/reportReceipt.ts). Drawn once,
 * by App.
 */
import { useId } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { closeReportReceipt, type ReportReceipt } from "@/lib/reportReceipt";
import ReportReceived from "./ReportReceived";

export default function ReportReceivedDialog({
  receipt,
}: {
  receipt: ReportReceipt;
}) {
  const headingId = useId();
  return (
    <Dialog open onClose={closeReportReceipt} size="sm" labelledBy={headingId}>
      <ReportReceived
        receipt={receipt}
        onClose={closeReportReceipt}
        headingId={headingId}
      />
    </Dialog>
  );
}
