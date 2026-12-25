/**
 * The flight's one clock: how far into the film it is, in milliseconds.
 * The camera, the line, the figures and the timeline all read it, so no two
 * of them are ever a frame apart. It lives outside React: a flight that
 * rendered the whole screen for every figure spent a tenth of the phone's
 * main thread on it.
 */
export interface FlightClock {
  readonly ms: number;
  set(ms: number): void;
  /** Calls back after every change. Returns how to stop. */
  subscribe(onChange: () => void): () => void;
}

export function createFlightClock(startMs = 0): FlightClock {
  let ms = startMs;
  const listeners = new Set<() => void>();
  return {
    get ms() {
      return ms;
    },
    set(next) {
      if (next === ms) return;
      ms = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(onChange) {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
  };
}

/** What `at` says of the clock's present moment, worked out once a frame
 *  however many figures ask. */
export function momentOf<T>(clock: FlightClock, at: (ms: number) => T) {
  let ms = clock.ms;
  let moment = at(ms);
  return (): T => {
    if (clock.ms !== ms) {
      ms = clock.ms;
      moment = at(ms);
    }
    return moment;
  };
}
