#!/usr/bin/env bash
# setup.sh — one command for a new deployment: database, Vercel env vars and the
# Supabase Vault secrets that turn on RSVP emails.
#
# Usage:
#   npm run setup                 # asks once, then runs every step
#   npm run setup -- --dry-run    # show what would happen (no changes)
#   npm run setup -- --yes        # don't ask
#
# Needs a filled-in .env. Works best with the Supabase and Vercel CLIs signed in
# (`supabase login`, `vercel login`); without them it says what to do by hand.
# Safe to re-run: fix whatever it lists at the end, then run it again.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="$ROOT_DIR/.env"
# shellcheck source=scripts/setup-lib.sh
source "$SCRIPT_DIR/setup-lib.sh"
cd "$ROOT_DIR"

BOLD='\033[1m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
step() { echo ""; echo -e "${BOLD}$1${NC}"; echo "────────────────────────────────────"; }

DRY_RUN=false
YES=false
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --yes) YES=true ;;
    *) echo "Unknown argument: $arg" >&2; exit 1 ;;
  esac
done

DONE=""; TODO=""; FAILED=""
did()    { DONE+="  ${GREEN}✓${NC} $1\n"; }
todo()   { TODO+="  ${YELLOW}○${NC} $1\n"; }
failed() { FAILED+="  ${RED}✗${NC} $1\n"; }

# ── .env ─────────────────────────────────────────────────────────────────────
if [[ ! -f "$ENV_FILE" ]]; then
  if [[ "$DRY_RUN" == false ]]; then cp "$ROOT_DIR/.env.example" "$ENV_FILE"; echo "Created .env from .env.example."; fi
  echo "Fill in .env (docs/USER_GUIDE.md, step 2), then run: npm run setup" >&2
  exit 1
fi

MISSING=""
for var in VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY; do
  [[ -n "$(env_get_filled "$var")" ]] || MISSING+=" $var"
done
if [[ -n "$MISSING" ]]; then
  echo "Fill these in .env first, from Supabase → Project Settings → API:$MISSING" >&2
  exit 1
fi

# ── Confirm ──────────────────────────────────────────────────────────────────
echo -e "${BOLD}Wedding Tracker — setup${NC}"
echo "This will, in order:"
echo "  1. Set up the database in $(env_get VITE_SUPABASE_URL)"
echo "  2. Replace your Vercel project's env vars with the values in .env"
echo "  3. Save the email webhook's address and secret in Supabase Vault"
if [[ "$DRY_RUN" == true ]]; then
  echo "DRY RUN — nothing will be changed."
elif [[ "$YES" == false ]]; then
  reply=""
  read -r -p "Continue? [y/N] " reply || true
  [[ "$reply" =~ ^[Yy] ]] || { echo "Nothing was changed."; exit 1; }
fi

# Fills in a secret nobody needs to choose, if it is missing or still the sample.
fill_secret() {
  local key="$1" value tmp
  [[ -z "$(env_get_filled "$key")" ]] || return 0
  if [[ "$DRY_RUN" == true ]]; then echo "Would generate $key in .env."; return 0; fi
  value=$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')
  tmp=$(mktemp)
  grep -vE "^[[:space:]]*${key}[[:space:]]*=" "$ENV_FILE" > "$tmp" || true
  # A file without a final newline would otherwise swallow the new line.
  if [[ -n "$(tail -c1 "$tmp")" ]]; then echo "" >> "$tmp"; fi
  echo "${key}=${value}" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
  echo "Generated $key in .env."
}
fill_secret RSVP_WEBHOOK_SECRET
fill_secret CRON_SECRET

# ── 1. Database ──────────────────────────────────────────────────────────────
step "1. Database"
paste_sql="Paste supabase/setup.sql into the Supabase SQL Editor and run it, then supabase/migrations/0007_email_automation.sql for emails. Skip this if you already have."
if ! command -v supabase &>/dev/null; then
  echo "Supabase CLI not found, so this step is by hand:"
  echo "  $ROOT_DIR/supabase/setup.sql"
  todo "$paste_sql"
elif [[ "$DRY_RUN" == true ]]; then
  echo "Would run: supabase db push"
elif supabase_link; then
  push_args=(db push "$(supabase_remote_flag)")
  if [[ "$YES" == true ]]; then push_args+=(--yes); fi
  if supabase "${push_args[@]}"; then did "Database"; else failed "Database: see the Supabase error above."; fi
else
  echo "Could not connect the Supabase CLI to this project."
  todo "Run supabase login, then npm run setup again. Or by hand: $paste_sql"
fi

# ── 2. Vercel ────────────────────────────────────────────────────────────────
step "2. Vercel env vars"
if ! command -v vercel &>/dev/null; then
  echo "Vercel CLI not found."
  todo "Install the Vercel CLI (npm i -g vercel), run vercel login, then npm run setup again."
elif [[ "$DRY_RUN" == false && ! -f .vercel/project.json && ! -f .vercel/repo.json ]] && ! vercel link; then
  failed "Vercel: this folder isn't linked to a project. Run vercel link, then npm run setup again."
else
  args=(--frontend)
  if [[ "$DRY_RUN" == true ]]; then args+=(--dry-run); fi
  code=0
  bash "$SCRIPT_DIR/setup-vercel-env.sh" "${args[@]}" || code=$?
  case "$code" in
    0) did "Vercel env vars"
       todo "Redeploy so they take effect: vercel --prod" ;;
    3) todo "Redeploy so they take effect: vercel --prod. Some values were \"not set\" (see above); fill in the ones you need in .env and run npm run setup again." ;;
    *) failed "Vercel env vars: see the errors above." ;;
  esac
fi

# ── 3. Vault ─────────────────────────────────────────────────────────────────
step "3. Email webhook secrets"
if [[ -z "$(env_get_filled SITE_URL)" ]]; then
  echo "SITE_URL isn't set yet."
  todo "Once the app is deployed, set SITE_URL in .env to its address and run npm run setup again. Emails stay off until then."
elif [[ "$DRY_RUN" == true ]]; then
  echo "Would save rsvp_email_webhook_url and rsvp_email_webhook_secret in Supabase Vault."
else
  code=0
  bash "$SCRIPT_DIR/setup-vault-secrets.sh" || code=$?
  case "$code" in
    0) did "Email webhook secrets" ;;
    3) todo "Run the SQL shown in step 3 in the Supabase SQL Editor." ;;
    *) failed "Email webhook secrets: see the error above." ;;
  esac
fi

# ── Summary ──────────────────────────────────────────────────────────────────
if [[ "$DRY_RUN" == true ]]; then echo ""; echo "Dry run finished. Nothing was changed."; exit 0; fi
todo "If you haven't yet, create the couple and bridal team accounts (docs/USER_GUIDE.md, step 1b)."
step "Summary"
if [[ -n "$DONE" ]]; then echo "Done:"; echo -ne "$DONE"; fi
if [[ -n "$FAILED" ]]; then echo "Failed:"; echo -ne "$FAILED"; fi
echo "Still to do:"; echo -ne "$TODO"
[[ -z "$FAILED" ]]
