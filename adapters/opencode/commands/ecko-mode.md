---
description: Switch Ecko between speech, sounds, and silent for every session on this machine (speech/sounds/silent/status).
---

Switch Ecko's output mode through the existing CLI. Do not POST `/mode` yourself, do not use Bun, and do not invent a second mode path.

Arguments: `$ARGUMENTS` (`speech`, `sounds`, `silent`, or `status`). Empty prints usage.

Resolve `cli/ecko` from the installer symlink, then run it:

```bash
CMD="${HOME}/.config/opencode/commands/ecko-mode.md"
CLI="$(cd "$(dirname "$(realpath "$CMD")")/../../.." && pwd)/cli/ecko"
ARGS="$ARGUMENTS"
bash "$CLI" mode $ARGS
```

If that file is missing, try `cli/ecko` at the current repo root (`git rev-parse --show-toplevel`).

Show what the CLI printed. Mode is machine-wide: it changes every Ecko session on this Mac.
