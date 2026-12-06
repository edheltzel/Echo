#!/bin/bash
# Ecko command line tool: link one command onto PATH, or remove it.
#   cli-shim.sh install|uninstall|status|prune|name [--prefix DIR] [--target PATH]
# Exit codes: 0 ok, 2 usage, 3 a file that is not Ecko's is in the way, 77 needs administrator rights.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -n "${ECKO_SHIM_NAME:-}" ]; then
  NAME="$ECKO_SHIM_NAME"
elif [ -f "$SCRIPT_DIR/cli-name" ]; then
  NAME="$(head -1 "$SCRIPT_DIR/cli-name")"
else
  NAME="ecko"
fi
SYSTEM_PREFIX="${ECKO_SHIM_SYSTEM_PREFIX:-/usr/local/bin}"
USER_PREFIX="$HOME/.local/bin"

usage() {
  echo "Usage: $(basename "$0") install|uninstall|status|prune|name [--prefix DIR] [--target PATH]" >&2
  exit 2
}

default_target() {
  if [ -e "$SCRIPT_DIR/bin/$NAME" ]; then
    printf '%s\n' "$SCRIPT_DIR/bin/$NAME"
  else
    printf '%s\n' "$(cd "$SCRIPT_DIR/.." && pwd)/cli/agent-echo"
  fi
}

is_ecko_link() {
  local link="$1" dest
  [ -L "$link" ] || return 1
  dest="$(readlink "$link")"
  [ "$dest" = "$TARGET" ] && return 0
  case "$dest" in
    */node_modules/*) return 1 ;;
    /*/Ecko.app/Contents/Resources/bin/*|/*/EchoMenu.app/Contents/Resources/bin/*|/*/cli/agent-echo) return 0 ;;
  esac
  return 1
}

can_write() {
  local dir="$1"
  while [ ! -e "$dir" ]; do dir="$(dirname "$dir")"; done
  [ -d "$dir" ] && [ -w "$dir" ]
}

on_path() {
  case ":$PATH:" in *":$1:"*) return 0 ;; esac
  return 1
}

prefixes() {
  if [ -n "$PREFIX" ]; then
    printf '%s\n' "$PREFIX"
  else
    printf '%s\n' "$SYSTEM_PREFIX" "$USER_PREFIX"
  fi
}

needs_admin() {
  echo "Writing to $1 needs administrator rights." >&2
  exit 77
}

cmd_install() {
  local prefix="$PREFIX"
  if [ -z "$prefix" ]; then
    if can_write "$SYSTEM_PREFIX"; then
      prefix="$SYSTEM_PREFIX"
    elif on_path "$USER_PREFIX" && can_write "$USER_PREFIX"; then
      prefix="$USER_PREFIX"
    else
      prefix="$SYSTEM_PREFIX"
    fi
  fi
  local link="$prefix/$NAME"
  if [ -L "$link" ] && [ "$(readlink "$link")" = "$TARGET" ]; then
    echo "OK $NAME already installed: $link"
    return 0
  fi
  if { [ -e "$link" ] || [ -L "$link" ]; } && ! is_ecko_link "$link"; then
    echo "$link exists and is not Ecko's; remove it first or pick another --prefix." >&2
    exit 3
  fi
  can_write "$prefix" || needs_admin "$prefix"
  mkdir -p "$prefix"
  ln -sfn "$TARGET" "$link"
  echo "OK $NAME installed: $link"
  on_path "$prefix" || echo "Add $prefix to your PATH to run $NAME." >&2
  return 0
}

cmd_uninstall() {
  local prefix link rc=0 removed=0
  while IFS= read -r prefix; do
    link="$prefix/$NAME"
    if is_ecko_link "$link"; then
      can_write "$prefix" || needs_admin "$prefix"
      rm -f "$link"
      removed=1
      echo "OK $NAME removed: $link"
    elif [ -e "$link" ] || [ -L "$link" ]; then
      echo "$link is not Ecko's; left in place." >&2
      rc=3
    fi
  done < <(prefixes)
  [ "$removed" -eq 1 ] || [ "$rc" -ne 0 ] || echo "OK $NAME not installed"
  return "$rc"
}

cmd_status() {
  local prefix link conflict=""
  while IFS= read -r prefix; do
    link="$prefix/$NAME"
    if is_ecko_link "$link"; then
      echo "installed $link -> $(readlink "$link")"
      return 0
    elif [ -z "$conflict" ] && { [ -e "$link" ] || [ -L "$link" ]; }; then
      conflict="$link"
    fi
  done < <(prefixes)
  if [ -n "$conflict" ]; then echo "conflict $conflict"; else echo "not installed"; fi
}

cmd_prune() {
  local prefix link
  while IFS= read -r prefix; do
    link="$prefix/$NAME"
    if is_ecko_link "$link" && [ ! -e "$link" ]; then
      if can_write "$prefix"; then
        rm -f "$link"
        echo "OK removed dangling $NAME link: $link"
      else
        echo "$link points at a removed Ecko; remove it with: sudo rm $link" >&2
      fi
    fi
  done < <(prefixes)
}

[ $# -ge 1 ] || usage
COMMAND="$1"
shift
PREFIX="${ECKO_SHIM_PREFIX:-}"
TARGET=""
while [ $# -gt 0 ]; do
  case "$1" in
    --prefix) [ $# -ge 2 ] || usage; PREFIX="$2"; shift 2 ;;
    --target) [ $# -ge 2 ] || usage; TARGET="$2"; shift 2 ;;
    *) usage ;;
  esac
done
[ -n "$TARGET" ] || TARGET="$(default_target)"

case "$COMMAND" in
  install) cmd_install ;;
  uninstall) cmd_uninstall ;;
  status) cmd_status ;;
  prune) cmd_prune ;;
  name) printf '%s\n' "$NAME" ;;
  *) usage ;;
esac
