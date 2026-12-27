import type { ButtonHTMLAttributes } from "react";
import { clsx } from "clsx";

/** Every button of the account pages: the ink one, a quiet one, and words
 *  alone. One that is `waiting` keeps its place in the tab order, so a
 *  screen reader stays on it and hears its words change; whoever draws it
 *  ignores the press. */
export default function AccountButton({
  look = "ink",
  waiting = false,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: "ink" | "quiet" | "words";
  waiting?: boolean;
}) {
  return (
    <button
      type="button"
      {...rest}
      aria-disabled={waiting || undefined}
      className={clsx(
        look === "words" ? "account-text-button" : "site-button w-full",
        look === "quiet" && "account-quiet",
        className
      )}
    />
  );
}
