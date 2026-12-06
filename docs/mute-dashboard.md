# Mute, snooze, and the dashboard

Someone sat down nearby, a call is starting, or you want a quiet hour. Echo has one mute switch for
the whole machine, a snooze that ends on its own, sounds-only and silent modes, a banner switch, a
menu bar app, and a local control page.
Muting keeps the daemon running: notifications are still accepted and logged, they just make no
sound. Taking the daemon down is a different thing; see
[Mute vs daemon disable](operations.md#mute-vs-daemon-disable).

## Mute

```bash
cli/echo mute on           # speaker and microphone, until you turn it off
cli/echo mute off          # unmute now
cli/echo mute 30m          # snooze for 30 minutes; `1h` works too
cli/echo mute until 15:30  # snooze to that local time; tomorrow if it has already passed
cli/echo mute on tts       # speaker only: notifications play as sounds instead of speech
cli/echo mute on mic       # microphone only: blocks voice ask, notifications still speak
cli/echo mute status       # Mute: ON or OFF, plus what is held
```

Mute is machine-wide, not per session. One daemon serves every agent, script, and terminal, so
muting from one session silences all of them, and any of them can unmute. A snooze survives a
daemon restart and ends quietly: the next notification after the deadline speaks again.

Inside a host, the mute command is the same switch: `/echo-mute` where the host has slash
commands, or the `$echo-mute` skill. Every scope, the underlying `scripts/mute.sh`, and what each
host registers are in the [mute reference](operations.md#mute). Why mute is layered, and what
still makes sound while muted, is in [Silence and mute](what-echo-does.md#silence-and-mute).

## Sounds instead of speech

```bash
cli/echo mode sounds   # a short sound for each notification, no speech
cli/echo mode silent   # banners only, nothing audible
cli/echo mode speech   # speak again (the default)
cli/echo mode status
```

Echo plays a request sound when an agent needs you, a done sound when it finishes, and a generic
sound for everything else. The mode is global and survives restarts. Which sound plays when, and
how to use your own files: [Sounds instead of speech](what-echo-does.md#sounds-instead-of-speech).

## Silent mode and banners

```bash
cli/echo mode silent   # banners only: no speech and no sounds
cli/echo banner off    # no macOS banner; speech or sounds still follow the mode
cli/echo banner on
cli/echo feedback on   # speech mode plays the notification sound before speaking
```

Both are global and survive restarts. Voice ask and `cli/echo replay` still speak in silent mode.


## Dashboard

```bash
cli/echo dashboard           # open http://localhost:3246/ in the browser
cli/echo dashboard --print   # print the URL without opening it
```

The daemon serves a local control page on its own port.

| Light | Dark |
| --- | --- |
| ![Echo dashboard in light mode with the Right now card, Sound and alerts, Quiet time, Replay, and Voices](assets/screenshots/dashboard-light.png) | ![The same dashboard in dark mode](assets/screenshots/dashboard-dark.png) |

From it you can:

- see what Echo is doing right now (speaking, sounds only, silent, muted, snoozed, or not
  running), with one main action for that state;
- under **Sound and alerts**, in the same order as the menu bar: turn macOS banners on or off,
  pick how Echo sounds (Speak, Sounds only, or Silent), turn audio feedback on or off, and turn
  the voice-ask microphone on or off;
- under **Quiet time**, mute everything, only the spoken voice, or only the microphone until you
  turn it back on, or snooze for a quick pick, a length of time, or until a date and time;
- replay recent lines and list the configured voices;
- read your `config.json` with secret-looking keys redacted. `.env` is never read.

Each click shows a short confirmation. The page updates live: a change from the menu bar, the
CLI, or another session shows up within a moment, through
[`GET /events`](http-api.md#get-events), so the page never needs a reload.

![The dashboard while snoozed: the Right now card reads Snoozed with the time it ends](assets/screenshots/dashboard-snoozed-light.png)

Snooze on the dashboard is the same machine-wide mute as `cli/echo mute`, so it covers every agent
at once. Like the menu bar, a snooze over a standing mute returns to that mute when it ends.

The page answers only loopback requests addressed to `localhost` or `127.0.0.1` on the daemon's
port, and its buttons reject requests from other browser origins. That is a guard, not a login:
any local process can still call the same endpoints. Details:
[Dashboard and the same-origin guard](http-api.md#dashboard-and-the-same-origin-guard).

### Themes

The dashboard has four themes: Neutral (the default), High contrast, Cool slate, and Warm amber.
Each comes in light and dark; light or dark follows your system setting until you pick one, and
the browser remembers your choice.
