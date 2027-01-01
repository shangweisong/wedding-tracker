import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Runs the real scripts in a scratch project, with stand-ins for the Supabase
// and Vercel CLIs that log how they were called.
const repo = fileURLToPath(new URL("..", import.meta.url));
const ENV = `VITE_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co
VITE_SUPABASE_ANON_KEY=anon-key   # public
SUPABASE_SERVICE_ROLE_KEY="service-key"
VITE_PAYNOW_MOBILE=+6591234567
VITE_ENABLE_ANGBAO=false
EMAIL_PROVIDER=gmail
GMAIL_FROM=us@example.com
GMAIL_APP_PASSWORD=abcd efgh ijkl mnop
HOST_EMAIL=us@example.com
SITE_URL=https://ours.vercel.app/
RSVP_WEBHOOK_SECRET=it's-secret
CRON_SECRET=another-long-random-string`;

let dir;
const tool = (name, body) => {
  writeFileSync(join(dir, "bin", name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(dir, "bin", name), 0o755);
};
const supabase = ({ remote = "--remote", fail = "none" } = {}) => tool("supabase", `
case "$*" in *--help*) echo "  ${remote}  target"; exit 0 ;; esac
echo "supabase $*" >> "$LOG"
prev=""; for a in "$@"; do [[ "$prev" == "--file" ]] && cat "$a" >> "$LOG"; prev="$a"; done
[[ "$*" == *"${fail}"* ]] && exit 1; exit 0`);
const vercel = (fail = "none") => tool("vercel", `
case "$1 $2" in "env add") echo "vercel $* = $(cat)" >> "$LOG" ;; *) echo "vercel $*" >> "$LOG" ;; esac
[[ "$*" == *"${fail}"* ]] && exit 1; exit 0`);
const run = (args = ["--yes"], input = "", script = "setup.sh") => {
  const r = spawnSync("bash", [join(dir, "scripts", script), ...args], {
    input, encoding: "utf8",
    env: { HOME: dir, LOG: join(dir, "log"), PATH: `${join(dir, "bin")}:${join(process.execPath, "..")}:/usr/bin:/bin` },
  });
  return { code: r.status, out: r.stdout + r.stderr, log: existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8") : "" };
};
const env = () => readFileSync(join(dir, ".env"), "utf8");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "setup-"));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, ".vercel"));
  writeFileSync(join(dir, ".vercel", "project.json"), "{}");
  for (const f of ["setup.sh", "setup-lib.sh", "setup-vercel-env.sh", "setup-vault-secrets.sh"]) {
    cpSync(join(repo, "scripts", f), join(dir, "scripts", f));
  }
  cpSync(join(repo, ".env.example"), join(dir, ".env.example"));
  writeFileSync(join(dir, ".env"), ENV);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("npm run setup", () => {
  it("runs the database, Vercel and Vault steps in order", () => {
    supabase(); vercel();
    const { code, out, log } = run();
    expect(code, out).toBe(0);
    const at = (s) => { expect(log).toContain(s); return log.indexOf(s); };
    const order = [
      at("supabase link --project-ref abcdefghijklmnopqrst"),
      at("supabase db push --remote --yes"),
      at("vercel env add VITE_SUPABASE_ANON_KEY production = anon-key\n"),
      at("supabase db query --remote --yes --file"),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(log).toContain("vercel env add SUPABASE_SERVICE_ROLE_KEY production = service-key\n");
    expect(log).toContain("vercel env add VITE_ENABLE_ANGBAO production = false\n");
    expect(log).toContain("'https://ours.vercel.app/api/send-rsvp-email'");
    expect(log).toContain("'it''s-secret'");
    expect(log).not.toContain("+6591234567"); // the sample number
  });

  it("generates a secret that still has the sample value, and keeps a real one", () => {
    supabase(); vercel(); run();
    expect(env()).toMatch(/^CRON_SECRET=[0-9a-f]{64}$/m);
    expect(env()).toContain("RSVP_WEBHOOK_SECRET=it's-secret\n");
  });

  it("uses --linked with version 2 of the Supabase CLI", () => {
    supabase({ remote: "--linked" }); vercel();
    expect(run().log).toContain("supabase db push --linked --yes");
  });

  it("says what to do by hand when neither CLI is installed", () => {
    const { code, out } = run();
    expect(code).toBe(0);
    expect(out).toContain("supabase/setup.sql");
    expect(out).toContain("npm i -g vercel");
    expect(out).toContain("vault.create_secret");
  });

  it("never pushes to a project it couldn't connect to", () => {
    supabase({ fail: "link" }); vercel();
    const { log, out } = run();
    expect(log).not.toMatch(/supabase db (push|query)/);
    expect(out).toContain("supabase login");
  });

  it("fails when a step fails, after running the others", () => {
    supabase({ fail: "db push" }); vercel("env add HOST_EMAIL");
    const { code, out, log } = run();
    expect(code).toBe(1);
    expect(out).toMatch(/Failed:[\s\S]*Database[\s\S]*Vercel env vars/);
    expect(log).toContain("supabase db query");
  });

  it("leaves the webhook for later when the site has no address yet", () => {
    writeFileSync(join(dir, ".env"), ENV.replace("https://ours.vercel.app/", "https://your-app.vercel.app"));
    supabase(); vercel();
    const { log, out } = run();
    expect(log).not.toContain("db query");
    expect(log).not.toContain("your-app");
    expect(out).toContain("set SITE_URL in .env");
  });

  it("changes nothing on a dry run, or when the answer isn't yes", () => {
    supabase(); vercel();
    for (const r of [run(["--dry-run"]), run([], "n\n"), run([], "")]) {
      expect(r.log).not.toMatch(/link|push|query|env (add|rm)/);
      expect(env()).toBe(ENV);
    }
  });

  it("starts a .env when there is none, and stops until it is filled in", () => {
    rmSync(join(dir, ".env")); supabase(); vercel();
    expect(run().code).toBe(1);
    const { code, out, log } = run();
    expect(code).toBe(1);
    expect(out).toContain("VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY");
    expect(log).toBe("");
  });
});

it("setup-vercel-env.sh on its own leaves the VITE_ vars alone", () => {
  vercel();
  const { log } = run([], "", "setup-vercel-env.sh");
  expect(log).toContain("env add HOST_EMAIL");
  expect(log).not.toContain("VITE_");
});
