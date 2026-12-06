# Ecko adapter for Grok Build

This adapter uses Grok Build's native lifecycle hooks. It registers one Ecko-owned
file at `~/.grok/hooks/ecko-voice.json` (always trusted; no per-repo `/hooks-trust`
required) that points `SessionStart` and `Stop` at `hook.ts`.

```bash
bash scripts/install.sh --adapter grok
```

## Behavior

- **Stop** (`reason == "end_turn"`): speaks an explicit final `🗣️ Name: summary` line
  when present, otherwise a short fallback summary of `lastAssistantMessage`.
- **Session-end Stop** (`reason` is `shutdown` / `channel_closed`): silent.
- **SubagentStop**: silent, so a fan-out does not produce a storm of spoken lines.
- **SessionStart** says "Grok, ready." for a new session (`source` of `new` / `startup` / `create`). Other sources stay silent. Set `ECKO_VOICE_GREET_ON_START=false` to disable it.

## Per-project persona and voice

Same `daidentity` shape as Claude Code / Pi / Codex. Drop into
`<project>/.grok/settings.json`:

```json
{
  "daidentity": {
    "name": "Themis",
    "voices": { "main": { "voiceId": "en-GB-LibbyNeural" } }
  }
}
```

See [voice precedence and the global fallback](../../docs/voices.md#which-voice-a-harness-speaks).

## Ownership

Reconcile owns `ecko-voice.json` under hooks and links `skills/ecko-mute` and `skills/ecko-mode`
(`/ecko-mute` → bash `cli/ecko mute`, `/ecko-mode` → bash `cli/ecko mode`; the bun hook is not the mute path).
Sibling hooks such as firstmate's `fm-turn-end.json` / `fm-turn-end.sh` are never
rewritten or pruned. A foreign file already named `ecko-voice.json` or a foreign
`ecko-mute` or `ecko-mode` skill is a fatal ownership conflict (exit 2).

## Environment overrides (tests)

| Variable | Purpose |
| --- | --- |
| `GROK_HOME` | Grok config directory (default `~/.grok`) |
| `ECKO_GROK_HOOKS_DIR` | Direct hooks directory override (wins over `GROK_HOME`) |
| `ECKO_GROK_SKILLS_DIR` | Direct skills directory override |
| `HOME` | Persona: [global home resolution](../../docs/voices.md#per-project-persona--voice-local-override); registration uses `os.homedir()` |

Never point tests at the operator's real `~/.grok`.
