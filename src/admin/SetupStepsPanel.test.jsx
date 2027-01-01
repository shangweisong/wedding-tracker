// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// The admin signed in to a real (stubbed) project; each test decides what the
// database answers.
const db = vi.hoisted(() => ({ role: "couple", rpc: {} }));
vi.mock("../lib/supabase.js", () => {
  const query = { select: () => query, limit: async () => ({ data: [] }), then: (ok) => ok({ data: [] }) };
  return {
    isDemoMode: false,
    COUPLE_EMAIL: "couple@example.com",
    HELPER_EMAIL: "team@example.com",
    getRole: () => db.role,
    supabase: {
      from: () => query,
      auth: { getSession: async () => ({ data: { session: { user: { email: "x" } } } }) },
    },
    sb: {
      rpc: async (fn) => { const a = db.rpc[fn]; if (a instanceof Error) throw a; return a ?? []; },
      select: async () => [],
      listSubmissions: async () => [],
      subscribeToChanges: () => () => {},
    },
  };
});
const { default: WeddingTracker } = await import("./AdminApp.jsx");

const open = () => render(<MemoryRouter><WeddingTracker /></MemoryRouter>);
const wedding = { id: "w", bride_name: "A", groom_name: "B", wedding_date: "2027-06-01" };
const missing = Object.assign(new Error("no function"), { code: "PGRST202" });

beforeEach(() => { localStorage.clear(); db.role = "couple"; db.rpc = { get_wedding_config: [wedding], auth_account_exists: true }; });
afterEach(() => { cleanup(); window.location.hash = ""; });

it("says the database isn't set up, and goes once it is", async () => {
  db.rpc = { get_wedding_config: missing, auth_account_exists: missing };
  open();
  expect(await screen.findByText(/Setup incomplete: 1 step remaining/)).toBeTruthy();
  expect(screen.getByRole("link", { name: /Run the database setup/ }).href).toContain("#1a-database");
  db.rpc = { get_wedding_config: [wedding], auth_account_exists: true };
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await vi.waitFor(() => expect(screen.queryByText(/Setup incomplete/)).toBeNull());
});

it("opens Wedding Setup from the missing date, and remembers being hidden", async () => {
  db.rpc = { get_wedding_config: [{ ...wedding, wedding_date: null }], auth_account_exists: false };
  open();
  expect(await screen.findByText(/2 steps remaining/)).toBeTruthy();
  expect(screen.getByText(/no account for team@example.com/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add wedding details" }));
  expect(screen.getByRole("dialog", { name: "Wedding Setup" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide setup steps" }));
  cleanup();
  open();
  expect(await screen.findByText(/2 steps remaining/)).toBeTruthy();
  expect(screen.queryByText(/no account for/)).toBeNull();
});

it("shows nothing when setup is complete, or to the bridal team", async () => {
  open();
  await screen.findByRole("button", { name: "Wedding Setup" });
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(/Setup incomplete/)).toBeNull();
  cleanup();
  db.role = "helper";
  db.rpc = { get_wedding_config: missing };
  open();
  await screen.findByLabelText("Search guests");
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(/Setup incomplete/)).toBeNull();
});
