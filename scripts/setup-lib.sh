# setup-lib.sh — helpers shared by setup.sh, setup-vercel-env.sh and
# setup-vault-secrets.sh. Sourced, not run. Callers set ENV_FILE first.

# Reads one value from .env.
# Handles: KEY=VALUE  KEY = VALUE  KEY= "VALUE"  KEY="VALUE"  KEY='VALUE'
# Skips comment lines and drops inline comments (KEY=VALUE  # note).
env_get() {
  local key="$1"
  local line

  # Match the last occurrence (in case of duplicates)
  line=$(grep -E "^[[:space:]]*${key}[[:space:]]*=" "$ENV_FILE" 2>/dev/null | tail -1) || true

  [[ -z "$line" ]] && { echo ""; return; }

  # Strip "KEY =" prefix
  local value="${line#*=}"
  # Strip a Windows line ending, then leading whitespace
  value="${value%$'\r'}"
  value="${value#"${value%%[![:space:]]*}"}"
  # A quoted value ends at its closing quote; an unquoted one at " #" or trailing space
  if [[ "$value" =~ ^\"([^\"]*)\" || "$value" =~ ^\'([^\']*)\' ]]; then
    value="${BASH_REMATCH[1]}"
  else
    value="${value%%[[:space:]]#*}"
    value="${value%"${value##*[![:space:]]}"}"
  fi

  printf '%s\n' "$value"
}

# True for the sample values in .env.example, which mean "not filled in yet".
is_placeholder() {
  case "$1" in
    *xxxx*|*...*|https://your-app.vercel.app*|yourname@gmail.com|*yourdomain.com|a-long-random-string|another-long-random-string|+6591234567)
      return 0 ;;
  esac
  return 1
}

# Like env_get, but empty when the value is still the sample one.
env_get_filled() {
  local value
  value=$(env_get "$1")
  if is_placeholder "$value"; then value=""; fi
  printf '%s\n' "$value"
}

# The project ref in VITE_SUPABASE_URL (https://<ref>.supabase.co), or nothing.
supabase_ref() {
  local url
  url=$(env_get_filled "VITE_SUPABASE_URL")
  if [[ "$url" =~ ^https://([a-z0-9]+)\.supabase\.co/?$ ]]; then echo "${BASH_REMATCH[1]}"; fi
}

# Points the Supabase CLI at the project in .env, so nothing is ever run against
# another project that happened to be linked. Fails if that isn't possible.
supabase_link() {
  command -v supabase &>/dev/null || return 1
  local ref
  ref=$(supabase_ref)
  [[ -n "$ref" ]] || return 1
  (cd "$(dirname "$ENV_FILE")" && supabase link --project-ref "$ref")
}

# CLI v3 targets the linked project with --remote (and the local database by
# default); v2 uses --linked.
supabase_remote_flag() {
  if supabase db query --help 2>&1 | grep -q -- '--remote'; then echo "--remote"; else echo "--linked"; fi
}
