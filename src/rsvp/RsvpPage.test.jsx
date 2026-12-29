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

describe("additional guest limits", () => {
  const saved = ["Ann", "Bob", "Cal"];
  const open = async (plus_one_limits, relationship_group) => {
    rpcMock.mockReset();
    rpcMock.mockImplementation((fn) => Promise.resolve(
      fn === "get_wedding_config" ? [{ bride_name: "B", groom_name: "G", plus_one_limits }]
        : fn === "get_guest_by_rsvp_token"
          ? [{ name: "Alice", email: "a@example.com", rsvp_status: "confirmed", relationship_group, plus_one_names: saved }]
          : null));
    const { container } = renderRsvp();
    await waitFor(() => expect(container.querySelector(".rsvp-submit")).toBeTruthy());
    return container;
  };
  const submit = async (container) => {
    fireEvent.click(container.querySelector(".rsvp-submit"));
    await waitFor(() => expect(rpcMock.mock.calls.some(([fn]) => fn === "submit_rsvp")).toBe(true));
    return rpcMock.mock.calls.find(([fn]) => fn === "submit_rsvp")[1].p_plus_one_names;
  };

  it("offers and sends no more than the group's limit", async () => {
    const container = await open({ family: 2 }, "family");
    await waitFor(() => expect(screen.getByDisplayValue("Bob")).toBeTruthy());
    expect(screen.queryByDisplayValue("Cal")).toBeNull();
    const count = [...container.querySelectorAll("select")].find((s) => s.value === "2");
    expect(count.options.length).toBe(3);
    expect(await submit(container)).toEqual(["Ann", "Bob"]);
  });

  it("lets colleagues bring guests once the couple allows it, and not before", async () => {
    expect(await submit(await open({ colleagues: 3 }, "colleagues"))).toEqual(saved);
    cleanup();
    expect(await submit(await open({}, "colleagues"))).toEqual([]);
  });
});

describe("meal options and speech question", () => {
  const open = async (config, guest) => {
    rpcMock.mockReset();
    rpcMock.mockImplementation((fn) => Promise.resolve(
      fn === "get_wedding_config" ? [{ bride_name: "B", groom_name: "G", ...config }]
        : fn === "get_guest_by_rsvp_token"
          ? [{ name: "Alice", email: "a@example.com", rsvp_status: "confirmed", plus_one_names: [], ...guest }]
          : null));
    const { container } = renderRsvp();
    await waitFor(() => expect(container.querySelector(".meal-opt")).toBeTruthy());
    return container;
  };
  const meals = (container) => [...container.querySelectorAll(".meal-opt")].map((m) => m.textContent.trim());
  const submit = async (container) => {
    fireEvent.click(container.querySelector(".rsvp-submit"));
    await waitFor(() => expect(rpcMock.mock.calls.some(([fn]) => fn === "submit_rsvp")).toBe(true));
    return rpcMock.mock.calls.find(([fn]) => fn === "submit_rsvp")[1];
  };

  it("offers the couple's meals as accessible radio buttons and sends the one chosen", async () => {
    const container = await open({ meal_options: "Chicken, Fish" }, {});
    await waitFor(() => expect(meals(container)).toEqual(["Chicken", "Fish"]));
    const fishRadio = screen.getByRole("radio", { name: "Fish" });
    expect(fishRadio.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(fishRadio);
    expect(fishRadio.getAttribute("aria-checked")).toBe("true");
    expect((await submit(container)).p_meal_choice).toBe("Fish");
  });

  it("asks only the chosen groups about a speech and keeps other saved answers", async () => {
    const config = { speech_groups: ["family"] };
    const colleague = await open(config, { relationship_group: "colleagues", wants_to_speak: "yes" });
    await waitFor(() => expect(screen.queryByText(/speech/i)).toBeNull());
    expect((await submit(colleague)).p_wants_to_speak).toBeNull();
    cleanup();
    const family = await open(config, { relationship_group: "family", wants_to_speak: "yes" });
    expect(screen.getByText(/speech/i)).toBeTruthy();
    expect((await submit(family)).p_wants_to_speak).toBe("yes");
  });
});

describe("errors shown where the problem is", () => {
  const EVENTS = [{ id: "rom", name: "ROM", audience_groups: [] }, { id: "lunch", name: "Lunch", audience_groups: [] }];
  const answers = (over = {}) => (fn) => {
    const value = {
      get_wedding_config: [{ bride_name: "A", groom_name: "B", rsvp_locked: false, enable_smart_rsvp: true }],
      get_guest_by_rsvp_token: [{ name: "Cai", email: "", rsvp_status: "pending", invited_events: EVENTS, event_responses: [] }],
      ...over,
    }[fn];
    return value instanceof Error ? Promise.reject(value) : Promise.resolve(value ?? []);
  };
  const open = async (over) => {
    rpcMock.mockReset();
    rpcMock.mockImplementation(answers(over));
    renderRsvp();
    await waitFor(() => expect(screen.getByDisplayValue("Cai")).toBeTruthy());
  };
  const confirm = () => fireEvent.click(document.querySelector(".rsvp-submit"));
  const card = (name) => [...document.querySelectorAll(".rsvp-event-card")].find((c) => c.textContent.includes(name));
  const yes = (el) => fireEvent.click(el.querySelector("button"));

  it("walks through attending, the first unanswered event, then the email", async () => {
    await open();
    confirm();
    const attending = document.querySelector(".attend-btns").closest(".rsvp-field");
    expect(attending.contains(screen.getByRole("alert"))).toBe(true);
    expect(attending.contains(document.activeElement)).toBe(true);

    yes(attending);
    expect(screen.queryByRole("alert")).toBeNull();
    yes(card("ROM"));
    confirm();
    expect(card("Lunch").contains(screen.getByRole("alert"))).toBe(true);

    yes(card("Lunch"));
    confirm();
    expect(document.activeElement.type).toBe("email");
    expect(rpcMock).not.toHaveBeenCalledWith("submit_rsvp_events", expect.anything());
  });

  it("points out a mistyped email when declining, but doesn't require one", async () => {
    await open();
    fireEvent.click(document.querySelector(".attend-btn.no"));
    const email = document.querySelector('input[type="email"]');
    fireEvent.change(email, { target: { value: "cai@" } });
    confirm();
    expect(screen.getByRole("alert").textContent).toMatch(/valid email/i);
    fireEvent.change(email, { target: { value: "" } });
    confirm();
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("submit_rsvp_events", expect.anything()));
  });

  it("shows a failed send beside the button", async () => {
    await open({ submit_rsvp_events: new Error("Failed to fetch") });
    fireEvent.click(document.querySelector(".attend-btn.no"));
    confirm();
    const alert = await screen.findByRole("alert");
    expect(document.querySelector(".rsvp-submit-wrap").contains(alert)).toBe(true);
  });

  it("says a name search failed, and retries it", async () => {
    rpcMock.mockReset();
    rpcMock.mockImplementation(answers({ find_guest_by_name: new Error("Failed to fetch") }));
    renderRsvp("/rsvp");
    fireEvent.change(await screen.findByPlaceholderText(/name/i), { target: { value: "Cai" } });
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText(/No match found/)).toBeNull();
    rpcMock.mockImplementation(answers({ find_guest_by_name: [{ id: "1", name: "Cai Tan" }] }));
    fireEvent.click(retry);
    expect(await screen.findByText("Cai Tan")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
