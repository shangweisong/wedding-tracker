// Joins the migrations into supabase/setup.sql, the one script a new project runs.
// Run `npm run setup-sql` after adding or changing a migration; a test fails until you do.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const supabaseDir = new URL("../supabase/", import.meta.url);
export const setupFile = new URL("setup.sql", supabaseDir);
// Needs the deployed app and email keys first, so it stays a separate step.
const OPTIONAL = "0007_email_automation.sql";

export function buildSetupSql() {
  const files = readdirSync(new URL("migrations/", supabaseDir))
    .filter((f) => f.endsWith(".sql") && f !== OPTIONAL)
    .sort();
  const parts = files.map((f) => {
    const sql = readFileSync(new URL(`migrations/${f}`, supabaseDir), "utf8").trim();
    return `-- ═══ migrations/${f} ═══\n\n${sql}\n`;
  });
  return `-- setup.sql: the whole database for a new project, in one script.
--
-- Paste all of it into the Supabase SQL Editor and run it once.
-- Email automation is separate and optional: migrations/${OPTIONAL}.
--
-- Generated from supabase/migrations by \`npm run setup-sql\`. Don't edit it here.

${parts.join("\n")}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(setupFile, buildSetupSql());
