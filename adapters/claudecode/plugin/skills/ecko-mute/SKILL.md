---
name: ecko-mute
description: Mute Ecko audio for every session on this machine (on/off/toggle/status/duration). Use when the user types /ecko-mute or /ecko:ecko-mute.
argument-hint: [on|off|toggle|status|duration]
allowed-tools: Bash
---

Mute Ecko through the existing CLI. Do not POST `/mute` yourself and do not invent a second mute path.

Arguments: `$ARGUMENTS` (`on`, `off`, `toggle`, `status`, or a duration such as `30m` / `1h`). Empty means `toggle`.

Resolve `cli/ecko` from PATH or a known Ecko checkout. Do not walk a host command symlink.

```bash
ARGS="$ARGUMENTS"
[ -n "$ARGS" ] || ARGS=toggle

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
  echo "ecko mute: cli/ecko not found on PATH or in this checkout" >&2
  exit 1
fi

bash "$CLI" mute "$ARGS"
```

Show the JSON the CLI printed. Mute is machine-wide: it silences every Ecko speaker on this Mac. It does not silence audio Ecko did not produce (for example Oh My Pi `/live`).
