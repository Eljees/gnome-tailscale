#!/usr/bin/env bash
# Install the Tailscale GNOME Shell extension into the user's extensions
# directory.
#
# Usage:
#   ./install.sh           # copy install (recommended for users)
#   ./install.sh --link    # symlink install (dev only — see WARNING below)
#   ./install.sh --uninstall
#
# WARNING: with --link, removing the extension via the GNOME Extensions
# app or `gnome-extensions uninstall` will follow the symlink and delete
# YOUR SOURCE TREE. Always commit + push before using --link, and
# prefer `make uninstall` to remove the extension cleanly.
set -euo pipefail

UUID="tailscale@Joshwaamein.github.io"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
DEST="$DEST_DIR/$UUID"

MODE="copy"
case "${1:-}" in
    "")            MODE="copy" ;;
    --link)        MODE="link" ;;
    --copy)        MODE="copy" ;;
    --uninstall|-u)
        if [[ -L "$DEST" ]]; then
            # Follow safety: only remove the symlink itself, not its target.
            rm "$DEST"
            echo "removed symlink $DEST"
        elif [[ -e "$DEST" ]]; then
            rm -rf -- "$DEST"
            echo "removed $DEST"
        else
            echo "nothing to uninstall at $DEST"
        fi
        exit 0
        ;;
    -h|--help)
        sed -n '1,15p' "$0"
        exit 0
        ;;
    *)
        echo "unknown option: $1" >&2
        echo "Try: $0 --help" >&2
        exit 2
        ;;
esac

err() { echo "error: $*" >&2; }

# --- prerequisite checks ---------------------------------------------------

if ! command -v glib-compile-schemas >/dev/null 2>&1; then
    err "glib-compile-schemas not found."
    err "  Debian/Ubuntu: sudo apt install libglib2.0-bin"
    err "  Fedora:        sudo dnf install glib2-devel"
    err "  Arch:          sudo pacman -S glib2"
    exit 1
fi

if command -v gnome-shell >/dev/null 2>&1; then
    SHELL_VER=$(gnome-shell --version 2>/dev/null | awk '{print $3}' | cut -d. -f1 || true)
    case "$SHELL_VER" in
        48|49|50) ;;
        "") echo "warning: could not detect GNOME Shell version" >&2 ;;
        *)  echo "warning: GNOME Shell $SHELL_VER is not in supported list (48, 49, 50). Continuing anyway." >&2 ;;
    esac
fi

if ! command -v tailscale >/dev/null 2>&1; then
    echo "note: 'tailscale' was not found in PATH." >&2
    echo "      The extension still installs, but install Tailscale before using it:" >&2
    echo "      https://tailscale.com/download" >&2
fi

# --- install ----------------------------------------------------------------

mkdir -p "$DEST_DIR"

# Safe removal of any existing destination — never follows symlinks blindly.
if [[ -L "$DEST" ]]; then
    rm "$DEST"
elif [[ -e "$DEST" ]]; then
    rm -rf -- "$DEST"
fi

case "$MODE" in
    link)
        cat <<'WARN'

WARNING: --link creates a symlink from the extensions directory to your
source tree. If you later uninstall via the GNOME Extensions app or
`gnome-extensions uninstall`, GNOME WILL DELETE YOUR SOURCE TREE.

Use `make uninstall` to remove safely, and make sure you have committed
and pushed your work first.

WARN
        ln -s "$SRC" "$DEST"
        echo "linked $DEST -> $SRC"
        ;;
    copy)
        if command -v rsync >/dev/null 2>&1; then
            rsync -a \
                --exclude='.git' \
                --exclude='tests' \
                --exclude='.github' \
                --exclude='node_modules' \
                --exclude='eslint.config.js' \
                --exclude='Makefile' \
                --exclude='install.sh' \
                --exclude='CONTRIBUTING.md' \
                --exclude='CHANGELOG.md' \
                --exclude='dist' \
                --exclude='*.swp' \
                --exclude='schemas/gschemas.compiled' \
                "$SRC/" "$DEST/"
        else
            cp -r "$SRC" "$DEST"
        fi
        echo "copied $SRC -> $DEST"
        ;;
esac

glib-compile-schemas "$DEST/schemas/" 2>/dev/null || \
    glib-compile-schemas "$SRC/schemas/"
echo "schemas compiled"

cat <<EOF

Installed.

Next:
  1. Log out and back in (Wayland) so GNOME Shell rescans extensions,
     or press Alt+F2 then 'r' on X11.
  2. Enable it:
       gnome-extensions enable $UUID
  3. Open preferences:
       gnome-extensions prefs $UUID

Live log:
       journalctl --user -f -o cat /usr/bin/gnome-shell | grep tailscale
EOF
