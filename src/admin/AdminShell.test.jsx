// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import WeddingTracker from "./AdminApp.jsx";

// The whole admin in demo mode (no Supabase settings in tests).
const open = (hash = "") => {
  window.location.hash = hash;
  return render(<MemoryRouter><WeddingTracker /></MemoryRouter>);
};
const tab = (name) => screen.getByRole("button", { name });
const activeTab = () => document.querySelector(".view-tab.active").textContent.trim();

beforeEach(() => { window.confirm = vi.fn(() => false); });
afterEach(() => { cleanup(); window.location.hash = ""; });

describe("admin tabs", () => {
  it("keeps the open tab in the address and returns to it", async () => {
    open();
    expect(activeTab()).toBe("RSVP");
    fireEvent.click(tab("Checklist"));
    expect(window.location.hash).toBe("#planning/checklist");
    cleanup();
    open("#dday/tables");
    expect(activeTab()).toBe("Tables");
  });

  it("doesn't announce a save when Budget is only opened", async () => {
    open("#planning/budget");
    await screen.findAllByText(/budget/i);
    await waitFor(() => expect(document.querySelector(".empty-text")).toBeNull());
    expect(screen.queryByText("Budget settings saved")).toBeNull();
  });
});

describe("unsaved edits", () => {
  it("asks before leaving the Wedding Page tab, and stays if told to", async () => {
    open("#planning/wedding-page");
    fireEvent.change(await screen.findByLabelText("Your story"), { target: { value: "Edited" } });
    fireEvent.click(tab("Checklist"));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Your story").value).toBe("Edited");
    fireEvent.click(tab(/D-Day/));
    expect(activeTab()).toBe("Wedding Page");
    window.confirm.mockReturnValue(true);
    fireEvent.click(tab("Checklist"));
    expect(activeTab()).toBe("Checklist");
  });

  it("asks before closing Wedding Setup, by any way out", async () => {
    open();
    fireEvent.click(tab("Wedding Setup"));
    const venue = await screen.findByLabelText("Venue name");
    fireEvent.change(venue, { target: { value: "Elsewhere" } });
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(document.querySelector(".setup-modal-overlay"));
    fireEvent.click(tab("Close"));
    expect(window.confirm).toHaveBeenCalledTimes(3);
    expect(venue.value).toBe("Elsewhere");
    window.confirm.mockReturnValue(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector(".setup-modal")).toBeNull();
  });
});

describe("D-Day guest list", () => {
  it("shows the editing buttons only while managing guests", () => {
    open("#dday/guests");
    const editing = () => [screen.queryByRole("button", { name: "Add Guest" }), screen.queryAllByRole("button", { name: /^Delete / }).length > 0];
    expect(editing()).toEqual([null, false]);
    expect(screen.getByLabelText("Search guests")).toBeTruthy();
    fireEvent.click(tab("Manage guests"));
    expect(editing().every(Boolean)).toBe(true);
    fireEvent.click(tab("Done"));
    expect(editing()).toEqual([null, false]);
  });

  it("keeps demo changes past the 5-second poll and a manual refresh", () => {
    vi.useFakeTimers();
    try {
      open("#dday/guests");
      fireEvent.click(tab("Undo check-in for Tan Wei Ming"));
      act(() => { vi.advanceTimersByTime(6000); });
      expect(tab("Check in Tan Wei Ming")).toBeTruthy();
      fireEvent.click(tab("Refresh"));
      expect(tab("Check in Tan Wei Ming")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("D-Day counts", () => {
  it("counts the guests it lists, not everyone invited", () => {
    open("#dday/guests");
    for (const name of [/^All/, /^Arrived/, /^Not arrived/, /Gave \(/]) {
      const filter = tab(name);
      fireEvent.click(filter);
      expect(filter.textContent).toContain(`(${document.querySelectorAll(".guest-card").length})`);
    }
  });
});

describe("dialogs", () => {
  it("keep Tab inside", () => {
    open();
    fireEvent.click(tab("Add Guest"));
    const save = [...document.querySelectorAll(".modal button")].at(-1);
    save.focus();
    fireEvent.keyDown(save, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByLabelText("Guest Name *"));
    fireEvent.keyDown(document.activeElement, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(save);
  });
});
