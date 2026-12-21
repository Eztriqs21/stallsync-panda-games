export class BusyError extends Error {
  readonly code = "BUSY";
  constructor(message = "Another request is already being processed. Retry shortly.") {
    super(message);
    this.name = "BusyError";
  }
}

interface Waiter {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Tiny in-process keyed mutex with timeout. Serialises webhook processing per
 * stall/transaction key; paired with DB constraints + PG advisory locks so
 * correctness never depends on a single process.
 */
export class KeyedLock {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly waiters = new Map<string, Waiter[]>();

  /** Acquire a lock key. Rejects with BusyError after `timeoutMs`. */
  async acquire(key: string, timeoutMs = 2500): Promise<() => void> {
    const previous = this.tails.get(key);
    if (!previous) {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      this.tails.set(key, gate);
      return () => this.release(key, release);
    }

    return new Promise<() => void>((resolve, reject) => {
      let settled = false;
      const waiter: Waiter = {
        resolve: () => {
          if (settled) return;
          settled = true;
          clearTimeout(waiter.timer);
          let releaseSelf!: () => void;
          const gate = new Promise<void>((r) => {
            releaseSelf = r;
          });
          this.tails.set(key, gate);
          resolve(() => this.release(key, releaseSelf));
        },
        reject,
        timer: setTimeout(() => {
          if (settled) return;
          settled = true;
          const list = this.waiters.get(key);
          if (list) {
            const index = list.indexOf(waiter);
            if (index >= 0) list.splice(index, 1);
            if (list.length === 0) this.waiters.delete(key);
          }
          reject(new BusyError());
        }, timeoutMs),
      };
      const list = this.waiters.get(key) ?? [];
      list.push(waiter);
      this.waiters.set(key, list);
    });
  }

  private release(key: string, release: () => void): void {
    const queue = this.waiters.get(key);
    const next = queue?.shift();
    if (queue && queue.length === 0) this.waiters.delete(key);
    if (next) {
      next.resolve();
    } else {
      this.tails.delete(key);
      release();
    }
  }

  async runExclusive<T>(key: string, fn: () => Promise<T>, timeoutMs = 2500): Promise<T> {
    const release = await this.acquire(key, timeoutMs);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  isLocked(key: string): boolean {
    return this.tails.has(key);
  }

  /** Test helper: clears all held locks and rejects pending waiters. */
  reset(): void {
    for (const queue of this.waiters.values()) {
      for (const waiter of queue) {
        clearTimeout(waiter.timer);
        waiter.reject(new BusyError("Lock registry reset"));
      }
    }
    this.waiters.clear();
    this.tails.clear();
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __stallsyncLock: KeyedLock | undefined;
}

export function getKeyedLock(): KeyedLock {
  if (!globalThis.__stallsyncLock) globalThis.__stallsyncLock = new KeyedLock();
  return globalThis.__stallsyncLock;
}

/** In-memory cache of ACTIVE UTRs (fast-path duplicate rejection; DB is authoritative). */
export class UtrCache {
  private readonly entries = new Map<string, number>();
  constructor(private readonly ttlMs = 10 * 60 * 1000, private readonly maxSize = 5000) {}

  private key(stallId: string, utr: string): string {
    return `${stallId}:${utr}`;
  }

  has(stallId: string, utr: string, now = Date.now()): boolean {
    const k = this.key(stallId, utr);
    const expiry = this.entries.get(k);
    if (!expiry) return false;
    if (expiry <= now) {
      this.entries.delete(k);
      return false;
    }
    return true;
  }

  add(stallId: string, utr: string, now = Date.now()): void {
    if (this.entries.size >= this.maxSize) {
      const oldest = this.entries.keys().next().value;
      if (oldest) this.entries.delete(oldest);
    }
    this.entries.set(this.key(stallId, utr), now + this.ttlMs);
  }

  delete(stallId: string, utr: string): void {
    this.entries.delete(this.key(stallId, utr));
  }

  clear(): void {
    this.entries.clear();
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __stallsyncUtrCache: UtrCache | undefined;
}

export function getUtrCache(): UtrCache {
  if (!globalThis.__stallsyncUtrCache) globalThis.__stallsyncUtrCache = new UtrCache();
  return globalThis.__stallsyncUtrCache;
}
