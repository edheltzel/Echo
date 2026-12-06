# Ecko adapter for Jcode

This adapter uses Jcode's native lifecycle hooks. It registers one executable for
`session_start` and `turn_end` in `~/.jcode/config.toml` (or `$JCODE_HOME/config.toml`).

```bash
bash scripts/install.sh --adapter jcode
```

Jcode's `turn_end` hook covers TUI, desktop, headless, and swarm sessions. Ecko speaks only
an explicit final `🗣️ Name: summary` line from Jcode's bounded response tail, and suppresses
events whose lifecycle metadata identifies a child session. A newly created root
session says "Jay code, ready." Resume, attach, and child sessions stay silent.
Set `ECKO_VOICE_GREET_ON_START=false` to disable the greeting.

The installer also links `skills/ecko-mute` and `skills/ecko-mode` into the `skills` folder beside
`config.toml`. It refuses to overwrite existing directories or non-Ecko skill links.
Invocation is documented under [Mute](../../docs/operations.md#mute) and
[Sounds-only mode](../../docs/operations.md#sounds-only-mode).

Jcode currently supports one command per hook. Installation rewrites Ecko-owned
`session_start` / `turn_end` commands onto this checkout (including a live hook from
another Ecko clone, or a dead `*/adapters/jcode/hook.ts` left by a rename) and refuses
to replace a non-Ecko owner. Hook commands are shell-quoted for checkout paths with
spaces. Unsupported TOML shapes fail closed rather than risking config corruption; convert an
inline or array-form `hooks` value to the documented `[hooks]` table before retrying.
