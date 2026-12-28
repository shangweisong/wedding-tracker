// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import WeddingSetupTab from "./WeddingSetupTab.jsx";

afterEach(cleanup);

const wedding = { bride_name: "B", groom_name: "G", venue_name: "Hall", wedding_date: "2027-12-12" };
const events = []; // stable, as in the app
const saveButton = () => screen.getByRole("button", { name: /save wedding details|save details|^save$/i });

describe("WeddingSetupTab group settings", () => {
  it("shows the defaults and saves changes", () => {
    const onSave = vi.fn();
    render(<WeddingSetupTab wedding={{ ...wedding, plus_one_limits: {}, speech_groups: null }} events={events} onSave={onSave} showToast={() => {}} />);
    expect(screen.getByLabelText("family", { selector: "select" }).value).toBe("6");
    expect(screen.getByLabelText("colleagues", { selector: "select" }).value).toBe("0");
    fireEvent.change(screen.getByLabelText("colleagues", { selector: "select" }), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "colleagues" }));
    fireEvent.click(saveButton());
    expect(onSave.mock.calls[0][0].plus_one_limits).toEqual({ family: 6, friends: 6, colleagues: 1, other: 6 });
    expect(onSave.mock.calls[0][0].speech_groups).toEqual(["family", "friends", "other"]);
  });

  it("stays off, and saves the rest, before the migration has run", () => {
    const onSave = vi.fn();
    render(<WeddingSetupTab wedding={wedding} events={events} onSave={onSave} showToast={() => {}} />);
    expect(screen.getByLabelText("colleagues", { selector: "select" }).disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(onSave.mock.calls[0][0].plus_one_limits).toBeUndefined();
  });
});

describe("WeddingSetupTab unsaved edits", () => {
  it("reports an edit, and its undoing", () => {
    const onUnsavedChange = vi.fn();
    render(<WeddingSetupTab wedding={wedding} events={events} onSave={vi.fn()} onUnsavedChange={onUnsavedChange} showToast={() => {}} />);
    expect(onUnsavedChange.mock.lastCall).toEqual(["setup", false]);
    const venue = screen.getByDisplayValue("Hall");
    fireEvent.change(venue, { target: { value: "Garden" } });
    expect(onUnsavedChange.mock.lastCall).toEqual(["setup", true]);
    fireEvent.change(venue, { target: { value: "Hall" } });
    expect(onUnsavedChange.mock.lastCall).toEqual(["setup", false]);
  });
});
