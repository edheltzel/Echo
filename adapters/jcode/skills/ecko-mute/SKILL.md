---
name: ecko-mute
description: Mute Ecko audio for every session on this machine (on/off/toggle/status/duration).
disable-model-invocation: true
---

Mute Ecko through the existing CLI. Do not POST `/mute` yourself, do not use Bun, and do not invent a second mute path. The Jcode lifecycle hook is not the mute path.

Arguments: whatever the user typed after `/ecko-mute` (`on`, `off`, `toggle`, `status`, or a duration such as `30m` / `1h`, optionally followed by a scope `tts`, `mic`, or `all`). Nothing typed means `toggle`.

Resolve `cli/ecko` from this skill's location, then run it with those arguments in place of `toggle`:

```bash
SKILL="${JCODE_HOME:-$HOME/.jcode}/skills/ecko-mute/SKILL.md"
CLI="$(cd "$(dirname "$(realpath "$SKILL")")/../../../.." && pwd)/cli/ecko"
bash "$CLI" mute toggle
```

If that file is missing, try `cli/ecko` at the current repo root (`git rev-parse --show-toplevel`).

Show what the CLI printed. Mute is machine-wide: it silences every Ecko speaker on this Mac. It does not silence audio Ecko did not produce (for example Oh My Pi `/live`).
