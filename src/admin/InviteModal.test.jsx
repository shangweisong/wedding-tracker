// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const drawInviteMock = vi.fn();
const loadInviteFontsMock = vi.fn().mockResolvedValue(undefined);

vi.mock("./drawInvite.js", () => ({
  drawInvite: (...args) => drawInviteMock(...args),
  loadInviteFonts: (...args) => loadInviteFontsMock(...args),
}));

vi.mock("qrcode.react", () => ({
  QRCodeCanvas: ({ value }) => <canvas data-testid="qr-canvas" data-value={value} />,
}));

import InviteModal from "./InviteModal.jsx";

const BASE_WEDDING = {
  bride_name: "Siew Yong",
  groom_name: "Wei Ming",
  name_order: "bride_first",
  wedding_date: "2026-12-12",
  dinner_time: "18:30",
  venue_name: "The Grand Ballroom",
  venue_address: "123 Wedding Ave",
  slug: "siew-yong-and-wei-ming",
  is_published: true,
};

beforeEach(() => {
  sessionStorage.clear();
  drawInviteMock.mockReset();
  loadInviteFontsMock.mockClear();
  HTMLCanvasElement.prototype.toBlob = vi.fn((cb) => cb(new Blob(["png"], { type: "image/png" })));
});

afterEach(() => {
  cleanup();
});

describe("InviteModal multilingual support", () => {
  it("switches between English, Simplified Chinese, and Bilingual invites, updates QR ?lang= URLs, and shows manual translation tip", async () => {
    const onClose = vi.fn();
    render(
      <InviteModal
        wedding={BASE_WEDDING}
        guest={{ name: "Aunt Mei", rsvp_token: "tok-1" }}
        filename="invite-aunt-mei.png"
        onClose={onClose}
        showToast={vi.fn()}
      />
    );

    const select = screen.getByLabelText("Language");
    expect(select.value).toBe("en");
    expect(screen.queryByText(/Wedding Page → Translations/)).toBeNull();

    // Switch to Simplified Chinese
    fireEvent.change(select, { target: { value: "zh-CN" } });
    await waitFor(() => {
      expect(loadInviteFontsMock).toHaveBeenCalledWith("zh-CN");
      expect(drawInviteMock).toHaveBeenLastCalledWith(
        expect.any(HTMLCanvasElement),
        expect.objectContaining({
          locale: "zh-CN",
          bilingual: false,
          eyebrow: "双方家长敬邀",
        }),
        expect.any(Array),
      );
    });
    expect(screen.getByText(/Wedding Page → Translations/)).toBeTruthy();

    const qrValues = screen.getAllByTestId("qr-canvas").map((el) => el.getAttribute("data-value"));
    expect(qrValues[0]).toMatch(/\/wedding\/siew-yong-and-wei-ming\?lang=zh-CN$/);
    expect(qrValues[1]).toMatch(/\/rsvp\?token=tok-1&lang=zh-CN$/);

    // Switch to Bilingual English + Simplified Chinese
    fireEvent.change(select, { target: { value: "en+zh-CN" } });
    await waitFor(() => {
      expect(drawInviteMock).toHaveBeenLastCalledWith(
        expect.any(HTMLCanvasElement),
        expect.objectContaining({
          locale: "zh-CN",
          bilingual: true,
          eyebrow: "TOGETHER WITH THEIR FAMILIES",
          secondary: expect.objectContaining({ eyebrow: "双方家长敬邀" }),
        }),
        expect.any(Array),
      );
    });

    // Escape closes the modal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hides the manual translation tip once Chinese translations exist on the wedding", async () => {
    render(
      <InviteModal
        wedding={{
          ...BASE_WEDDING,
          content_translations: { "zh-CN": { bride_name: "秀蓉", groom_name: "伟明" } },
        }}
        guest={null}
        filename="invite-general.png"
        onClose={vi.fn()}
        showToast={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "zh-CN" } });
    await waitFor(() => expect(loadInviteFontsMock).toHaveBeenCalledWith("zh-CN"));
    expect(screen.queryByText(/Wedding Page → Translations/)).toBeNull();
  });
});
