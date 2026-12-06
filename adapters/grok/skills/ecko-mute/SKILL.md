---
name: ecko-mute
description: Mute Ecko audio for every session on this machine (on/off/toggle/status/duration).
argument-hint: [on|off|toggle|status|duration]
user-invocable: true
disable-model-invocation: true
allowed-tools: Bash
---

Mute Ecko through the existing CLI. Do not POST `/mute` yourself, do not use Bun, and do not invent a second mute path. The Grok lifecycle hook is not the mute path.

Arguments: `$ARGUMENTS` (`on`, `off`, `toggle`, `status`, or a duration such as `30m` / `1h`). Empty means `toggle`.

Resolve `cli/ecko` from this skill's location, then run it:

```bash
SKILL="${HOME}/.grok/skills/ecko-mute/SKILL.md"
CLI="$(cd "$(dirname "$(realpath "$SKILL")")/../../../.." && pwd)/cli/ecko"
ARGS="$ARGUMENTS"
[ -n "$ARGS" ] || ARGS=toggle
bash "$CLI" mute "$ARGS"
```

If that file is missing, try `cli/ecko` at the current repo root (`git rev-parse --show-toplevel`).

Show the JSON the CLI printed. Mute is machine-wide: it silences every Ecko speaker on this Mac. It does not silence audio Ecko did not produce (for example Oh My Pi `/live`).
