import { describe, it, expect } from "vitest";
import { dietaryList, isStatedRestriction } from "./dietaryNotes.js";
import { eventAnswers } from "./eventEdit.js";

describe("isStatedRestriction", () => {
  it.each([
    "", "  ", null, undefined, "-", "NIL", "nil.", "NO", "No", "none", "None!", "N/A", "n.a.", "NA", "Nope",
    "Nothing", "No thanks", "Not applicable", "No dietary restrictions", "no allergies", "None at all",
    "No food allergies or dietary requirements", "I have no allergies", "N/A, no allergies",
    "无", "無", "没有", "沒有過敏", "无特殊要求", "なし", "特になし。", "없음", "Tiada", "Tidak ada",
  ])("treats %j as no restriction", (text) => expect(isStatedRestriction(text)).toBe(false));

  it.each([
    "No pork", "no nuts", "No beef, no seafood", "Halal", "Vegetarian", "Nut allergy", "Allergies",
    "None, but my wife is vegetarian", "No allergies. Vegetarian", "NIL for me, Amy is vegan", "I have a nut allergy",
    "Non-spicy", "Nasi only", "🥜", "无麸质", "不吃牛肉", "没有牛肉", "Tidak makan daging", "ナッツなし",
  ])("keeps %j", (text) => expect(isStatedRestriction(text)).toBe(true));
});

describe("dietaryList", () => {
  const guest = (id, over = {}) => ({ id, name: id, primary_guest_id: null, rsvp_status: "confirmed", dietary_notes: "", ...over });
  const brief = (list) => list.map((e) => [e.guest.id, ...e.notes.map((n) => [n.text, ...n.events].join(" @"))]);

  it("lists stated restrictions by name, without declined guests", () => {
    const guests = [
      guest("Zoe", { dietary_notes: " Halal " }),
      guest("Ben", { dietary_notes: "NIL" }),
      guest("Amy", { dietary_notes: "No nuts", rsvp_status: "pending" }),
      guest("Dan", { dietary_notes: "Vegan", rsvp_status: "declined" }),
    ];
    expect(brief(dietaryList(guests, new Map(), null))).toEqual([["Amy", "No nuts"], ["Zoe", "Halal"]]);
  });

  describe("with per-event answers", () => {
    const events = [
      { id: "rom", name: "ROM", is_active: true },
      { id: "lunch", name: "Lunch", is_active: true, requires_meal: true },
      { id: "dinner", name: "Dinner", is_active: true, requires_meal: true },
    ];
    const row = (event_id, status, dietary_notes) => ({ guest_id: "Amy", event_id, invited: true, status, dietary_notes });
    const list = (rows, over) => {
      const guests = [guest("Amy", over)];
      return brief(dietaryList(guests, eventAnswers(guests, events, rows, "lunch"), "lunch"));
    };

    it("lists the same note once and different notes by event", () => {
      expect(list([row("lunch", "confirmed", "Halal"), row("dinner", "confirmed", "Halal")], { dietary_notes: "Halal" }))
        .toEqual([["Amy", "Halal @Lunch @Dinner"]]);
      expect(list([row("lunch", "confirmed", "Halal"), row("dinner", "confirmed", "No nuts")], { dietary_notes: "Halal" }))
        .toEqual([["Amy", "Halal @Lunch", "No nuts @Dinner"]]);
    });

    it("leaves out notes for a meal the guest declined", () => {
      expect(list([row("rom", "confirmed", "Halal"), row("lunch", "declined", "Halal")], { dietary_notes: "Halal" })).toEqual([]);
    });
  });
});
