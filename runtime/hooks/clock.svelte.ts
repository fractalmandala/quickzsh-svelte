/**
 * Clock hook — same factory pattern as `./battery.svelte.ts`, minus transport:
 * the clock is purely local (the Swift host has no clock topic; the original
 * `useClock` was a plain interval + `Intl.DateTimeFormat` getters).
 *
 *   const clock = createClock();          // or createClock({ intervalMs: 1000 })
 *   $effect(() => clock.subscribe());     // subscribe() returns the cleanup
 *
 * `subscribe()` is ref-counted: the first subscriber starts the interval,
 * the last cleanup stops it; `now` is a `$state` Date, the formatted getters
 * (`time`, `timeWithSeconds`, `weekday`, `date`) derive from it on access.
 * The interval source is injectable (`now`/`setInterval` options) only so
 * tests can drive it deterministically.
 */
export interface ClockOptions {
  /** Interval in ms, or a getter resolved at `subscribe()` time (upstream `useInterval` re-runs on `[intervalMs]`, so a reactive getter re-subscribes when the caller's $effect re-runs). */
  intervalMs?: number | (() => number);
  /** Clock source, defaults to `() => new Date()`. */
  now?: () => Date;
}

export function createClock(options: ClockOptions | number = {}) {
  const opts: ClockOptions = typeof options === "number" ? { intervalMs: options } : options;
  const resolveIntervalMs = () => {
    const value = typeof opts.intervalMs === "function" ? opts.intervalMs() : opts.intervalMs;
    return value ?? 1000;
  };
  const readNow = opts.now ?? (() => new Date());

  let now = $state<Date>(readNow());
  let count = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  function subscribe(): () => void {
    count++;
    if (!timer) {
      now = readNow();
      // Resolved here (inside the caller's $effect via subscribe), so a getter reading a $props binding tracks it and a change re-subscribes at the new interval.
      timer = setInterval(() => {
        now = readNow();
      }, resolveIntervalMs());
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--count === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }

  return {
    subscribe,
    get now() {
      return now;
    },
    get time() {
      return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(now);
    },
    get timeWithSeconds() {
      return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
    },
    get weekday() {
      return new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(now);
    },
    get date() {
      return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(now);
    },
    /** Live subscriber refcount for this instance (tests/debug). */
    get subscribers() {
      return count;
    },
    /** Whether the interval is currently running (tests/debug). */
    get running() {
      return timer !== null;
    },
  };
}

export type Clock = ReturnType<typeof createClock>;
