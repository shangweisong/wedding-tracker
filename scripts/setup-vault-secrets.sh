#!/usr/bin/env bash
# setup-vault-secrets.sh — Register RSVP webhook URL and secret in Supabase Vault
#
# Reads SITE_URL and RSVP_WEBHOOK_SECRET from .env, then either:
#   • Runs the SQL via the Supabase CLI, on the project in VITE_SUPABASE_URL, or
#   • Prints a pre-filled snippet you can paste into the Supabase SQL Editor (exits 3).
# Safe to re-run: existing secrets are updated.
#
# Usage:
#   bash scripts/setup-vault-secrets.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/../.env"
# shellcheck source=scripts/setup-lib.sh
source "$SCRIPT_DIR/setup-lib.sh"

# ── Load .env ──────────────────────────────────────────────────────────────────
if [[ ! -f "$ENV_FILE" ]]; then
  echo "Error: .env not found at $ENV_FILE" >&2
  echo "Copy .env.example to .env and fill in your values first." >&2
  exit 1
fi

SITE_URL=$(env_get_filled "SITE_URL")
RSVP_WEBHOOK_SECRET=$(env_get_filled "RSVP_WEBHOOK_SECRET")

# ── Validate ───────────────────────────────────────────────────────────────────
if [[ -z "$SITE_URL" ]]; then
  echo "Error: SITE_URL is not set in .env" >&2
  echo "Add: SITE_URL=https://your-app.vercel.app" >&2
  exit 1
fi
if [[ -z "$RSVP_WEBHOOK_SECRET" ]]; then
  echo "Error: RSVP_WEBHOOK_SECRET is not set in .env" >&2
  echo "Add a random secret, e.g.: RSVP_WEBHOOK_SECRET=$(openssl rand -hex 32)" >&2
  exit 1
fi

# Strip trailing slash from SITE_URL
SITE_URL="${SITE_URL%/}"
WEBHOOK_URL="${SITE_URL}/api/send-rsvp-email"

# Doubles single quotes, for use inside an SQL string.
sql_quote() { printf '%s' "$1" | sed "s/'/''/g"; }

# One statement, so it runs the same from the CLI and the SQL Editor. Updates a
# secret that exists and creates one that doesn't.
SQL=$(cat <<SQL
do \$setup\$
declare
  s record;
  v_id uuid;
begin
  for s in select * from (values
    ('rsvp_email_webhook_url',    '$(sql_quote "$WEBHOOK_URL")'),
    ('rsvp_email_webhook_secret', '$(sql_quote "$RSVP_WEBHOOK_SECRET")')
  ) as t(name, value) loop
    select id into v_id from vault.secrets where name = s.name;
    if v_id is null then
      perform vault.create_secret(s.value, s.name);
    else
      perform vault.update_secret(v_id, s.value);
    end if;
  end loop;
end \$setup\$;
SQL
)

echo ""
echo "Webhook URL : $WEBHOOK_URL"
echo "Secret      : (hidden — read from .env RSVP_WEBHOOK_SECRET)"
echo ""

# ── Try Supabase CLI ───────────────────────────────────────────────────────────
if command -v supabase &>/dev/null; then
  echo "Supabase CLI detected. Registering the secrets in your project..."
  echo ""
  # A private file, so the secret never shows in the process list.
  SQL_FILE=$(mktemp)
  trap 'rm -f "$SQL_FILE"' EXIT
  printf '%s\n' "$SQL" > "$SQL_FILE"
  if supabase_link && (cd "$SCRIPT_DIR/.." && supabase db query "$(supabase_remote_flag)" --yes --file "$SQL_FILE"); then
    echo ""
    echo "Done. Both Vault secrets registered."
    echo "Emails send once 0007_email_automation.sql has been run too."
    exit 0
  else
    echo ""
    echo "That didn't work. If you aren't signed in, run: supabase login"
    echo "You can also do it by hand:"
    echo ""
  fi
fi

# ── Manual fallback ────────────────────────────────────────────────────────────
echo "Run the following SQL in the Supabase SQL Editor"
echo "(supabase.com → your project → SQL Editor):"
echo ""
echo "────────────────────────────────────────────────────"
echo "$SQL"
echo "────────────────────────────────────────────────────"
echo ""
echo "After running, the RSVP webhook trigger will be active."
echo "Guests can RSVP normally before this step — emails just won't send yet."
exit 3
