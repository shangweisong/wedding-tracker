// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RsvpTab from "./RsvpTab.jsx";

afterEach(cleanup);

const guest = (id, name, over = {}) => ({ id, name, rsvp_status: "confirmed", primary_guest_id: null, ...over });
const guests = [
  guest("b", "Ben"),
  guest("z", "Zoe", { primary_guest_id: "a" }),
  guest("a", "Amy"),
  guest("c", "Carl", { primary_guest_id: "a", rsvp_status: "declined" }),
];
const rows = (container) => [...container.querySelectorAll(".rsvp-row")].map((row) =>
  (row.classList.contains("rsvp-row-additional") ? "> " : "") + row.querySelector(".rsvp-guest-name").textContent);

describe("RsvpTab guest list", () => {
  it("shows additional guests indented under their main guest", () => {
    const { container } = render(<RsvpTab guests={guests} />);
    expect(rows(container)).toEqual(["Amy", "> Carl", "> Zoe", "Ben"]);
  });

  it("filters exactly, and doesn't indent when the main guest is hidden", () => {
    const { container } = render(<RsvpTab guests={guests} />);
    fireEvent.click(screen.getByRole("button", { name: "Declined" }));
    expect(rows(container)).toEqual(["Carl"]);
    expect(screen.getByText(/additional guest of Amy/)).toBeTruthy();
  });
});

describe("Invitations sent", () => {
  it("ticks self-registered guests and says why", () => {
    const people = [guest("s", "Sue", { self_registered: true }), guest("i", "Ian")];
    render(<RsvpTab guests={people} onMarkInvitationsSent={() => {}} />);
    expect(screen.getByText("1 of 2 guests")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Invitations sent/ }));
    const sue = screen.getByRole("checkbox", { name: /^Sue/ });
    expect(sue.checked && sue.disabled).toBe(true);
    expect(screen.getByText("Self-registered")).toBeTruthy();
    const ian = screen.getByRole("checkbox", { name: "Ian" });
    expect(ian.checked || ian.disabled).toBe(false);
  });
});

describe("meal choice", () => {
  it("offers the couple's meals, plus one a guest already has", () => {
    render(<RsvpTab guests={[guest("a", "Amy", { meal_choice: "Normal" })]} wedding={{ meal_options: "Chicken, Fish" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const select = screen.getByRole("option", { name: "Chicken" }).closest("select");
    expect([...select.options].map((o) => o.value)).toEqual(["", "Chicken", "Fish", "Normal"]);
    expect(select.value).toBe("Normal");
  });
});
