// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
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

describe("guest details", () => {
  it("leaves email, dietary notes, relationship, and additional-guest count out of the preview row but keeps them under Edit", () => {
    const { container } = render(
      <RsvpTab
        guests={[
          guest("a", "Amy", {
            party: "bride",
            relationship_group: "friends",
            friend_subgroup: "uni",
            dietary_notes: "No nuts",
            email: "amy@example.com",
          }),
          guest("z", "Zoe", { primary_guest_id: "a" }),
        ]}
      />
    );
    expect(screen.getByText("bride side")).toBeTruthy();
    expect(container.querySelector(".rsvp-list").textContent).not.toContain("No nuts");
    expect(screen.queryByText(/friend \(uni\)/i)).toBeNull();
    expect(screen.queryByText(/\+1 guest/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    expect(screen.getByLabelText("Email").value).toBe("amy@example.com");
    expect(screen.getByLabelText("Dietary Notes").value).toBe("No nuts");
    expect(screen.getByLabelText("Relationship").value).toBe("friends");
  });

  it("keeps per-event dietary notes editable under Edit but out of the row", () => {
    const onSetEventResponse = vi.fn();
    const amy = guest("a", "Amy", { dietary_notes: "No nuts" });
    const { container } = render(
      <RsvpTab
        guests={[amy]}
        enableSmartRsvp
        events={[{ id: "lunch", name: "Lunch", is_active: true, requires_meal: true }]}
        primaryMealEventId="lunch"
        onSetEventResponse={onSetEventResponse}
      />
    );
    expect(container.querySelector(".rsvp-list").textContent).not.toContain("No nuts");
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const notes = screen.getByLabelText("Lunch dietary notes");
    expect(notes.value).toBe("No nuts");
    fireEvent.blur(notes, { target: { value: "Halal" } });
    expect(onSetEventResponse).toHaveBeenCalledWith(amy, "lunch", { dietary_notes: "Halal" });
  });
});

describe("dietary restrictions", () => {
  const section = () => screen.queryByRole("button", { name: /Dietary restrictions/ });

  it("lists only guests who stated one", () => {
    render(<RsvpTab guests={[
      guest("a", "Amy", { dietary_notes: "No nuts" }),
      guest("b", "Ben", { dietary_notes: "NIL" }),
      guest("c", "Cat", { dietary_notes: "Halal", rsvp_status: "pending" }),
    ]} />);
    expect(section().textContent).toContain("2 guests");
    fireEvent.click(section()); // starts closed
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["AmyNo nuts", "Cat (not confirmed)Halal"]);
    fireEvent.click(section());
    expect(screen.queryAllByRole("listitem")).toEqual([]);
  });

  it("is hidden when nobody stated one", () => {
    render(<RsvpTab guests={[guest("b", "Ben", { dietary_notes: "N/A" })]} />);
    expect(section()).toBeNull();
  });
});

describe("row buttons", () => {
  it("keeps Link, QR and Delete under More, one row at a time", () => {
    const onDelete = vi.fn();
    const people = [guest("a", "Amy", { rsvp_token: "t1" }), guest("b", "Ben", { rsvp_token: "t2" })];
    const { container } = render(<RsvpTab guests={people} onDelete={onDelete} />);
    const labels = () => [...container.querySelectorAll(".rsvp-row")]
      .map((row) => [...row.querySelectorAll(".rsvp-row-actions button")].map((b) => b.textContent.replace(/[^A-Za-z]/g, "")).join(" "));
    expect(labels()).toEqual(["Invite Edit More", "Invite Edit More"]);
    fireEvent.click(screen.getByRole("button", { name: "More for Amy" }));
    expect(labels()).toEqual(["Invite Edit Less Link QR Delete", "Invite Edit More"]);
    fireEvent.click(screen.getByRole("button", { name: "More for Ben" }));
    expect(labels()).toEqual(["Invite Edit More", "Invite Edit Less Link QR Delete"]);
    fireEvent.click(screen.getByTitle("Delete guest"));
    expect(onDelete).toHaveBeenCalledWith(people[1]);
  });
});
