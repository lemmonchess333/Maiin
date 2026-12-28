import type { KeyboardEvent } from "react";

/** Next follows the active unit fields, including pounds or inches when
 *  shown. Done dismisses the keyboard without confirming any answers. */
export function advanceAnswer(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  const field = event.currentTarget;
  if (field.getAttribute("enterkeyhint") === "done") {
    field.blur();
    return;
  }
  const answers = field.closest("[data-body-answers]");
  if (!answers) return;
  const inputs = Array.from(
    answers.querySelectorAll<HTMLInputElement>("input[enterkeyhint]")
  );
  inputs[inputs.indexOf(field) + 1]?.focus();
}
