/**
 * The emails that report something on Tropos to a person, for anyone, with
 * an account or without one: a report made in the app needs an account
 * (`createReport`), and the Online Safety Act 2023 gives someone who is not
 * a user the same way in (s.20). The Support page opens both, Settings the
 * first.
 *
 * A report of an intimate image has its own subject, because it starts a
 * 48-hour clock (s.10(3A)), and carries what s.20A(2) says such a report
 * must declare, already written.
 */

/** Where reports, complaints and support mail go. */
export const REPORT_ADDRESS = "support@troposfit.com";

const LINK = "The link, or the name and where you saw it:";
const REACH_YOU = "How to reach you:";

function mail(subject: string, lines: string[]): string {
  const body = lines.join("\n");
  return `mailto:${REPORT_ADDRESS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** A post, comment, profile or photo that should not be there. */
export function reportHref(): string {
  return mail("Report something on Tropos", [
    LINK,
    "",
    "",
    "What is wrong with it:",
    "",
    "",
    "Is it about you, or someone you act for?",
    "",
    "",
    REACH_YOU,
    "",
  ]);
}

/** An intimate image shared without consent. */
export function intimateImageReportHref(): string {
  return mail("Intimate image report, Tropos", [
    "I am reporting an intimate image on Tropos.",
    "I am the person in it, or I act for them.",
    "I make this report in good faith, and to the best of my knowledge and belief it is true.",
    "",
    LINK,
    "",
    "",
    REACH_YOU,
    "",
  ]);
}
