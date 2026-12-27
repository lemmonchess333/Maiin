import { ArrowRight } from "lucide-react";
import SiteLink from "@/website/chrome/SiteLink";
import { sitePage } from "@/website/sitePages";
import { TOOLS, type ToolKey } from "@/website/tools/toolList";

/** The way from one calculator to the other three. */
export default function OtherTools({ here }: { here: ToolKey }) {
  return (
    <section className="site-section" aria-labelledby="other-tools">
      <div className="site-container">
        <h2 id="other-tools" className="site-h3 mb-4 md:mb-6">
          The other calculators
        </h2>
        <ul className="tool-others">
          {TOOLS.filter((tool) => tool.key !== here).map((tool) => (
            <li key={tool.key}>
              <SiteLink
                to={sitePage(tool.key).path}
                className="site-card tool-other"
              >
                <span>
                  <b>{tool.name}</b>
                  <span className="text-muted-foreground">{tool.line}</span>
                </span>
                <ArrowRight className="size-5" aria-hidden="true" />
              </SiteLink>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
