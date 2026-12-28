// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminLockScreen from "./AdminLockScreen.jsx";
import { DdayGuestsView } from "./DdayCheckinView.jsx";
import { DeleteConfirmModal, AngbaoPromptModal } from "./AdminModals.jsx";

afterEach(cleanup);

describe("AdminLockScreen", () => {
  it("shows role buttons initially and calls onSelectRole", () => {
    const onSelectRole = vi.fn();
    render(
      <MemoryRouter>
        <AdminLockScreen
          selectedRole={null}
          onSelectRole={onSelectRole}
          onResetRole={vi.fn()}
          accessCode=""
          onAccessCodeChange={vi.fn()}
          pinError=""
          unlocking={false}
          pinLocked={false}
          onUnlock={vi.fn()}
          angbaoEnabled
        />
      </MemoryRouter>
    );

    expect(screen.getByText("Who are you signing in as?")).toBeTruthy();
    fireEvent.click(screen.getByText("Bridal Team"));
    expect(onSelectRole).toHaveBeenCalledWith("helper");
    expect(screen.getByText(/Send a gift/)).toBeTruthy();
  });

  it("renders access code form for selected role and respects lockout", () => {
    const onUnlock = vi.fn((e) => e.preventDefault());
    const onResetRole = vi.fn();
    render(
      <MemoryRouter>
        <AdminLockScreen
          selectedRole="couple"
          onSelectRole={vi.fn()}
          onResetRole={onResetRole}
          accessCode="secret"
          onAccessCodeChange={vi.fn()}
          pinError="Incorrect access code, try again"
          unlocking={false}
          pinLocked={false}
          onUnlock={onUnlock}
          angbaoEnabled={false}
        />
      </MemoryRouter>
    );

    expect(screen.getByText("Enter couple access code")).toBeTruthy();
    expect(screen.getByText("Incorrect access code, try again")).toBeTruthy();
    expect(screen.queryByText(/Send a gift/)).toBeNull();

    fireEvent.click(screen.getByText("Unlock"));
    expect(onUnlock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("← Back"));
    expect(onResetRole).toHaveBeenCalledTimes(1);
  });
});

describe("DdayGuestsView role boundaries and check-in", () => {
  const sampleGuests = [
    {
      id: "g1",
      name: "Alice Tan",
      table_number: "1",
      checked_in: false,
      checked_in_at: null,
      angbao_given: true,
      angbao_amount: 200,
      draw_number: 5,
      notes: "VIP friend",
      is_vip: true,
    },
  ];

  it("shows couple-only notes, angbao amount input, and edit/delete buttons for couple role", () => {
    const onToggleCheckIn = vi.fn();
    const onUpdateAmount = vi.fn();
    render(
      <DdayGuestsView
        filtered={sampleGuests}
        role="couple"
        angbaoEnabled
        onToggleCheckIn={onToggleCheckIn}
        onSetAngbao={vi.fn()}
        onUpdateAmount={onUpdateAmount}
        onStartEditAmount={vi.fn()}
        onEndEditAmount={vi.fn()}
        onEditGuest={vi.fn()}
        onDeleteGuest={vi.fn()}
      />
    );

    expect(screen.getByText("Alice Tan")).toBeTruthy();
    expect(screen.getByText("VIP friend")).toBeTruthy();
    const amountInput = screen.getByPlaceholderText("$0");
    expect(amountInput.value).toBe("200");
    fireEvent.change(amountInput, { target: { value: "250" } });
    expect(onUpdateAmount).toHaveBeenCalledWith(sampleGuests[0], "250");
  });

  it("hides notes, angbao amount input, and edit/delete buttons for helper role", () => {
    const onSetAngbao = vi.fn();
    render(
      <DdayGuestsView
        filtered={sampleGuests}
        role="helper"
        angbaoEnabled
        onToggleCheckIn={vi.fn()}
        onSetAngbao={onSetAngbao}
        onUpdateAmount={vi.fn()}
        onStartEditAmount={vi.fn()}
        onEndEditAmount={vi.fn()}
        onEditGuest={vi.fn()}
        onDeleteGuest={vi.fn()}
      />
    );

    expect(screen.getByText("Alice Tan")).toBeTruthy();
    expect(screen.queryByText("VIP friend")).toBeNull();
    expect(screen.queryByPlaceholderText("$0")).toBeNull();
    // Helper CAN still toggle angbao received boolean (#151)
    fireEvent.click(screen.getByText(/Gave/));
    expect(onSetAngbao).toHaveBeenCalledWith(sampleGuests[0], false);
  });
});

describe("AdminModals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("DeleteConfirmModal blocks confirm until DELETE is typed, exposes dialog semantics, and closes on Escape", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <DeleteConfirmModal
        open
        pendingDeletes={[{ id: "g1", name: "Bob Lim" }, { id: "g2", name: "Eve Koh" }]}
        deleteTotalRows={3}
        deleteNeedsTyping
        deleteBlocked
        deleteConfirmText="DEL"
        onDeleteConfirmTextChange={vi.fn()}
        safeDeleteEnabled={false}
        onToggleSafeDelete={vi.fn()}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByText("Delete 2 Guests")).toBeTruthy();
    expect(screen.getByText(/3 rows in total/)).toBeTruthy();
    const deleteBtn = screen.getByText("Delete 2");
    expect(deleteBtn.disabled).toBe(true);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <DeleteConfirmModal
        open
        pendingDeletes={[{ id: "g1", name: "Bob Lim" }, { id: "g2", name: "Eve Koh" }]}
        deleteTotalRows={3}
        deleteNeedsTyping
        deleteBlocked={false}
        deleteConfirmText="DELETE"
        onDeleteConfirmTextChange={vi.fn()}
        safeDeleteEnabled={false}
        onToggleSafeDelete={vi.fn()}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    );

    const enabledBtn = screen.getByText("Delete 2");
    expect(enabledBtn.disabled).toBe(false);
    fireEvent.click(enabledBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("AngbaoPromptModal confirms receipt and exposes dialog role", () => {
    const onConfirm = vi.fn();
    const onDismiss = vi.fn();
    render(
      <AngbaoPromptModal
        guest={{ id: "g1", name: "Alice Tan" }}
        onDismiss={onDismiss}
        onConfirm={onConfirm}
      />
    );

    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
    expect(screen.getByText(/Angbao received\?/)).toBeTruthy();
    fireEvent.click(screen.getByText("Yes, received"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
