export type SoreJoint = "lower_back" | "shoulder" | "knee" | "elbow" | "wrist";

/** One lift a limitation changes, as setup lists it. */
export interface SiteSwap {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
}

/** A lift's form guide: the muscles it works and how it is done. */
export interface SiteGuide {
  id: string;
  name: string;
  main: string;
  helping: readonly string[];
  steps: readonly string[];
}

export interface SiteCircuit {
  rounds: number;
  /** Seconds of work, and of rest after it. */
  work: number;
  rest: number;
  /** One round, in order, by exercise id. */
  moves: readonly string[];
}

export type CircuitKit = "minimal" | "full_gym";
export type CircuitImpact = "standard" | "low";
export type SiteCircuits = Readonly<
  Record<
    CircuitKit,
    Readonly<Record<10 | 20 | 30, Readonly<Record<CircuitImpact, SiteCircuit>>>>
  >
>;
