---
name: ecko-mode
description: Switch Ecko between speech, sounds, and silent for every session on this machine (speech/sounds/silent/status). Use when the user asks to change Ecko's output mode.
---

Switch Ecko's output mode through the existing CLI. Do not POST `/mode` yourself, do not use Bun, and do not invent a second mode path. Codex lifecycle hooks are not the mode path.

Arguments after the command (`speech`, `sounds`, `silent`, or `status`). Empty prints usage.

Resolve `cli/ecko` from this skill's location, then run it:

```bash
SKILL="${HOME}/.codex/skills/ecko-mode/SKILL.md"
CLI="$(cd "$(dirname "$(realpath "$SKILL")")/../../../.." && pwd)/cli/ecko"
ARGS="${1:-}"
bash "$CLI" mode $ARGS
```

If that file is missing, try `cli/ecko` at the current repo root (`git rev-parse --show-toplevel`).

Show what the CLI printed. Mode is machine-wide: it changes every Ecko session on this Mac.
