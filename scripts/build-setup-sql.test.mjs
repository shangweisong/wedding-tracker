import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { buildSetupSql, setupFile } from "./build-setup-sql.mjs";

it("supabase/setup.sql matches the migrations (if not, run `npm run setup-sql`)", () => {
  expect(readFileSync(setupFile, "utf8") === buildSetupSql()).toBe(true);
});
