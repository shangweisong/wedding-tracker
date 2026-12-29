// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { useUnsavedGuard } from "./useUnsavedGuard.js";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const closingIsBlocked = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

describe("useUnsavedGuard", () => {
  it("asks only about the form being left, and only while it has unsaved edits", () => {
    const confirm = vi.fn(() => false);
    window.confirm = confirm;
    const { reportUnsaved, canLeave } = renderHook(() => useUnsavedGuard()).result.current;
    expect(canLeave("page")).toBe(true);
    expect(closingIsBlocked()).toBe(false);

    reportUnsaved("page", true);
    expect(canLeave("setup")).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(canLeave("page")).toBe(false);
    expect(closingIsBlocked()).toBe(true);

    confirm.mockReturnValue(true);
    expect(canLeave("page")).toBe(true);
    expect(closingIsBlocked()).toBe(false);
  });
});
