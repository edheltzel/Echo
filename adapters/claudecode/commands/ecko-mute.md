---
description: Mute Ecko audio for every session on this machine (on/off/toggle/status/duration).
argument-hint: [on|off|toggle|status|duration]
allowed-tools: Bash
---

Mute Ecko through the existing CLI. Do not POST `/mute` yourself and do not invent a second mute path.

Arguments: `$ARGUMENTS` (`on`, `off`, `toggle`, `status`, or a duration such as `30m` / `1h`). Empty means `toggle`.

Resolve `cli/ecko` from the installer symlink, then run it:

```bash
CMD="${HOME}/.claude/commands/ecko-mute.md"
CLI="$(cd "$(dirname "$(realpath "$CMD")")/../../.." && pwd)/cli/ecko"
ARGS="$ARGUMENTS"
[ -n "$ARGS" ] || ARGS=toggle
bash "$CLI" mute "$ARGS"
```

If that file is missing, try `cli/ecko` at the current repo root (`git rev-parse --show-toplevel`).

Show the JSON the CLI printed. Mute is machine-wide: it silences every Ecko speaker on this Mac. It does not silence audio Ecko did not produce (for example Oh My Pi `/live`).
