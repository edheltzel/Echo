# Hear your first spoken notification

In this tutorial, we install Ecko on your Mac and hear it speak. By the end, a background service on this machine will speak any JSON message sent to `localhost:3246`.

Turn the volume up before the last step. You should hear the words "Hello from Ecko."

Three words used below: the **daemon** is the background program that speaks. A **LaunchAgent** is the macOS way to start it at login. An **adapter** is a small plugin that connects an agent app to Ecko.

## What you will build

A macOS LaunchAgent named `com.ecko` that:

- Speaks JSON POSTed to `localhost:3246/notify`
- Starts when you log in
- Can stay silent when you mute it

We prove it with `curl`. Wiring Claude Code, Pi, or another host comes after you have heard the smoke.

## Prerequisites

You need:

- A Mac. Ecko installs as a LaunchAgent.
- [Bun](https://bun.sh/). Install it with `curl -fsSL https://bun.sh/install | bash`.
- Node.js, for `npx`. Any current version works.

You do not need git or a copy of the repository.

Check Bun:

```bash
bun --version
```

You should see a version number, for example `1.2.4`.

The built-in macOS `say` voice can speak your first notification. Edge TTS is optional and sends notification text to Microsoft when it synthesizes speech. For Edge setup, including Homebrew Python's installation requirements, see [Installing optional providers](dependencies.md#installing-optional-providers). For local-only speech, see [Provider egress gating](providers-observability.md#provider-egress-gating).

## Step 1: Install Ecko

```bash
npx agent-echo install --adapter none
```

This copies Ecko to `~/Library/Application Support/ecko/source`, registers the LaunchAgent `com.ecko` and starts it. The output should end with:

```
OK ecko is healthy on :3246
```

If you see `Voice server did not respond. Check logs: ~/Library/Logs/ecko.log`, open that log. The last few lines say what failed. Fix the cause and rerun the same install command. Running it again is safe.

For installation from a clone, see [How to install Ecko](install-human.md#install-core-only).

Optional: add the menu bar icon, which switches banners, sound and snooze with one click:

```bash
npx agent-echo menubar install
```

It needs Xcode's command line tools (`xcode-select --install`) to build. See [Mute, snooze, and the dashboard](mute-dashboard.md).

## Step 2: Confirm it is healthy

```bash
curl -fsS http://localhost:3246/health
```

You should see JSON that starts like this:

```json
{"status":"healthy","port":3246,...}
```

Then run the full check:

```bash
npx agent-echo doctor
```

It ends with `Result: READY` when the required checks pass. If Edge TTS is unavailable, `doctor` may warn about it while macOS `say` still covers speech.

## Step 3: Hear Hello from Ecko

Volume up. Then:

```bash
curl -X POST http://localhost:3246/notify \
  -H 'Content-Type: application/json' \
  -d '{"message":"Hello from Ecko"}'
```

You should hear "Hello from Ecko" in the Edge identity voice or the macOS fallback voice and see:

```json
{"status":"accepted","message":"Notification queued","request_id":"..."}
```

HTTP `202` means the daemon accepted the line. Your ear is the check that it spoke. Anything on this machine can now speak by POSTing to `localhost:3246/notify`. If the voice is wrong or you hear nothing, see the table below.

## Step 4: Try a named persona

First list the persona keys your daemon knows:

```bash
curl -s http://localhost:3246/voices
```

Then pass one as `voice_id`. This example uses `kai`:

```bash
curl -X POST http://localhost:3246/notify \
  -H 'Content-Type: application/json' \
  -d '{"message":"Kai here. Ready to help.","voice_id":"kai"}'
```

With Edge TTS available, Kai uses a different voice from step 3. The macOS fallback uses the same `say` voice for both requests.

## If you hear nothing, or the wrong voice

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| No sound, but curl returned `"status":"accepted"` | Output device or volume, or every provider failed | Check the output device and volume. Run check 3 below: if the last line has `"success":false`, the `attempts` array names the provider that failed. |
| You hear the macOS "Daniel" voice | Ecko used the built-in `say` voice because Edge TTS was unavailable or disabled | You can continue with this voice. To use Edge voices, follow [Installing optional providers](dependencies.md#installing-optional-providers), then repeat step 3. |
| Wrong voice on the smoke | Omitting `voice_id` uses the `identity` voice in `voices.json`, edge `en-GB-RyanNeural` (a British male). That is not a fallback. If check 3 shows `"resolution":"fallback"` and `en-US-AvaNeural`, that is the edge provider `defaultVoice`. | Check 3 should show `"resolution":"identity-default"` and `"voice":"en-GB-RyanNeural"`. To change the identity voice, see [voices.md](voices.md). |
| Daemon not running | The LaunchAgent is not loaded | Run `npx agent-echo status`. If it says `not running`, rerun `npx agent-echo install --adapter none`. |
| Installer says port 3246 is occupied | Another process holds the port without answering Ecko's `/health` | Run `npx agent-echo doctor`. It names each degraded check and the fix. Ecko never kills the port owner. |

Diagnostic commands, in order:

1. Confirm the daemon is running:

   ```bash
   npx agent-echo status
   ```

   You should see `running on :3246` in the `Daemon` row with a `loaded` marker. See [Status](operations.md#status) for the dashboard fields and offline behavior.

2. Check the daemon log:

   ```bash
   tail -20 ~/Library/Logs/ecko.log
   ```

3. Ask Ecko why it chose the voice it did. Every spoken notification appends one line to the voice-resolution log:

   ```bash
   tail -3 ~/Library/Logs/ecko/voice-resolution.jsonl
   ```

   You should see JSON with a `provider` field and an `attempts` array. Edge is skipped only when it is disabled or its circuit breaker is open. Otherwise a `failed` Edge attempt means real synthesis failed.

## Mute it for a shared office

Ecko is optional. If someone is in the room:

```bash
npx agent-echo mute on
```

You should see `Mute: ON` and `Targets: speaker, microphone`. Send the same "Hello from Ecko"
request again. You should still get `"status":"accepted"`, and you should hear nothing. Then:

```bash
npx agent-echo mute off
```

That prints `Mute: OFF`. Mute is machine-wide. It does not stop Oh My Pi live chat. Layers and
states: [What Ecko does](what-ecko-does.md).

## Keep it up to date

One command fetches the newest release and reloads the service:

```bash
npx agent-echo@latest update
```

See [Update](operations.md#update) for settings preservation and recovery details.

## Uninstall

```bash
npx agent-echo uninstall
```

This removes the LaunchAgent and the staged daemon payload. It keeps your logs and config. Add `--check` to preview. Adapter registrations survive it; see [Uninstall](install-human.md#uninstall).

## What you have done

You installed Ecko as a self-starting macOS service, confirmed `/health`, heard "Hello from Ecko", picked a persona, and proved that runtime mute turns the audio off without rejecting the request.

## Next steps

**Recommended next: wire your agent so it speaks on its own.** For Claude Code run `npx agent-echo install --adapter claudecode`. Use `codex`, `pi` or `empryo` in place of `claudecode` for those hosts. All hosts: [How to install Ecko](install-human.md).

More:

- Hear a waiting agent from across the desk. [When an agent needs you](what-ecko-does.md#when-an-agent-needs-you)
- Give a project a persona with `/ecko-voice [name] [voice]`. [Voices](voices.md#per-project-persona--voice-local-override)
- Pick voices by ear in [voices.md](voices.md)
- Start, stop, restart, and mute vs daemon disable in [operations.md](operations.md#mute-vs-daemon-disable)
- Look up `/notify` in [http-api.md](http-api.md)

Want an agent to ask you a question out loud and hear your answer? That is voice ask, Ecko's speech-to-text feature: one spoken question, one spoken reply, transcribed on your Mac and returned to the agent. It is opt-in and needs `sox` (`rec`) and a local transcriber. The first ask needs macOS microphone permission, and on the measured Pi and omp path the prompt names your terminal application, not Ecko. Set it up with [Voice ask (speech-to-text)](converse.md#before-you-enable-it).
