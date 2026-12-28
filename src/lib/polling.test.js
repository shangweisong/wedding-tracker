import { describe, it, expect, vi, afterEach } from "vitest";
import { createVisibilityPoller, mergePolledGuests } from "./polling.js";

function makeMockDocument(initiallyHidden = false) {
  const listeners = new Map();
  return {
    hidden: initiallyHidden,
    addEventListener(type, fn) {
      listeners.set(type, [...(listeners.get(type) || []), fn]);
    },
    removeEventListener(type, fn) {
      listeners.set(type, (listeners.get(type) || []).filter((f) => f !== fn));
    },
    setHidden(next) {
      this.hidden = next;
      for (const fn of listeners.get("visibilitychange") || []) fn();
    },
    listenerCount(type) {
      return (listeners.get(type) || []).length;
    },
  };
}

describe("createVisibilityPoller", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("invokes callback on interval while document is visible and pauses when hidden", () => {
    vi.useFakeTimers();
    const doc = makeMockDocument(false);
    const cb = vi.fn();

    const stop = createVisibilityPoller(cb, 5000, doc);
    vi.advanceTimersByTime(10_000);
    expect(cb).toHaveBeenCalledTimes(2);

    doc.setHidden(true);
    vi.advanceTimersByTime(15_000);
    expect(cb).toHaveBeenCalledTimes(2);

    stop();
  });

  it("refetches immediately when the document becomes visible again", () => {
    vi.useFakeTimers();
    const doc = makeMockDocument(true);
    const cb = vi.fn();

    const stop = createVisibilityPoller(cb, 5000, doc);
    vi.advanceTimersByTime(10_000);
    expect(cb).toHaveBeenCalledTimes(0);

    doc.setHidden(false);
    expect(cb).toHaveBeenCalledTimes(1);

    stop();
    expect(doc.listenerCount("visibilitychange")).toBe(0);
  });

  it("stops polling and cleans up listeners after unsubscribe", () => {
    vi.useFakeTimers();
    const doc = makeMockDocument(false);
    const cb = vi.fn();

    const stop = createVisibilityPoller(cb, 5000, doc);
    stop();
    vi.advanceTimersByTime(10_000);
    doc.setHidden(true);
    doc.setHidden(false);
    expect(cb).toHaveBeenCalledTimes(0);
  });
});

describe("mergePolledGuests", () => {
  it("returns the exact previous array reference when incoming rows are unchanged", () => {
    const prev = [
      { id: "1", name: "Alice", checked_in: false, angbao_amount: 0 },
      { id: "2", name: "Bob", checked_in: true, angbao_amount: 100 },
    ];
    const incoming = [
      { id: "1", name: "Alice", checked_in: false, angbao_amount: 0 },
      { id: "2", name: "Bob", checked_in: true, angbao_amount: 100 },
    ];
    const merged = mergePolledGuests(prev, incoming, new Set(), null);
    expect(merged).toBe(prev);
  });

  it("returns a new array when any guest field or row count changes", () => {
    const prev = [{ id: "1", name: "Alice", checked_in: false }];
    const incoming = [{ id: "1", name: "Alice", checked_in: true }];
    const merged = mergePolledGuests(prev, incoming, new Set(), null);
    expect(merged).not.toBe(prev);
    expect(merged[0].checked_in).toBe(true);
  });

  it("preserves local copies for pendingIds and editingId without triggering a re-render if unchanged", () => {
    const prev = [
      { id: "1", name: "Alice", checked_in: true, angbao_amount: 200 },
      { id: "2", name: "Bob", checked_in: false, angbao_amount: 50 },
    ];
    // Server still has stale values for id 1 (pending write) and id 2 (focused input)
    const incoming = [
      { id: "1", name: "Alice", checked_in: false, angbao_amount: 0 },
      { id: "2", name: "Bob", checked_in: false, angbao_amount: 0 },
    ];
    const merged = mergePolledGuests(prev, incoming, new Set(["1"]), "2");
    expect(merged).toBe(prev);
    expect(merged[0].checked_in).toBe(true);
    expect(merged[1].angbao_amount).toBe(50);
  });
});
