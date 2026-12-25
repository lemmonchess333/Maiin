/**
 * Education lane — React wiring (#995, tier 3).
 *
 * Renders at most one inline education card at a time. Cards register via
 * `useEducationCard({ id, priority, eligible })`; the provider recomputes the
 * single winner whenever the registry or any eligibility changes. When the
 * winning card is dismissed (eligible→false) the next-highest takes its place.
 *
 * Same two-context split as SurfaceCoordinatorProvider (stable methods +
 * reactive winnerId) to avoid the recreate-value-every-render → re-register
 * loop. No budget, no drop, no settle window. Cards register in a layout
 * effect, and the winner is picked with them: the several cards mounting in
 * one Home render resolve to one before the page is painted. Picked a tick
 * later, the winner came in above cards already on screen and pushed them
 * down, on every return to Home (a tab kept behind the others takes its cards
 * out of the lane, and puts them back when it is opened).
 */
import {
  createContext,
  useContext,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  type EducationRegistration,
  pickEducationWinner,
} from "@/lib/educationLane";

interface EducationMethods {
  register: (reg: EducationRegistration) => void;
  unregister: (id: string) => void;
}

const EducationMethodsContext = createContext<EducationMethods | null>(null);
const EducationWinnerContext = createContext<string | null>(null);

export function EducationLaneProvider({ children }: { children: ReactNode }) {
  const regs = useRef<Map<string, EducationRegistration>>(new Map());
  const [winnerId, setWinnerId] = useState<string | null>(null);

  const recompute = useCallback(() => {
    setWinnerId(pickEducationWinner([...regs.current.values()]));
  }, []);

  const register = useCallback(
    (reg: EducationRegistration) => {
      regs.current.set(reg.id, reg);
      recompute();
    },
    [recompute]
  );

  const unregister = useCallback(
    (id: string) => {
      regs.current.delete(id);
      recompute();
    },
    [recompute]
  );

  const methods = useMemo<EducationMethods>(
    () => ({ register, unregister }),
    [register, unregister]
  );

  return (
    <EducationMethodsContext.Provider value={methods}>
      <EducationWinnerContext.Provider value={winnerId}>
        {children}
      </EducationWinnerContext.Provider>
    </EducationMethodsContext.Provider>
  );
}

/**
 * An inline education card declares its intent. Returns whether it is the one
 * card allowed to show right now. Outside a provider it FAILS OPEN
 * (`visible === eligible`) so a card used elsewhere behaves as before.
 * `decided` is false until the lane has picked, as its cards are drawn, and
 * again while the page they are on is behind another tab.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useEducationCard(reg: EducationRegistration): {
  visible: boolean;
  decided: boolean;
} {
  const methods = useContext(EducationMethodsContext);
  const winnerId = useContext(EducationWinnerContext);
  const { id, priority, eligible } = reg;

  useLayoutEffect(() => {
    if (!methods) return;
    methods.register({ id, priority, eligible });
    return () => methods.unregister(id);
  }, [methods, id, priority, eligible]);

  if (!methods) return { visible: eligible, decided: true };
  return { visible: winnerId === id, decided: winnerId !== null };
}
