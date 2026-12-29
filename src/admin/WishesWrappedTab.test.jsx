// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import WishesWrappedTab from "./WishesWrappedTab.jsx";

const SAMPLE_GUESTS = [
  {
    id: "g1",
    name: "Alice Tan",
    party: "bride",
    relationship_group: "friends",
    friend_subgroup: "university",
    rsvp_status: "confirmed",
    rsvp_at: "2026-04-01T10:00:00Z",
    rsvp_message: "Wishing you both endless happiness, laughter, and love forever! ❤️🎉",
  },
  {
    id: "g2",
    name: "Bob Lim",
    party: "groom",
    relationship_group: "colleagues",
    rsvp_status: "confirmed",
    rsvp_at: "2026-05-01T10:00:00Z",
    rsvp_message: "Congrats to the happy couple!! So excited for dinner!",
  },
  {
    id: "g3",
    name: "Charlie Silent",
    party: "bride",
    relationship_group: "friends",
    rsvp_status: "confirmed",
    rsvp_message: "",
  },
  {
    id: "g4",
    name: "Dana Afar",
    party: "groom",
    relationship_group: "friends",
    rsvp_status: "declined",
    rsvp_message: "So sorry to miss it, sending love from Tokyo!",
  },
];

const WEDDING = { bride_name: "Siew Yong", groom_name: "Wei Ming", wedding_date: "2026-12-12" };

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("WishesWrappedTab", () => {
  it("shows empty state when no confirmed guests left a wish", () => {
    render(<WishesWrappedTab guests={[SAMPLE_GUESTS[2]]} wedding={WEDDING} />);
    expect(screen.getByText(/No messages yet/i)).toBeTruthy();
  });

  it("generates wrapped curation dashboard and syncs pin/hide/declined edits to localStorage", () => {
    render(<WishesWrappedTab guests={SAMPLE_GUESTS} wedding={WEDDING} />);

    // Opt-in declined toggle is available because Dana Afar sent a wish
    expect(screen.getByText(/Include 1 wish from guests who couldn't attend/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Generate Wrapped/i }));

    // Award previews, Hall of Silence, and All Messages list should appear
    expect(screen.getByText(/Award Winners/i)).toBeTruthy();
    expect(screen.getAllByText(/Hall of Silence/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/All Messages/i)).toBeTruthy();

    let session = JSON.parse(localStorage.getItem("wishesWrappedSession"));
    expect(session.wrapped.totalWishes).toBe(2);
    expect(session.wrapped.pinnedWishes).toHaveLength(0);

    // Pin Alice Tan's wish
    const pinButtons = screen.getAllByRole("button", { name: /☆ Pin/i });
    fireEvent.click(pinButtons[0]);

    session = JSON.parse(localStorage.getItem("wishesWrappedSession"));
    expect(session.wrapped.pinnedWishes).toHaveLength(1);
    expect(session.enabledSlides).toContain("spotlight");

    // Hide Bob Lim's message
    const hideButtons = screen.getAllByRole("button", { name: /^Hide$/i });
    fireEvent.click(hideButtons[1]);

    session = JSON.parse(localStorage.getItem("wishesWrappedSession"));
    expect(session.wrapped.totalWishes).toBe(1);

    // Opt in declined guest wishes
    fireEvent.click(screen.getByLabelText(/Include 1 wish from guests/i));
    session = JSON.parse(localStorage.getItem("wishesWrappedSession"));
    expect(session.wrapped.totalWishes).toBe(2);
  });

  it("opens the presentation and keepsake as plain links, which blockers leave alone", () => {
    render(<WishesWrappedTab guests={SAMPLE_GUESTS} wedding={WEDDING} />);
    fireEvent.click(screen.getAllByRole("button", { name: /Generate Wrapped/ })[0]);
    for (const [name, href] of [[/Open Presentation/, "/wishes-wrapped"], [/Keepsake PDF/, "/wishes-keepsake"]]) {
      const link = screen.getByRole("link", { name });
      expect([link.getAttribute("href"), link.target]).toEqual([href, "_blank"]);
      link.addEventListener("click", (e) => e.preventDefault());
      localStorage.clear();
      fireEvent.click(link);
      expect(JSON.parse(localStorage.getItem("wishesWrappedSession")).wrapped.totalWishes).toBe(2);
    }
  });
});
