import { useEffect, useId, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ChevronRight, Plus, Search } from "lucide-react";
import SiteLink from "@/website/chrome/SiteLink";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import {
  ANSWERS,
  ANSWER_GROUPS,
  matches,
  type Answer,
} from "@/website/help/answers";

/** A line with the app's own words, written between **, in bold. */
function Said({ children }: { children: string }) {
  return children.split("**").map((part, i) =>
    i % 2 ? (
      <b key={part} className="font-semibold text-foreground">
        {part}
      </b>
    ) : (
      part
    )
  );
}

function AnswerRow({ answer, hidden }: { answer: Answer; hidden: boolean }) {
  return (
    <details id={answer.id} hidden={hidden}>
      <summary>
        {answer.q}
        <Plus className="size-[22px]" aria-hidden="true" />
      </summary>
      <div className="help-answer">
        {answer.way && (
          <ol className="help-way" aria-label="Where to find it">
            {answer.way.map((step, i) => (
              <li key={step}>
                {i > 0 && (
                  <ChevronRight className="size-4" aria-hidden="true" />
                )}
                {step}
              </li>
            ))}
          </ol>
        )}
        {answer.a.map((line) => (
          <p key={line}>
            <Said>{line}</Said>
          </p>
        ))}
        {answer.list && (
          <ul>
            {answer.list.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {answer.more && (
          <SiteLink to={answer.more.to} className="site-link">
            {answer.more.label}
          </SiteLink>
        )}
      </div>
    </details>
  );
}

/**
 * The twenty answers, and a field that leaves the ones with your words in
 * them. It filters what is on the page and sends nothing anywhere. Each
 * answer is a <details>, so it opens without a script, and a link to one
 * (`/help#cancel`) opens it.
 */
export default function HelpAnswers({
  children,
}: {
  /** Between the field and the answers: how to reach us, on `/support`. */
  children?: ReactNode;
}) {
  const id = useId();
  const { hash } = useLocation();
  const [typed, setTyped] = useState("");
  const found = ANSWERS.filter((answer) => matches(answer, typed));

  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (target instanceof HTMLDetailsElement) {
      target.open = true;
      target.scrollIntoView();
    }
  }, [hash]);

  return (
    <>
      <section className="site-container help-opening">
        <SiteHeadline className="max-w-[13em]">
          What do you need help with?
        </SiteHeadline>
        <div className="help-find" role="search">
          <label htmlFor={id} className="sr-only">
            Find an answer
          </label>
          <Search className="size-6" aria-hidden="true" />
          <input
            id={id}
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Cancel, treadmill, barcode"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <p role="status" className="help-count">
          {typed.trim() &&
            found.length > 0 &&
            `${String(found.length)} ${found.length === 1 ? "answer" : "answers"}`}
          {typed.trim() && found.length === 0 && (
            <>
              No answer has those words.{" "}
              <a href="#contact" className="site-inline-link">
                Write to us
              </a>
              .
            </>
          )}
        </p>
      </section>
      {children}
      <section className="site-white help-answers" aria-label="Answers">
        <div className="site-container">
          {ANSWER_GROUPS.map((group) => (
            <div
              key={group.id}
              className="help-group"
              hidden={!group.answers.some((answer) => found.includes(answer))}
            >
              <h2 id={group.id} className="site-h3">
                {group.title}
              </h2>
              <div className="site-questions">
                {group.answers.map((answer) => (
                  <AnswerRow
                    key={answer.id}
                    answer={answer}
                    hidden={!found.includes(answer)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
