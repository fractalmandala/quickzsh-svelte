#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="QuickZshSvelte.app"
APP_DEST="/Applications/${APP_NAME}"
BIN_DIR="${HOME}/.local/bin"
BIN_LINK="${BIN_DIR}/quickzsh-svelte"
TMP_ROOT="${TMPDIR:-/tmp}"
TMP_ROOT="${TMP_ROOT%/}"
STAGE_DIR="$(mktemp -d "${TMP_ROOT}/quickzsh-svelte-bundle.XXXXXX")"
BACKUP_DIR=""
INSTALL_SERVICE=1
AUTO_INIT=1

for arg in "$@"; do
  case "$arg" in
    --no-service) INSTALL_SERVICE=0 ;;
    --no-init) AUTO_INIT=0 ;;
    -h|--help)
      cat <<'HELP'
Usage: ./scripts/install.sh [--no-service] [--no-init]

  --no-service  Skip installing and starting the login LaunchAgent
  --no-init     Skip scaffolding ~/.config/quickzsh-svelte on first install
HELP
      exit 0
      ;;
    *)
      echo "Unknown flag: $arg" >&2
      exit 1
      ;;
  esac
done

cleanup() {
  rm -rf "$STAGE_DIR"
  if [[ -n "$BACKUP_DIR" && -d "$BACKUP_DIR" ]]; then
    rm -rf "$BACKUP_DIR"
  fi
}
trap cleanup EXIT

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "quickzsh-svelte requires macOS 14 or newer." >&2
  exit 1
fi

MACOS_MAJOR="$(sw_vers -productVersion | cut -d. -f1)"
if [[ "$MACOS_MAJOR" -lt 14 ]]; then
  echo "quickzsh-svelte requires macOS 14+ (found macOS $(sw_vers -productVersion))." >&2
  exit 1
fi

if ! command -v swift >/dev/null 2>&1; then
  echo "Xcode Command Line Tools are required. Run: xcode-select --install" >&2
  exit 1
fi

BUN_BIN="${QUICKZSH_SVELTE_BUN:-}"
if [[ -z "$BUN_BIN" ]] && command -v bun >/dev/null 2>&1; then
  BUN_BIN="$(command -v bun)"
fi
for candidate in /opt/homebrew/bin/bun "${HOME}/.bun/bin/bun" /usr/local/bin/bun; do
  if [[ -z "$BUN_BIN" && -x "$candidate" ]]; then
    BUN_BIN="$candidate"
  fi
done
if [[ -z "$BUN_BIN" || ! -x "$BUN_BIN" ]]; then
  echo "Bun is required to run quickzsh-svelte widgets. Install it with:" >&2
  echo "  curl -fsSL https://bun.sh/install | bash" >&2
  exit 1
fi

APP_STAGE="${STAGE_DIR}/${APP_NAME}"
"${ROOT_DIR}/scripts/build-app.sh" "$APP_STAGE"

if [[ -x "${APP_DEST}/Contents/MacOS/quickzsh-svelte" ]]; then
  "${APP_DEST}/Contents/MacOS/quickzsh-svelte" stop >/dev/null 2>&1 || true
fi

if [[ -d "$APP_DEST" ]]; then
  BACKUP_DIR="$(mktemp -d "${TMP_ROOT}/quickzsh-svelte-backup.XXXXXX")"
  mv "$APP_DEST" "${BACKUP_DIR}/${APP_NAME}"
fi

if ! ditto "$APP_STAGE" "$APP_DEST"; then
  if [[ -n "$BACKUP_DIR" && -d "${BACKUP_DIR}/${APP_NAME}" ]]; then
    mv "${BACKUP_DIR}/${APP_NAME}" "$APP_DEST"
  fi
  exit 1
fi

mkdir -p "$BIN_DIR"
ln -sf "${APP_DEST}/Contents/MacOS/quickzsh-svelte" "$BIN_LINK"

echo "Installed ${APP_DEST}"
echo "Linked CLI: ${BIN_LINK}"

# A legacy shell.tsx counts as an existing config (back-compat); init only
# scaffolds shell.svelte when neither shell.svelte nor shell.tsx is present.
if [[ "$AUTO_INIT" -eq 1 && -z "${QUICKZSH_SVELTE_CONFIG:-}" && ! -f "${HOME}/.config/quickzsh-svelte/shell.svelte" && ! -f "${HOME}/.config/quickzsh-svelte/shell.tsx" ]]; then
  "${APP_DEST}/Contents/MacOS/quickzsh-svelte" init
fi

if [[ "$INSTALL_SERVICE" -eq 1 ]]; then
  "${APP_DEST}/Contents/MacOS/quickzsh-svelte" service install
fi

if [[ ":${PATH}:" != *":${BIN_DIR}:"* ]]; then
  echo ""
  echo "Add ~/.local/bin to your PATH to use 'quickzsh-svelte' from any terminal:"
  echo "  echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zshrc && source ~/.zshrc"
fi

cat <<'NEXT'

Next steps:
  quickzsh-svelte theme            Open the theme picker (or press Alt+P)
  quickzsh-svelte new hello        Create your first live-reloading widget
  quickzsh-svelte edit             Drag any widget into place with snap guides
  quickzsh-svelte doctor           Verify your setup, daemon, and optional integrations
  docs/GETTING_STARTED.md   Full first-time setup and customization guide
NEXT
