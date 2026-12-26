import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Plus } from "lucide-react";
import { clsx } from "clsx";

export interface Question {
  /** The address that opens it: `/help#cancel`. */
  id?: string;
  q: string;
  a: ReactNode;
}

/**
 * Questions and their answers, the first one open. Each is a <details>,
 * so it works without a script and the browser's own search finds a word
 * inside a closed one. One column 760 px wide, which keeps the cross
 * beside its question.
 */
export default function Questions({
  title,
  items,
  children,
  className,
}: {
  title: string;
  items: readonly Question[];
  /** Under the last answer: a way to more. */
  children?: ReactNode;
  className?: string;
}) {
  const { hash } = useLocation();
  // A link to one answer (`/help#cancel`) opens it: the browser goes to
  // the question and leaves it closed.
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (target instanceof HTMLDetailsElement) {
      target.open = true;
      target.scrollIntoView();
    }
  }, [hash]);

  return (
    <section className={clsx("site-section", className)}>
      <div className="site-container">
        <div className="mx-auto max-w-[760px]">
          <h2 className="site-h2 mb-6 md:mb-8">{title}</h2>
          <div className="site-questions">
            {items.map((item, i) => (
              <details key={item.q} id={item.id} open={i === 0}>
                <summary>
                  {item.q}
                  <Plus className="size-[22px]" aria-hidden="true" />
                </summary>
                <div>{item.a}</div>
              </details>
            ))}
          </div>
          {children && <div className="mt-6">{children}</div>}
        </div>
      </div>
    </section>
  );
}
