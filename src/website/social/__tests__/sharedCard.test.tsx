import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { exampleCard, wordsOf } from "./exampleCard";
import drawn from "./sharedCard.words.json";

it("shows the card the app would draw from the example week’s Monday", () => {
  expect(
    wordsOf(renderToStaticMarkup(exampleCard)),
    "The card changed. Draw it again: npx tsx scripts/website/sharedCard.ts"
  ).toEqual(drawn);
});
