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
});
