import type { ReactNode } from "react";

/** Summary and muscle map share one space, including while loading.
 * Give each the full width when text enlargement leaves too little room. */
export default function StoryLayout({
  children,
  picture,
}: {
  children: ReactNode;
  picture: ReactNode;
}) {
  return (
    <div className="@container">
      <div className="grid grid-cols-[minmax(0,1fr)_44%] items-center gap-3 pt-1.5 pb-3 @max-[15em]:grid-cols-1">
        <div className="min-w-0 break-words">{children}</div>
        <div className="min-w-0">{picture}</div>
      </div>
    </div>
  );
}
