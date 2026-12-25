import { useImperativeHandle, useState, type Ref } from "react";

export interface RestAnnouncerHandle {
  say: (words: string) => void;
}

/**
 * What the rest timer says to a screen reader, in a region that is always
 * on the page (the card's own would arrive with its words in it). Each line
 * is a node of its own, so a second rest of the same length is still read
 * out.
 *
 * It holds its own words: kept by the workout screen, a rest starting drew
 * the whole screen a second time on every set logged.
 */
export default function RestAnnouncer({
  ref,
}: {
  ref: Ref<RestAnnouncerHandle>;
}) {
  const [spoken, setSpoken] = useState({ line: 0, words: "" });
  useImperativeHandle(
    ref,
    () => ({
      say: (words) => setSpoken((before) => ({ line: before.line + 1, words })),
    }),
    []
  );
  return (
    <p role="status" className="sr-only">
      <span key={spoken.line}>{spoken.words}</span>
    </p>
  );
}
