// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import { computeWrapped } from "../admin/wishesWrapped.js";
import WishesWrappedPage from "./WishesWrappedPage.jsx";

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
    rsvp_message: "Congrats to the happy couple!! So excited to celebrate with you!",
  },
  {
    id: "g3",
    name: "Cara Ng",
    party: "bride",
    relationship_group: "family",
    rsvp_status: "confirmed",
    rsvp_at: "2026-05-15T10:00:00Z",
    rsvp_message: "So proud of you two, have the best wedding day ever!",
  },
];

function seedSession(overrides = {}) {
  const wrapped = computeWrapped(SAMPLE_GUESTS, { pinnedGuestIds: ["g1"] });
  const payload = {
    wrapped,
    wedding: { bride_name: "Siew Yong", groom_name: "Wei Ming", wedding_date: "2026-12-12" },
    theme: "elegant",
    speedMultiplier: 1,
    aiSummary: {
      headline: "Warm cheers from every corner",
      vibe: "Friends and family filled your guestbook with joyful energy.",
      themes: ["Joy", "Celebration"],
    },
    enabledSlides: ["crew", "aiSummary", "spotlight", "awards", "wall"],
    enabledAwards: ["firstToWish"],
    ...overrides,
  };
  localStorage.setItem("wishesWrappedSession", JSON.stringify(payload));
  return payload;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

describe("WishesWrappedPage", () => {
  it("renders no-data fallback when localStorage session is missing", () => {
    render(<WishesWrappedPage />);
    expect(screen.getByText("No data found")).toBeTruthy();
  });

  it("renders Wave 3 slides and supports keyboard shortcuts & clickable progress navigation", () => {
    seedSession();
    render(<WishesWrappedPage />);

    // Slide 1: Title
    expect(screen.getByText(/Wedding Wishes/i)).toBeTruthy();
    // 7 slides total: Title, Crew, AI Summary, Spotlight (g1), Award (firstToWish), Wall, Thanks
    expect(screen.getByText("1 / 7")).toBeTruthy();

    // ArrowRight advances to Slide 2 (Chattiest Crew)
    fireEvent.keyDown(window, { key: "ArrowRight" });
    act(() => { vi.advanceTimersByTime(160); });
    expect(screen.getByText("Chattiest Crew")).toBeTruthy();
    expect(screen.getByText("2 / 7")).toBeTruthy();

    // Number key '3' jumps directly to Slide 3 (AI Vibe Summary)
    fireEvent.keyDown(window, { key: "3" });
    act(() => { vi.advanceTimersByTime(160); });
    expect(screen.getByText("Warm cheers from every corner")).toBeTruthy();

    // Click progress segment #4 jumps to Guest Spotlight
    fireEvent.click(screen.getByLabelText("Slide 4 of 7"));
    act(() => { vi.advanceTimersByTime(160); });
    expect(screen.getByText("Guest Spotlight")).toBeTruthy();
    expect(screen.getByText(/— Alice Tan/)).toBeTruthy();

    // Click progress segment #6 jumps to Wall of Wishes
    fireEvent.click(screen.getByLabelText("Slide 6 of 7"));
    act(() => { vi.advanceTimersByTime(160); });
    expect(screen.getByText("Wall of Wishes")).toBeTruthy();

    // End jumps to final ThankYou slide, Home jumps back to 1
    fireEvent.keyDown(window, { key: "End" });
    act(() => { vi.advanceTimersByTime(160); });
    expect(screen.getByText("7 / 7")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Home" });
    act(() => { vi.advanceTimersByTime(160); });
    expect(screen.getByText("1 / 7")).toBeTruthy();
  });

  it("live-syncs updates when another tab writes wishesWrappedSession via storage event", () => {
    const initial = seedSession();
    render(<WishesWrappedPage />);
    expect(screen.getByText("1 / 7")).toBeTruthy();

    // Simulate admin tab disabling all optional slides and switching to midnight theme
    const updated = { ...initial, theme: "midnight", enabledSlides: [] };
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", {
        key: "wishesWrappedSession",
        newValue: JSON.stringify(updated),
      }));
    });

    // Only Title + ThankYou remain (2 slides)
    expect(screen.getByText("1 / 2")).toBeTruthy();
  });

  it("auto-hides controls after 3 seconds of inactivity and wakes on mousemove", () => {
    seedSession();
    const { container } = render(<WishesWrappedPage />);
    const controls = container.querySelector(".ww-controls");
    expect(controls.className).not.toContain("ww-hidden");

    act(() => { vi.advanceTimersByTime(3100); });
    expect(controls.className).toContain("ww-hidden");

    fireEvent.mouseMove(window);
    expect(controls.className).not.toContain("ww-hidden");
  });
});
