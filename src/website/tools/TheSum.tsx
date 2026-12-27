import type { ReactNode } from "react";

/** How a calculator's sum works, a line to each step, and what it cannot
 *  know. */
export default function TheSum({
  title,
  steps,
  children,
}: {
  title: string;
  steps: readonly { name: string; what: ReactNode }[];
  /** Beside the steps: what Tropos does with the same sum. */
  children?: ReactNode;
}) {
  return (
    <section className="site-white site-section" aria-labelledby="the-sum">
      <div className="site-container grid gap-10 lg:grid-cols-[5fr_7fr] lg:gap-16">
        <div>
          <h2 id="the-sum" className="site-h2 max-w-[9em]">
            {title}
          </h2>
          {children && <div className="mt-6 grid gap-4">{children}</div>}
        </div>
        <dl className="tool-sum">
          {steps.map(({ name, what }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
