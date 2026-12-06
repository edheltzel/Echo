#!/bin/bash
# Ecko menu bar app: build, install, remove, report. A client of the daemon only;
# it never touches the com.ecko LaunchAgent's plist, payload, or port.
#   menubar.sh install | uninstall | status
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PACKAGE_DIR="$ROOT/menubar"
LABEL="com.ecko.menu"
APP_DIR="$HOME/Library/Application Support/ecko/Ecko.app"
PLIST_PATH="$HOME/Library/LaunchAgents/${LABEL}.plist"
DOMAIN="gui/$UID"
LEGACY_LABEL="com.echo.menu"
LEGACY_PLIST_PATH="$HOME/Library/LaunchAgents/${LEGACY_LABEL}.plist"
LEGACY_APP_DIR="$HOME/Library/Application Support/echo/EchoMenu.app"

usage() {
  echo "Usage: $(basename "$0") install|uninstall|status" >&2
  exit 2
}

version() {
  sed -nE 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' "$ROOT/package.json" | head -1
}

is_loaded() {
  launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1
}

# The pre-rename Echo app would sit beside this one in the menu bar. Stop it, keep
# its plist aside like the installer does for legacy services, and delete the app.
retire_echo_menu() {
  launchctl bootout "$DOMAIN/$LEGACY_LABEL" >/dev/null 2>&1 || true
  if [ -f "$LEGACY_PLIST_PATH" ]; then
    mv "$LEGACY_PLIST_PATH" "${LEGACY_PLIST_PATH}.migrated-$(date +%Y%m%d%H%M%S)"
    echo "Quarantined the Echo menu bar LaunchAgent ($LEGACY_LABEL)"
  fi
  if [ -d "$LEGACY_APP_DIR" ]; then
    rm -rf "$LEGACY_APP_DIR"
    echo "Removed the Echo menu bar app: $LEGACY_APP_DIR"
  fi
}

cmd_install() {
  if ! command -v swift >/dev/null 2>&1; then
    echo "The menu bar app needs the Swift toolchain. Install it with: xcode-select --install" >&2
    exit 1
  fi
  echo "Building the menu bar app (release)..."
  swift build -c release --package-path "$PACKAGE_DIR" >/dev/null
  local bin_dir
  bin_dir="$(swift build -c release --package-path "$PACKAGE_DIR" --show-bin-path)"
  [ -x "$bin_dir/EckoMenu" ] || { echo "Build finished but $bin_dir/EckoMenu is missing." >&2; exit 1; }

  local v
  v="$(version)"
  retire_echo_menu
  if is_loaded; then
    launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
  fi
  rm -rf "$APP_DIR"
  mkdir -p "$APP_DIR/Contents/MacOS"
  cp "$bin_dir/EckoMenu" "$APP_DIR/Contents/MacOS/EckoMenu"
  cat >"$APP_DIR/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>${LABEL}</string>
  <key>CFBundleName</key><string>Ecko</string>
  <key>CFBundleDisplayName</key><string>Ecko</string>
  <key>CFBundleExecutable</key><string>EckoMenu</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${v:-0.0.0}</string>
  <key>CFBundleVersion</key><string>${v:-0.0.0}</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
PLIST
  local name resources
  name="$(bash "$SCRIPT_DIR/cli-shim.sh" name)"
  resources="$APP_DIR/Contents/Resources"
  mkdir -p "$resources/bin"
  cp "$SCRIPT_DIR/cli-shim.sh" "$resources/cli-shim.sh"
  printf '%s\n' "$name" >"$resources/cli-name"
  printf '%s\n' "$ROOT" >"$resources/ecko-source"
  printf '#!/bin/bash\nexec %q "$@"\n' "$ROOT/cli/agent-echo" >"$resources/bin/$name"
  chmod 755 "$resources/cli-shim.sh" "$resources/bin/$name"
  codesign --force --sign - "$APP_DIR" >/dev/null 2>&1 || {
    echo "codesign failed; the app is installed unsigned." >&2
  }

  mkdir -p "$(dirname "$PLIST_PATH")"
  cat >"$PLIST_PATH" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${APP_DIR}/Contents/MacOS/EckoMenu</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><false/>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
</dict>
</plist>
PLIST

  launchctl bootstrap "$DOMAIN" "$PLIST_PATH"
  echo "OK menu bar app installed: $APP_DIR"
  echo "Ad-hoc signed for this Mac only. It starts at login; quitting it leaves the Ecko daemon running."
}

cmd_uninstall() {
  retire_echo_menu
  if is_loaded; then
    launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
  fi
  rm -f "$PLIST_PATH"
  rm -rf "$APP_DIR"
  bash "$SCRIPT_DIR/cli-shim.sh" prune || true
  echo "OK menu bar app removed"
}

cmd_status() {
  if [ ! -d "$APP_DIR" ]; then
    echo "Menu bar app: not installed. Run: cli/ecko menubar install"
    return 0
  fi
  if is_loaded; then
    echo "Menu bar app: installed, running"
  else
    echo "Menu bar app: installed, not running. Run: cli/ecko menubar install"
  fi
}

[ $# -le 1 ] || usage
case "${1:-status}" in
  install) cmd_install ;;
  uninstall) cmd_uninstall ;;
  status) cmd_status ;;
  *) usage ;;
esac
