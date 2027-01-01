// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import WeddingTracker from "./AdminApp.jsx";
import RunsheetTab from "./RunsheetTab.jsx";

const phone = (on) => window.happyDOM.setViewport({ width: on ? 390 : 1280, height: 844 });
const open = (hash = "") => {
  window.location.hash = hash;
  return render(<MemoryRouter><WeddingTracker /></MemoryRouter>);
};
const button = (name) => screen.getByRole("button", { name });
const tabs = () => [...document.querySelectorAll(".view-tab")].map((b) => b.textContent.replace("▾", "").trim());

beforeEach(() => phone(true));
afterEach(() => { cleanup(); window.location.hash = ""; phone(false); vi.useRealTimers(); });

describe("on a phone", () => {
  it("keeps three tabs in view and the rest under More", () => {
    open();
    expect(tabs()).toEqual(["RSVP", "Seating Plan", "Checklist", "More"]);
    fireEvent.click(button(/^More/));
    fireEvent.click(button("Budget"));
    expect(window.location.hash).toBe("#planning/budget");
    expect(document.querySelector(".view-tab.active").textContent).toContain("Budget");
    expect(document.querySelector(".more-menu-list")).toBeNull();
  });

  it("puts the D-Day list actions in a menu, closed by Escape", () => {
    open("#dday/guests");
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    fireEvent.click(button("More actions"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    fireEvent.click(button("More actions"));
    fireEvent.click(button("Edit or remove guests"));
    expect(screen.getAllByRole("button", { name: /^Delete / }).length).toBeGreaterThan(0);
    fireEvent.click(button("Done"));
    expect(screen.queryByRole("button", { name: /^Delete / })).toBeNull();
  });

  it("opens the RSVP tab on the guest list, with totals one tap away", async () => {
    open();
    await screen.findByLabelText("Search guest names");
    expect(screen.queryByText("Total Invited")).toBeNull();
    fireEvent.click(button("Totals and notes"));
    expect(screen.getByText("Total Invited")).toBeTruthy();
    expect(screen.queryByLabelText("Search guest names")).toBeNull();
  });

  it("shows a checklist task in short, and opens it to edit", async () => {
    open("#planning/checklist");
    fireEvent.click((await screen.findAllByRole("button", { name: /^Book venue/ }))[0]);
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Book the ballroom" } });
    fireEvent.click(button("Done"));
    expect(button(/^Book the ballroom/)).toBeTruthy();
    fireEvent.click(button("Add task"));
    expect(screen.getByLabelText("Task").value).toBe("");
  });
});

describe("runsheet", () => {
  const wedding = {
    wedding_date: "2027-06-12",
    runsheet: [
      { id: "a", event: "Guest arrival", startTime: "18:00", durationMin: 60, involved: "Helpers", comments: "", timeText: "", durationText: "" },
      { id: "b", event: "March-in", startTime: "19:00", durationMin: 30, involved: "", comments: "", timeText: "", durationText: "" },
    ],
  };
  const show = (props) => render(<RunsheetTab wedding={wedding} onSave={vi.fn(async () => true)} showToast={vi.fn()} {...props} />);
  const events = () => [...document.querySelectorAll(".rs-card-event")].map((e) => e.textContent);

  it("opens to read on D-Day and marks what is on now", () => {
    vi.useFakeTimers({ now: new Date("2027-06-12T18:45:00") });
    show({ isDday: true });
    expect(within(document.querySelector(".is-now")).getByText("Guest arrival")).toBeTruthy();
    expect(within(document.querySelector(".is-next")).getByText("March-in")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Edit March-in/ })).toBeNull();
    fireEvent.click(button("Edit runsheet"));
    expect(button("Edit March-in")).toBeTruthy();
  });

  it("never offers editing to a helper", () => {
    show({ isDday: true, isReadOnly: true });
    expect(screen.queryByRole("button", { name: /Edit/ })).toBeNull();
  });

  it("edits, moves and adds items from the cards", () => {
    show();
    fireEvent.click(button("Edit March-in"));
    fireEvent.change(screen.getByLabelText("Event"), { target: { value: "First march-in" } });
    fireEvent.click(button("Move up"));
    fireEvent.click(button("Done"));
    expect(events()).toEqual(["First march-in", "Guest arrival"]);
    fireEvent.click(button("+ Add item"));
    expect(screen.getByLabelText("Event").value).toBe("");
  });

  it("keeps the table, read-only on D-Day, on a wider screen", () => {
    phone(false);
    show({ isDday: true });
    expect(document.querySelector(".runsheet-table")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "+ Add row" })).toBeNull();
    fireEvent.click(button("Edit runsheet"));
    expect(button("+ Add row")).toBeTruthy();
  });
});
