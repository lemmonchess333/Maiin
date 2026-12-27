import streets from "@/website/social/art/stretch-streets-1920.webp";
import { HIDDEN, ROUTE, ROUTE_METRES } from "@/website/social/stretch";

/** Both ends of the run on its map: whole to the person who ran it, and
 *  without its first and last 200 m to anyone else. The box is the map's
 *  east end, where the run starts and finishes. */
export default function SharedRoute({ shared }: { shared: boolean }) {
  const cut = shared ? HIDDEN : 0;
  return (
    <div
      className="who-map"
      data-shared={shared || undefined}
      aria-hidden="true"
    >
      <img src={streets} alt="" loading="lazy" decoding="async" />
      <svg viewBox="0 0 3840 1800">
        <path className="who-hidden" d={ROUTE} />
        <path
          d={ROUTE}
          pathLength={ROUTE_METRES}
          strokeDasharray={`0 ${String(cut)} ${String(ROUTE_METRES - 2 * cut)} ${String(ROUTE_METRES)}`}
        />
      </svg>
      <span>The first and last 200 m stay yours</span>
    </div>
  );
}
