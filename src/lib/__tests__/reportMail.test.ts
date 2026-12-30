/**
 * A report from someone with no account has to reach a person with what the
 * law says it must hold, so the emails are pinned to it: Online Safety Act
 * 2023 s.20 (anyone can report) and s.20A(2) (what a report of an intimate
 * image declares).
 */
import { describe, expect, it } from "vitest";
import {
  REPORT_ADDRESS,
  intimateImageReportHref,
  reportHref,
} from "../reportMail";

function mail(href: string) {
  const url = new URL(href);
  return {
    protocol: url.protocol,
    to: url.pathname,
    // As a mail app reads it: `+` is a plus sign, never a space.
    subject: decodeURIComponent(/subject=([^&]*)/.exec(url.search)![1]),
    body: decodeURIComponent(/body=([^&]*)/.exec(url.search)![1]),
  };
}

describe("report emails", () => {
  it("go to support, each under its own subject", () => {
    const report = mail(reportHref());
    const intimate = mail(intimateImageReportHref());
    for (const { protocol, to } of [report, intimate]) {
      expect(protocol).toBe("mailto:");
      expect(to).toBe(REPORT_ADDRESS);
    }
    expect(report.subject).toBe("Report something on Tropos");
    // The 48 hours start when it arrives, so it is told apart unopened.
    expect(intimate.subject).toBe("Intimate image report, Tropos");
  });

  it("ask what it is, what is wrong, whether it is about them and how to reach them", () => {
    const { body } = mail(reportHref());
    for (const asked of [
      "The link, or the name and where you saw it:",
      "What is wrong with it:",
      "Is it about you, or someone you act for?",
      "How to reach you:",
    ])
      expect(body.split("\n")).toContain(asked);
  });

  it("an intimate image's carries every part s.20A(2) lists", () => {
    const { body } = mail(intimateImageReportHref());
    // (a) that it is an intimate image
    expect(body).toMatch(/I am reporting an intimate image on Tropos\./);
    // (b) by its subject, or someone acting for them
    expect(body).toMatch(/I am the person in it, or I act for them\./);
    // (c) in good faith, and true to the best of their knowledge and belief
    expect(body).toMatch(/in good faith/);
    expect(body).toMatch(/to the best of my knowledge and belief it is true/);
    // (d) enough to find it, (e) how to reach them
    expect(body).toMatch(/The link, or the name and where you saw it:/);
    expect(body).toMatch(/How to reach you:/);
  });
});
