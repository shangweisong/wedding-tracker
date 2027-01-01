// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import BudgetTab from "./BudgetTab.jsx";

const show = (wedding) => {
  const onSaveBudget = vi.fn(async () => true);
  render(<BudgetTab wedding={{ id: 1, ...wedding }} onSaveBudget={onSaveBudget} showToast={vi.fn()} isCouple />);
  return onSaveBudget;
};
const categories = [{ key: "venue", label: "Venue", cap: 20000 }, { key: "cake", label: "Wedding Cake", cap: 0 }];
const sections = () => [...document.querySelectorAll(".cat-section-title")].map((e) => e.textContent.trim());

afterEach(cleanup);

describe("BudgetTab", () => {
  it("asks for the total first, and won't save an empty one", async () => {
    const save = show({ overall_budget_cap: 0, budget_categories: categories });
    const total = await screen.findByLabelText("Total budget $");
    fireEvent.keyDown(total, { key: "Enter" });
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(total, { target: { value: "50000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith({ overall_budget_cap: 50000, budget_categories: categories });
  });

  it("hides categories with no limit and no vendors until asked", async () => {
    show({ overall_budget_cap: 50000, budget_categories: categories });
    const more = await screen.findByRole("button", { name: "Show 1 unused category" });
    expect(screen.queryByLabelText("Total budget $")).toBeNull();
    expect(sections()).toEqual(["Venue"]);
    fireEvent.click(more);
    expect(sections()).toEqual(["Venue", "Wedding Cake"]);
  });
});
