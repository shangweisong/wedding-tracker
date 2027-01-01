// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { LocaleProvider } from "../i18n/index.jsx";

const rpc = vi.fn();
vi.mock("../lib/supabase.js", () => ({ isDemoMode: false, supabase: null, sb: { rpc: (...a) => rpc(...a) } }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });

import WeddingPage from "./WeddingPage.jsx";
import RunsheetPage from "../runsheet/RunsheetPage.jsx";

const wedding = {
  bride_name: "Siew Yong", groom_name: "Wei Ming", name_order: "bride_first", slug: "x",
  wedding_date: "2027-06-12", venue_name: "The Grand Ballroom", is_published: true,
  is_runsheet_published: true, theme: "chinese", hero_focal_point: "right top",
  runsheet: [{ id: "a", startTime: "07:00", durationMin: 90, event: "Gatecrash", involved: "groomsmen" }],
};
const serve = (over = {}, fail = []) => rpc.mockImplementation((fn) => {
  if (fail.includes(fn)) return Promise.reject(new Error("down"));
  return Promise.resolve(fn === "get_public_events" ? [] : [{ ...wedding, ...over }]);
});
const show = (path, element) => render(
  <LocaleProvider><MemoryRouter initialEntries={[path]}><Routes><Route path="/p/:slug" element={element} /></Routes></MemoryRouter></LocaleProvider>,
);

afterEach(() => { cleanup(); rpc.mockReset(); });

describe("wedding page opening screen", () => {
  it("reads the names as one heading even when Minimal splits them by word", async () => {
    serve({ theme: "minimal" });
    show("/p/x", <WeddingPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Siew Yong & Wei Ming" })).toBeTruthy();
  });

  it("gives the photo its own space with the chosen focal point, and drops it if it fails to load", async () => {
    serve({ hero_image_url: "https://example.com/a.jpg" });
    const { container } = show("/p/x", <WeddingPage />);
    await screen.findByRole("heading", { level: 1 });
    const img = container.querySelector(".wp-hero-photo img");
    expect(img.style.objectPosition).toBe("right top");
    fireEvent.error(img);
    expect(container.querySelector(".wp-hero-photo")).toBeNull();
    expect(container.querySelector(".wp-hero-xi")).toBeTruthy();
  });

  it("uses the same RSVP wording at the top and the bottom", async () => {
    serve();
    show("/p/x", <WeddingPage />);
    expect(await screen.findAllByRole("link", { name: "RSVP now" })).toHaveLength(2);
  });
});

describe("shared runsheet", () => {
  it("follows the wedding page's theme", async () => {
    serve();
    show("/p/x", <RunsheetPage />);
    await screen.findByText("Gatecrash");
    expect(screen.getByRole("main").dataset.theme).toBe("chinese");
  });

  it("still shows when the theme can't be read", async () => {
    serve({}, ["get_public_wedding"]);
    show("/p/x", <RunsheetPage />);
    await waitFor(() => expect(screen.getByText("Gatecrash")).toBeTruthy());
    expect(screen.getByRole("main").dataset.theme).toBe("minimal");
  });
});
