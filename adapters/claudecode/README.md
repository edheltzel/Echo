# Claude Code Adapter

Claude Code integration for Ecko.

This adapter owns all Claude Code integration glue:

- `hooks/VoiceGreeting.hook.ts` - session-start greeting
- `hooks/VoiceGate.hook.ts` - subagent voice curl suppression
- `hooks/VoiceHil.hook.ts` - needs-input / approval / attention (`PermissionRequest`, `Notification`)
- `hooks/handlers/VoiceNotification.ts` - stop-phase `🗣️` completion speech
- `hooks/handlers/VoiceHil.ts` - HIL notify path (transcript `AskUserQuestion` / `awaitingInput`)
- `restore-hooks.ts` - idempotent registration into Claude Code settings
- `commands/ecko-voice.md` / `commands/ecko-mute.md` / `commands/ecko-mode.md` - slash commands, symlinked into
  `~/.claude/commands/` by the installer (`/ecko-mute` runs `cli/ecko mute`, `/ecko-mode` runs `cli/ecko mode`)
- `plugin/` - mute and mode Claude Code plugin. Claude namespaces plugin skills, so the
  plugin forms are `/ecko:ecko-mute` and `/ecko:ecko-mode`. Bare `/ecko-mute` and `/ecko-mode` stay the installer commands.
  Neither registers Stop/SessionStart/VoiceGate hooks or installs the daemon.

The universal server core must not import this adapter. The adapter sends HTTP requests to the core `/notify` endpoint.

## Mute and mode plugin

Lifecycle hooks stay on `restore-hooks.ts`. Claude plugin skills are always namespaced
(`/plugin-name:skill-name`), so this plugin's skills are `/ecko:ecko-mute` and `/ecko:ecko-mode`. Bare
`/ecko-mute` and `/ecko-mode` remain the installer slash commands in `~/.claude/commands/` after
`cli/ecko install --adapter claudecode`. Type either form; each runs `cli/ecko mute` or `cli/ecko mode`.
The plugin skill resolves `cli/ecko` from PATH or the current Ecko checkout and does
not walk `~/.claude/commands` (that symlink may point at a stale worktree).

```bash
claude plugin validate adapters/claudecode/plugin --strict
claude --plugin-dir adapters/claudecode/plugin
```

If `claude` is not installed, `bun test tests/adapters/claudecode/plugin.test.ts` is the
in-repo equivalent: it checks the manifest, layout, both invocation names, and that the
mute skill invokes `cli/ecko mute`.

## Subagent voice policy

`VoiceGate` suppresses subagent voice curls by default, preserving the anti-flood
behavior for existing installations and for a missing configuration. To opt in,
run `cli/ecko voice <name> <edge-tts-voice-id>` interactively and answer **yes** to
“Enable voice for subagents?”, or use `--allow-subagents` in automation. The setting
is stored in `ECKO_VOICE_SUPPRESS_SUBAGENTS`: `true` means silent (default), while
`false` allows subagent curls through the gate. Main-session voice is unaffected.

## Re-apply registrations

```bash
bun run adapters/claudecode/restore-hooks.ts
bun run adapters/claudecode/reconcile-commands.ts
```

The first command backs up settings before mutating them. The second reconciles only Ecko's
`ecko-voice.md`, `ecko-mute.md`, and `ecko-mode.md` symlinks. Both are safe to run repeatedly.
