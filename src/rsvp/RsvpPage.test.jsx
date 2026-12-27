// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LocaleProvider } from "../i18n/index.jsx";

const rpcMock = vi.fn();

vi.mock("../lib/supabase.js", () => ({
  isDemoMode: false,
  sb: {
    rpc: (...args) => rpcMock(...args),
  },
}));

import RsvpPage from "./RsvpPage.jsx";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderRsvp(route = "/rsvp?token=tok-123") {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <LocaleProvider>
        <RsvpPage />
      </LocaleProvider>
    </MemoryRouter>
  );
}

describe("RsvpPage", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("renders closed notice instead of the form when RSVP deadline is locked", async () => {
    rpcMock.mockImplementation((fn) => {
      if (fn === "get_wedding_config") {
        return Promise.resolve([{
          bride_name: "Siew Yong",
          groom_name: "Wei Ming",
          rsvp_deadline: "2026-01-01",
          lock_rsvp_after_deadline: true,
          rsvp_locked: true,
        }]);
      }
      if (fn === "get_guest_by_rsvp_token") {
        return Promise.resolve([{ name: "Alice Tan", rsvp_status: "pending" }]);
      }
      return Promise.resolve([]);
    });

    renderRsvp();

    await waitFor(() => {
      expect(screen.getByText(/RSVP is now closed/i)).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: /send rsvp|submit/i })).toBeNull();
  });

  it("hydrates from token, validates email when attending, and submits successfully", async () => {
    rpcMock.mockImplementation((fn) => {
      if (fn === "get_wedding_config") {
        return Promise.resolve([{
          bride_name: "Siew Yong",
          groom_name: "Wei Ming",
          wedding_date: "2026-12-12",
          venue_name: "Grand Ballroom",
          rsvp_locked: false,
        }]);
      }
      if (fn === "get_guest_by_rsvp_token") {
        return Promise.resolve([{
          name: "Alice Tan",
          email: "",
          rsvp_status: "pending",
          invited_events: [],
        }]);
      }
      if (fn === "submit_rsvp") {
        return Promise.resolve({ ok: true });
      }
      return Promise.resolve([]);
    });

    renderRsvp();

    await waitFor(() => {
      expect(screen.getByDisplayValue("Alice Tan")).toBeTruthy();
    });

    // Choose attending = Yes without email -> validation error
    fireEvent.click(screen.getByRole("button", { name: /Yes, I'll be there/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm My RSVP/i }));

    await waitFor(() => {
      expect(screen.getByText(/valid email/i)).toBeTruthy();
    });
    expect(rpcMock).not.toHaveBeenCalledWith("submit_rsvp", expect.anything());

    // Fill valid email -> submits and shows ConfirmationView
    fireEvent.change(screen.getByPlaceholderText(/send your confirmation/i), { target: { value: "alice@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirm My RSVP/i }));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        "submit_rsvp",
        expect.objectContaining({
          p_token: "tok-123",
          p_status: "confirmed",
          p_email: "alice@example.com",
        })
      );
    });
    await waitFor(() => {
      expect(screen.getByText("Alice Tan")).toBeTruthy();
      expect(screen.getByText(/add to calendar/i)).toBeTruthy();
    });
  });

  it("allows declining without requiring email in smart RSVP mode", async () => {
    rpcMock.mockImplementation((fn) => {
      if (fn === "get_wedding_config") {
        return Promise.resolve([{ bride_name: "A", groom_name: "B", rsvp_locked: false }]);
      }
      if (fn === "get_guest_by_rsvp_token") {
        return Promise.resolve([{
          name: "Bob Lim",
          email: "",
          rsvp_status: "pending",
          invited_events: [{ id: "ev1", name: "Dinner", requires_meal: true }],
        }]);
      }
      if (fn === "submit_rsvp_events") {
        return Promise.resolve({ ok: true });
      }
      return Promise.resolve([]);
    });

    renderRsvp();

    await waitFor(() => {
      expect(screen.getByDisplayValue("Bob Lim")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Sorry, I can't make it/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm My RSVP/i }));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        "submit_rsvp_events",
        expect.objectContaining({
          p_token: "tok-123",
          p_event_responses: [expect.objectContaining({ event_id: "ev1", status: "declined" })],
        })
      );
    });
  });

  describe("changing how the guest knows the couple", () => {
    const ROM = { id: "rom", name: "ROM", start_time: "11:00", audience_groups: ["family"] };
    const LUNCH = { id: "lunch", name: "Lunch", start_time: "12:00", audience_groups: [] };
    const answer = (n) => fireEvent.click(screen.getAllByRole("button", { name: /Yes, I'll be there/i })[n]);
    const relationship = () => screen.getByRole("option", { name: /colleague/i }).closest("select");
    const pressed = () => document.querySelectorAll(".rsvp-yn-btn.active").length;

    const open = async (guest) => {
      rpcMock.mockImplementation((fn) => Promise.resolve({
        get_wedding_config: [{
          bride_name: "A", groom_name: "B", wedding_date: "2027-12-12", wedding_timezone: "Asia/Singapore",
          ceremony_time: "11:00", dinner_time: "12:00", rsvp_locked: false, enable_smart_rsvp: true,
        }],
        get_guest_by_rsvp_token: [{
          name: "Cai", email: "c@example.com", rsvp_status: "confirmed", invited_events: [ROM, LUNCH], event_responses: [], ...guest,
        }],
      }[fn] ?? []));
      renderRsvp();
      await waitFor(() => expect(screen.getByDisplayValue("Cai")).toBeTruthy());
    };

    it("clears the event answers so they are asked again", async () => {
      await open({ relationship_group: "family" });
      answer(1); answer(2);
      expect(pressed()).toBe(2);
      fireEvent.change(relationship(), { target: { value: "colleagues" } });
      expect(pressed()).toBe(0);
      fireEvent.change(relationship(), { target: { value: "family" } });
      expect(pressed()).toBe(0);
    });

    it("keeps answers given before a relationship was first chosen", async () => {
      await open({ relationship_group: "" });
      answer(1);
      fireEvent.change(relationship(), { target: { value: "family" } });
      expect(pressed()).toBe(1);
    });

    it("leaves a saved answer to an event no longer shown out of the calendar links", async () => {
      await open({
        relationship_group: "colleagues",
        event_responses: ["rom", "lunch"].map((event_id) => ({ event_id, is_primary: true, status: "confirmed" })),
      });
      fireEvent.click(screen.getByRole("button", { name: /Confirm My RSVP/i }));
      const google = await screen.findByRole("link", { name: /google/i });
      expect(new URL(google.href).searchParams.get("dates")).toMatch(/^20271212T040000Z/);
      expect(screen.getByRole("link", { name: /apple/i }).getAttribute("href")).toBe("/api/calendar?events=lunch");
    });
  });
});
