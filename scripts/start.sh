#!/bin/bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/echo-port.sh
. "$SCRIPT_DIR/echo-port.sh"
SERVICE_NAME="com.echo"
PLIST_PATH="$HOME/Library/LaunchAgents/${SERVICE_NAME}.plist"
LOG_PATH="$HOME/Library/Logs/echo.log"

if [ ! -f "$PLIST_PATH" ]; then
  echo "Service not installed. Run scripts/install.sh first." >&2
  exit 1
fi

if launchctl list 2>/dev/null | grep -E "[[:space:]]${SERVICE_NAME//./\\.}$" >/dev/null 2>&1; then
  echo "Voice server is already loaded. Use scripts/restart.sh to restart."
  exit 0
fi

launchctl load "$PLIST_PATH"
sleep 2
if curl --connect-timeout 2 --max-time 5 -fsS "$HEALTH_URL" >/dev/null 2>&1; then
  echo "OK echo started on :${ECHO_PORT}"
else
  echo "Service loaded but health check failed. Check logs: $LOG_PATH" >&2
  exit 1
fi
