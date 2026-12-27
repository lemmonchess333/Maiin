/** Mixed prose: its numerals take the inline number tier (`font-mono`, the
 *  text face) at the weight of the words around them. The digits keep their
 *  own widths: a number in a sentence is spaced like its words. */
export default function InlineNumerals({ children }: { children: string }) {
  return (
    <>
      {children.split(/(\d+(?:\.\d+)?)/).map((part, index) =>
        index % 2 ? (
          <span key={index} className="font-mono">
            {part}
          </span>
        ) : (
          part
        )
      )}
    </>
  );
}
