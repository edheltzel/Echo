---
name: ecko-mute
description: Mute Ecko audio for every session on this machine (on/off/toggle/status/duration). Use when the user types $ecko-mute or asks to mute or unmute Ecko.
---

Mute Ecko through the existing CLI. Do not POST `/mute` yourself, do not use Bun, and do not invent a second mute path. The Empryo lifecycle hook is not the mute path.

Arguments: the text after `$ecko-mute` (`on`, `off`, `toggle`, `status`, or a duration such as `30m` / `1h`, optionally followed by a scope `tts`, `mic`, or `all`). Nothing typed means `toggle`.

Resolve `cli/ecko` from this skill's location, then run it with those arguments in place of `toggle`:

```bash
SKILL="${HOME}/.empryo/skills/ecko-mute/SKILL.md"
CLI="$(cd "$(dirname "$(realpath "$SKILL")")/../../../.." && pwd)/cli/ecko"
bash "$CLI" mute toggle
```

If that file is missing, try `cli/ecko` at the current repo root (`git rev-parse --show-toplevel`).

Show what the CLI printed. Mute is machine-wide: it silences every Ecko speaker on this Mac. It does not silence audio Ecko did not produce.
