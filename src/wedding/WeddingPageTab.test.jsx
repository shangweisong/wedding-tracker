// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import WeddingPageTab from "./WeddingPageTab.jsx";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const SAMPLE_WEDDING = {
  bride_name: "Siew Yong",
  groom_name: "Wei Ming",
  name_order: "bride_first",
  slug: "siew-yong-and-wei-ming",
  love_story: "We met in 2019.",
  dress_code: "Smart Casual",
  rsvp_deadline: "2026-11-01",
  lock_rsvp_after_deadline: false,
  wedding_timezone: "Asia/Singapore",
  is_published: false,
  theme: "minimal",
  fun_qa: [{ id: "how_met", q: "How did you two meet?", answer: "At a coffee shop" }],
  content_translations: {},
  theme_tokens: {},
  section_photos: {},
};

describe("WeddingPageTab", () => {
  it("hydrates fields from wedding prop and persists edited theme, Q&A, and publish toggle", async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    const showToast = vi.fn();

    render(<WeddingPageTab wedding={SAMPLE_WEDDING} onSave={onSave} showToast={showToast} />);

    expect(screen.getByDisplayValue("siew-yong-and-wei-ming")).toBeTruthy();
    expect(screen.getByDisplayValue("We met in 2019.")).toBeTruthy();
    expect(screen.getByDisplayValue("At a coffee shop")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: /Wedding page sections/i })).toBeTruthy();

    // Switch theme to Garden
    fireEvent.click(screen.getByText("Garden"));

    // Add a custom Q&A question
    fireEvent.click(screen.getByText("+ Add question"));
    const questionInputs = screen.getAllByPlaceholderText("Your question…");
    const answerInputs = screen.getAllByPlaceholderText("Your answer…");
    fireEvent.change(questionInputs[questionInputs.length - 1], { target: { value: "Favourite food?" } });
    fireEvent.change(answerInputs[answerInputs.length - 1], { target: { value: "Chicken rice" } });

    // Save wedding page
    fireEvent.click(screen.getByRole("button", { name: /Save wedding page/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: "siew-yong-and-wei-ming",
          theme: "garden",
          fun_qa: expect.arrayContaining([
            expect.objectContaining({ id: "how_met", answer: "At a coffee shop" }),
            expect.objectContaining({ q: "Favourite food?", answer: "Chicken rice" }),
          ]),
        })
      );
    });
  });

  it("shows loading placeholder while wedding config is undefined", () => {
    render(<WeddingPageTab wedding={undefined} onSave={vi.fn()} showToast={vi.fn()} />);
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("reports unsaved edits until they are undone or saved, and keeps them when the wedding reloads", async () => {
    const onUnsavedChange = vi.fn();
    const props = { onSave: vi.fn().mockResolvedValue(true), onUnsavedChange, showToast: vi.fn() };
    const { rerender, unmount } = render(<WeddingPageTab wedding={SAMPLE_WEDDING} {...props} />);
    const unsaved = () => onUnsavedChange.mock.lastCall;
    expect(unsaved()).toEqual(["page", false]);

    const story = screen.getByDisplayValue("We met in 2019.");
    fireEvent.change(story, { target: { value: "Edited" } });
    expect(unsaved()).toEqual(["page", true]);
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.change(story, { target: { value: "We met in 2019." } });
    expect(unsaved()).toEqual(["page", false]);

    // Wedding Setup saved meanwhile
    fireEvent.change(story, { target: { value: "Edited " } });
    rerender(<WeddingPageTab wedding={{ ...SAMPLE_WEDDING, dress_code: "Formal" }} {...props} />);
    expect(story.value).toBe("Edited ");
    expect(screen.getByDisplayValue("Formal")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Save wedding page/i }));
    rerender(<WeddingPageTab wedding={{ ...SAMPLE_WEDDING, dress_code: "Formal", love_story: "Edited" }} {...props} />);
    await waitFor(() => expect(unsaved()).toEqual(["page", false]));
    expect(story.value).toBe("Edited");

    fireEvent.change(story, { target: { value: "Again" } });
    unmount();
    expect(unsaved()).toEqual(["page", false]);
  });
});
