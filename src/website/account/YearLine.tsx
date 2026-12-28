import { formatDayMonthYearLong } from "@/utils/formatters";
import { yearOfPro } from "@/website/account/yearOfPro";
import { PRICES } from "@/website/copy";

/** The year being bought, by its dates: what is paid today, how long it can
 *  be undone, when Tropos writes and when it would be paid for again. */
export default function YearLine({
  today,
  className,
}: {
  today: Date;
  className?: string;
}) {
  const year = yearOfPro(today);
  const marks: { when: string; what: string; pays?: boolean }[] = [
    { when: "Today", what: `${PRICES.yearly}, and Pro turns on`, pays: true },
    {
      when: formatDayMonthYearLong(year.refundUntil),
      what: "Last day for a full refund",
    },
    {
      when: formatDayMonthYearLong(year.firstReminder),
      what: "First reminder by email",
    },
    {
      when: `By ${formatDayMonthYearLong(year.secondReminderBy)}`,
      what: "Second reminder by email",
    },
    {
      when: formatDayMonthYearLong(year.renewal),
      what: `${PRICES.yearly} for the next year, unless you’ve cancelled`,
      pays: true,
    },
  ];
  return (
    <section className={className} aria-labelledby="your-year">
      <h2 id="your-year" className="sr-only">
        Your year of Pro
      </h2>
      <ol className="account-year">
        {marks.map((mark) => (
          <li key={mark.when} data-pays={mark.pays ? "" : undefined}>
            <b>{mark.when}</b>
            <span>{mark.what}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
