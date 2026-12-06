---
name: ecko-mode
description: Switch Ecko between speech and sounds for every session on this machine (speech/sounds/status). Use when the user types /ecko-mode or /ecko:ecko-mode.
argument-hint: [speech|sounds|status]
allowed-tools: Bash
---

Switch Ecko's output mode through the existing CLI. Do not POST `/mode` yourself and do not invent a second mode path.

Arguments: `$ARGUMENTS` (`speech`, `sounds`, or `status`). Empty prints usage.

Resolve `cli/ecko` from PATH or a known Ecko checkout. Do not walk a host command symlink.

```bash
ARGS="$ARGUMENTS"

CLI=""

# PATH: a checkout root (…/cli/ecko) or the cli/ directory (Ecko CLI named ecko).
OLDIFS="$IFS"
IFS=:
for dir in ${PATH:-}; do
  [ -n "$dir" ] || continue
  if [ -f "$dir/cli/ecko" ]; then
    CLI="$dir/cli/ecko"
    break
  fi
  if [ -f "$dir/ecko" ] && grep -q "Usage: ecko <command>" "$dir/ecko" 2>/dev/null; then
    CLI="$dir/ecko"
    break
  fi
done
IFS="$OLDIFS"

# Known install location: Ecko checkout of the current working tree.
if [ -z "$CLI" ]; then
  ROOT="$(git rev-parse --show-toplevel 2>/dev/null || true)"
  if [ -n "$ROOT" ] && [ -f "$ROOT/cli/ecko" ]; then
    CLI="$ROOT/cli/ecko"
  fi
fi

# Known install location: plugin loaded from this checkout (not a copied cache).
# Walk up from the plugin root looking for cli/ecko.
if [ -z "$CLI" ] && [ -n "${CLAUDE_PLUGIN_ROOT:-}" ] && [ -d "${CLAUDE_PLUGIN_ROOT}" ]; then
  here="${CLAUDE_PLUGIN_ROOT}"
  while [ -n "$here" ] && [ "$here" != "/" ]; do
    if [ -f "$here/cli/ecko" ]; then
      CLI="$here/cli/ecko"
      break
    fi
    here="$(cd "$here/.." && pwd)"
  done
fi

if [ -z "$CLI" ] || [ ! -f "$CLI" ]; then
  echo "ecko mode: cli/ecko not found on PATH or in this checkout" >&2
  exit 1
fi

bash "$CLI" mode $ARGS
```

Show what the CLI printed. Mode is machine-wide: it changes every Ecko session on this Mac.
