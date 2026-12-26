import { useSyncExternalStore, type ReactNode } from "react";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import {
  webPlanInformation,
  type PlanInformationSection,
} from "@/lib/webPlanInformation";
import { sitePage } from "@/website/sitePages";
import { WEB_SELLING } from "@/website/switches";
import { sitePageHead, usePageHead } from "@/website/usePageHead";
import "./ProInformation.css";

/** The words are shared with the email that confirms a payment, which
 *  cannot hold a link; here an address in them is one. */
function linked(text: string): ReactNode[] {
  return text
    .split(/(support@troposfit\.com|https:\/\/troposfit\.com\/account)/)
    .map((part, index) =>
      index % 2 === 0 ? (
        part
      ) : (
        <a
          key={index}
          href={part.includes("@") ? `mailto:${part}` : "/account"}
          className="site-inline-link"
        >
          {part.replace("https://", "")}
        </a>
      )
    );
}

function Section({ section }: { section: PlanInformationSection }) {
  const isForm = section.id === "form";
  return (
    <section
      id={section.id}
      aria-labelledby={`${section.id}-title`}
      className={isForm ? "site-card info-form" : "info-section"}
    >
      <h2 id={`${section.id}-title`} className="site-h3">
        {section.title}
      </h2>
      {section.paragraphs.map((text) => (
        <p key={text}>{linked(text)}</p>
      ))}
      {section.list && (
        <ul className={isForm ? "info-blanks" : "info-list"}>
          {section.list.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * troposfit.com/pro/information: everything a buyer must be told before
 * paying, the seller, and the form to cancel with. The law wants it kept,
 * so it prints as a plain document. No sign-in and no script needed to
 * read it. Only with the owner’s switch (`switches.ts`).
 */
export default function ProInformation() {
  usePageHead(sitePageHead(sitePage("proInfo")));
  const sections = webPlanInformation();
  // Printing is a script's to do: no button that would not work without.
  const canPrint = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const buy = WEB_SELLING && (
    <a href="/pro/buy" className="site-button site-button--small">
      Back to buying Pro
    </a>
  );
  return (
    <SiteLayout variant={WEB_SELLING ? "buying" : "site"}>
      <div className="info">
        <PageOpening
          title="Buying Tropos Pro on this website"
          lede={
            WEB_SELLING
              ? "What you pay, when it renews, how to cancel and who sells it, before you pay by card."
              : "Pro isn’t on sale here right now. For a year already bought here by card, this is what was agreed: the price, when it renews, how to cancel and who sold it."
          }
        >
          <div className="flex flex-wrap gap-3">
            {buy}
            <button
              type="button"
              className="site-button site-button--small info-print"
              style={{ visibility: canPrint ? undefined : "hidden" }}
              onClick={() => window.print()}
            >
              Print or save this page
            </button>
          </div>
        </PageOpening>
        <div className="site-container info-columns">
          <nav aria-label="On this page" className="info-contents">
            <ul>
              {sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`}>{section.title}</a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="info-text">
            {sections.map((section) => (
              <Section key={section.id} section={section} />
            ))}
            {buy && <p className="mt-10">{buy}</p>}
          </div>
        </div>
      </div>
    </SiteLayout>
  );
}
