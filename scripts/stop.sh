#!/bin/bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/ecko-port.sh
. "$SCRIPT_DIR/ecko-port.sh"
SERVICE_NAME="com.ecko"
PLIST_PATH="$HOME/Library/LaunchAgents/${SERVICE_NAME}.plist"

if launchctl list 2>/dev/null | grep -E "[[:space:]]${SERVICE_NAME//./\\.}$" >/dev/null 2>&1; then
  launchctl unload "$PLIST_PATH" 2>/dev/null || true
  echo "OK ecko stopped"
else
  echo "ecko is not loaded"
fi

if lsof -i :"${ECKO_PORT}" >/dev/null 2>&1; then
  echo "Port ${ECKO_PORT} is still in use; not killing it because it may belong to another service."
fi
