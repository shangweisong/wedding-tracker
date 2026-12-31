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
  it("switches between English, Simplified Chinese, and Bilingual invites, updates QR ?lang= URLs, and shows venue tip", async () => {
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
      expect(loadInviteFontsMock).toHaveBeenCalledWith("zh-CN", "classic", expect.any(String));
      expect(drawInviteMock).toHaveBeenLastCalledWith(
        expect.any(HTMLCanvasElement),
        expect.objectContaining({
          locale: "zh-CN",
          bilingual: false,
          eyebrow: "双方家长敬邀",
        }),
        expect.any(Array),
        { fontStyle: "classic" },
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
        { fontStyle: "classic" },
      );
    });

    // Escape closes the modal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hides the venue translation tip once venue translations exist on the wedding", async () => {
    render(
      <InviteModal
        wedding={{
          ...BASE_WEDDING,
          content_translations: { "zh-CN": { venue_name: "大宴会厅" } },
        }}
        guest={null}
        filename="invite-general.png"
        onClose={vi.fn()}
        showToast={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "zh-CN" } });
    await waitFor(() => expect(loadInviteFontsMock).toHaveBeenCalledWith("zh-CN", "classic", expect.any(String)));
    expect(screen.queryByText(/Wedding Page → Translations/)).toBeNull();
  });

  it("lets the couple edit translated bride & groom names inline, shows sibling fallback, and saves to content_translations", async () => {
    const onSaveContentTranslations = vi.fn().mockResolvedValue(true);
    render(
      <InviteModal
        wedding={{
          ...BASE_WEDDING,
          content_translations: { "zh-TW": { bride_name: "秀蓉", groom_name: "偉明" } },
        }}
        guest={null}
        filename="invite-general.png"
        onClose={vi.fn()}
        showToast={vi.fn()}
        onSaveContentTranslations={onSaveContentTranslations}
      />
    );

    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "zh-CN" } });

    // Pre-filled from sibling zh-TW with badge
    const brideInput = screen.getByLabelText("Bride's name (简体中文)");
    const groomInput = screen.getByLabelText("Groom's name (简体中文)");
    expect(brideInput.value).toBe("秀蓉");
    expect(groomInput.value).toBe("偉明");
    expect(screen.getByText("From 繁體中文")).toBeTruthy();

    // Editing updates the canvas live
    fireEvent.change(groomInput, { target: { value: "伟明" } });
    await waitFor(() => {
      expect(drawInviteMock).toHaveBeenLastCalledWith(
        expect.any(HTMLCanvasElement),
        expect.objectContaining({ names: ["秀蓉", "伟明"] }),
        expect.any(Array),
        { fontStyle: "classic" },
      );
    });

    // Clicking Save persists to zh-CN content_translations
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(onSaveContentTranslations).toHaveBeenCalledWith("zh-CN", {
        bride_name: "秀蓉",
        groom_name: "伟明",
      });
    });
  });

  it("switches between all 6 font styles and persists the selection in sessionStorage", async () => {
    render(
      <InviteModal
        wedding={BASE_WEDDING}
        guest={null}
        filename="invite-general.png"
        onClose={vi.fn()}
        showToast={vi.fn()}
      />
    );

    const fontSelect = screen.getByLabelText("Font");
    expect(fontSelect.value).toBe("classic");
    expect(fontSelect.querySelectorAll("option")).toHaveLength(6);

    fireEvent.change(fontSelect, { target: { value: "calligraphy" } });
    await waitFor(() => {
      expect(loadInviteFontsMock).toHaveBeenCalledWith("en", "calligraphy", expect.any(String));
      expect(drawInviteMock).toHaveBeenLastCalledWith(
        expect.any(HTMLCanvasElement),
        expect.objectContaining({ locale: "en" }),
        expect.any(Array),
        { fontStyle: "calligraphy" },
      );
    });
    expect(sessionStorage.getItem("wt_invite_font")).toBe("calligraphy");
  });

  it("redraws and only then offers the download when a font arrives late", async () => {
    let arrive;
    loadInviteFontsMock.mockResolvedValueOnce({ late: new Promise((resolve) => { arrive = resolve; }) });
    render(<InviteModal wedding={BASE_WEDDING} guest={null} filename="invite-general.png" onClose={vi.fn()} showToast={vi.fn()} />);

    expect(await screen.findByText(/Still loading this font/)).toBeTruthy();
    const download = screen.getByRole("button", { name: /Download PNG/ });
    expect([drawInviteMock.mock.calls.length, download.disabled]).toEqual([1, true]);

    arrive();
    await waitFor(() => expect(download.disabled).toBe(false));
    expect(drawInviteMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Still loading this font/)).toBeNull();
  });

  it("can show the venue and address in English on a translated invite, and remembers it", async () => {
    sessionStorage.setItem("wt_invite_lang", "zh-CN");
    const wedding = { ...BASE_WEDDING, content_translations: { "zh-CN": { venue_name: "大宴会厅", venue_address: "婚礼路123号" } } };
    const props = { wedding, guest: null, filename: "invite-general.png", onClose: vi.fn(), showToast: vi.fn() };
    const { unmount } = render(<InviteModal {...props} />);
    const summary = () => screen.getByRole("img").getAttribute("aria-label");
    expect(summary()).toContain("婚礼路123号");

    fireEvent.click(screen.getByLabelText("Show venue and address in English"));
    expect(summary()).toContain("The Grand Ballroom. 123 Wedding Ave");
    expect(summary()).not.toContain("大宴会厅");
    unmount();

    render(<InviteModal {...props} />);
    expect(screen.getByLabelText("Show venue and address in English").checked).toBe(true);
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "en" } });
    expect(screen.queryByLabelText(/Show venue and address in English/)).toBeNull();
  });
});
