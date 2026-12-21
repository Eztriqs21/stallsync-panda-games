import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BusyError, KeyedLock, UtrCache } from "@/lib/lock";

describe("KeyedLock", () => {
  let lock: KeyedLock;
  beforeEach(() => {
    lock = new KeyedLock();
  });
  afterEach(() => lock.reset());

  it("serialises work on the same key in FIFO order", async () => {
    const order: string[] = [];
    const p1 = lock.runExclusive("a", async () => {
      order.push("start-1");
      await new Promise((r) => setTimeout(r, 25));
      order.push("end-1");
      return 1;
    });
    const p2 = lock.runExclusive("a", async () => {
      order.push("start-2");
      order.push("end-2");
      return 2;
    });
    const p3 = lock.runExclusive("a", async () => {
      order.push("start-3");
      return 3;
    });
    expect(await Promise.all([p1, p2, p3])).toEqual([1, 2, 3]);
    expect(order).toEqual(["start-1", "end-1", "start-2", "end-2", "start-3"]);
  });

  it("does not block work on different keys", async () => {
    const releaseA = await lock.acquire("a", 500);
    const b = await lock.runExclusive("b", async () => "ok", 100);
    expect(b).toBe("ok");
    releaseA();
  });

  it("rejects with retryable BusyError when lock cannot be acquired in time", async () => {
    const release = await lock.acquire("hot-key", 500);
    await expect(lock.acquire("hot-key", 20)).rejects.toBeInstanceOf(BusyError);
    await expect(lock.acquire("hot-key", 20)).rejects.toMatchObject({ code: "BUSY" });
    release();
    // After release, the key is free again.
    await expect(lock.runExclusive("hot-key", async () => "free", 20)).resolves.toBe("free");
  });

  it("releases the lock when the callback throws", async () => {
    await expect(
      lock.runExclusive("k", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(lock.isLocked("k")).toBe(false);
    expect(await lock.runExclusive("k", async () => "next")).toBe("next");
  });
});

describe("UtrCache", () => {
  it("stores, expires and deletes UTR entries per stall", () => {
    const cache = new UtrCache(1000);
    cache.add("s1", "001234567890", 100);
    cache.add("s2", "001234567890", 100);
    expect(cache.has("s1", "001234567890", 200)).toBe(true);
    expect(cache.has("s2", "001234567890", 200)).toBe(true);
    cache.delete("s1", "001234567890");
    expect(cache.has("s1", "001234567890", 200)).toBe(false);
    expect(cache.has("s2", "001234567890", 200)).toBe(true);
    expect(cache.has("s2", "001234567890", 1200)).toBe(false);
  });
});
