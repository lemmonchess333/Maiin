import Avatar from "@/components/Avatar";

/** The most faces a Circle's row shows. */
const FACES_MAX = 3;

/**
 * The people in a Circle other than the viewer, as overlapping faces. Until
 * they are read, as many blank ones, so the name beside them does not move
 * when they come in. Decorative: the Circle's sheet names everyone.
 */
export default function CircleFaces({
  people,
  count,
}: {
  /** Null until the Circle is read. */
  people: readonly { name: string; photoURL: string | null }[] | null;
  /** How many others the Circle says it has, for the blank ones. */
  count: number;
}) {
  const shown = Math.min(people ? people.length : count, FACES_MAX);
  return (
    <span aria-hidden className="flex shrink-0 -space-x-2">
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className="rounded-full ring-2 ring-card">
          {people ? (
            <Avatar
              photoURL={people[i].photoURL}
              displayName={people[i].name}
              size="sm"
            />
          ) : (
            <span className="block size-7 rounded-full bg-avatar" />
          )}
        </span>
      ))}
    </span>
  );
}
