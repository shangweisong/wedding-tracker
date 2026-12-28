// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const rpcMock = vi.fn();

vi.mock("../lib/supabase.js", () => ({
  isDemoMode: false,
  supabase: null,
  sb: {
    rpc: (...args) => rpcMock(...args),
  },
}));

import PayNowPage from "./PayNowPage.jsx";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PayNowPage", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("links direct guests back to the published wedding page when available", async () => {
    rpcMock.mockResolvedValue([{
      bride_name: "Siew Yong",
      groom_name: "Wei Ming",
      name_order: "bride_first",
      slug: "siew-yong-and-wei-ming",
      is_published: true,
    }]);

    render(
      <MemoryRouter initialEntries={["/pay"]}>
        <PayNowPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      const link = screen.getByRole("link", { name: /Back to wedding page/i });
      expect(link.getAttribute("href")).toBe("/wedding/siew-yong-and-wei-ming");
    });
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });

  it("respects explicit location.state.back when navigated from another page", async () => {
    rpcMock.mockResolvedValue([{
      bride_name: "Siew Yong",
      groom_name: "Wei Ming",
      slug: "siew-yong-and-wei-ming",
      is_published: true,
    }]);

    render(
      <MemoryRouter initialEntries={[{ pathname: "/pay", state: { back: "" } }]}>
        <PayNowPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Siew Yong/i })).toBeTruthy();
    });
    expect(screen.queryByRole("link", { name: /Back/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Back/i })).toBeNull();
  });

  it("falls back to a Back button when the wedding page is not published", async () => {
    rpcMock.mockResolvedValue([{
      bride_name: "Siew Yong",
      groom_name: "Wei Ming",
      slug: "siew-yong-and-wei-ming",
      is_published: false,
    }]);

    render(
      <MemoryRouter initialEntries={["/pay"]}>
        <PayNowPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Siew Yong/i })).toBeTruthy();
    });
    expect(screen.queryByRole("link", { name: /Back to wedding page/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Back/i })).toBeTruthy();
  });
});
