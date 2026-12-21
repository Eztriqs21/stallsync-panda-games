export interface StallEvent {
  type: "transaction" | "log" | "config" | "ping";
  at: string;
  [key: string]: unknown;
}

type Subscriber = (event: StallEvent) => void;

class StallHub {
  private readonly subscribers = new Map<string, Set<Subscriber>>();

  subscribe(stallId: string, fn: Subscriber): () => void {
    let set = this.subscribers.get(stallId);
    if (!set) {
      set = new Set();
      this.subscribers.set(stallId, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
      if (set && set.size === 0) this.subscribers.delete(stallId);
    };
  }

  publish(stallId: string, event: StallEvent): void {
    const set = this.subscribers.get(stallId);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(event);
      } catch {
        // A broken SSE client must never break transaction processing.
      }
    }
  }

  subscriberCount(stallId: string): number {
    return this.subscribers.get(stallId)?.size ?? 0;
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __stallsyncHub: StallHub | undefined;
}

export function getStallHub(): StallHub {
  if (!globalThis.__stallsyncHub) globalThis.__stallsyncHub = new StallHub();
  return globalThis.__stallsyncHub;
}

export function publishStallEvent(stallId: string, type: StallEvent["type"], data: Record<string, unknown> = {}): void {
  getStallHub().publish(stallId, { type, at: new Date().toISOString(), ...data });
}
