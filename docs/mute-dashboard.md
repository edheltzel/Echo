# Mute, snooze, and the dashboard

Someone sat down nearby, a call is starting, or you want a quiet hour. Ecko has one mute switch for
the whole machine, a snooze that ends on its own, sounds-only and silent modes, a banner switch, a
menu bar app, and a local control page.
Muting keeps the daemon running: notifications are still accepted and logged, they just make no
sound. Taking the daemon down is a different thing; see
[Mute vs daemon disable](operations.md#mute-vs-daemon-disable).

## Mute

```bash
cli/ecko mute on           # speaker and microphone, until you turn it off
cli/ecko mute off          # unmute now
cli/ecko mute 30m          # snooze for 30 minutes; `1h` works too
cli/ecko mute until 15:30  # snooze to that local time; tomorrow if it has already passed
cli/ecko mute on tts       # speaker only: notifications play as sounds instead of speech
cli/ecko mute on mic       # microphone only: blocks voice ask, notifications still speak
cli/ecko mute status       # Mute: ON or OFF, plus what is held
```

Mute is machine-wide, not per session. One daemon serves every agent, script, and terminal, so
muting from one session silences all of them, and any of them can unmute. A snooze survives a
daemon restart and ends quietly: the next notification after the deadline speaks again.

Inside a host, the mute command is the same switch: `/ecko-mute` where the host has slash
commands, or the `$ecko-mute` skill. Every scope, the underlying `scripts/mute.sh`, and what each
host registers are in the [mute reference](operations.md#mute). Why mute is layered, and what
still makes sound while muted, is in [Silence and mute](what-ecko-does.md#silence-and-mute).

## Sounds instead of speech

```bash
cli/ecko mode sounds   # a short sound for each notification, no speech
cli/ecko mode silent   # banners only, nothing audible
cli/ecko mode speech   # speak again (the default)
cli/ecko mode status
```

Ecko plays a request sound when an agent needs you, a done sound when it finishes, and a generic
sound for everything else. The mode is global and survives restarts. Which sound plays when, and
how to use your own files: [Sounds instead of speech](what-ecko-does.md#sounds-instead-of-speech).

## Silent mode and banners

```bash
cli/ecko mode silent   # banners only: no speech and no sounds
cli/ecko banner off    # no macOS banner; speech or sounds still follow the mode
cli/ecko banner on
cli/ecko feedback on   # speech mode plays the notification sound before speaking
```

Both are global and survive restarts. Voice ask and `cli/ecko replay` still speak in silent mode.

## Menu bar

```bash
cli/ecko menubar install     # build, install, and start at login (needs the Swift toolchain)
cli/ecko menubar status
cli/ecko menubar uninstall
```

The menu bar app is a client of the daemon. Every switch calls an endpoint the CLI also calls,
and the menu follows changes made anywhere else (dashboard, CLI, another session) as they
happen, through [`GET /events`](http-api.md#get-events).

| Normal | Voice muted | Snoozed | Ecko not answering |
| --- | --- | --- | --- |
| ![Ecko menu: the Ecko switch on with a green dot and the status On, then switches for Notifications, Audio, Text-to-speech, Audio feedback, Voice-ask microphone, and Snooze 30 minutes](assets/screenshots/menubar.png) | ![Ecko menu with an orange dot, the status Voice muted, and an Unmute button in the header](assets/screenshots/menubar-voice-muted.png) | ![Ecko menu with an orange dot, the status Snoozed until 7:37 AM, and the Snooze 30 minutes switch on](assets/screenshots/menubar-snoozed.png) | ![Ecko menu with a red dot and the status Not answering. Run: cli/ecko doctor, with every switch greyed out](assets/screenshots/menubar-ecko-down.png) |

The menu has a fixed width and the same rows in every state. At the top, the **Ecko** switch turns
the service on or off, and a coloured dot with one status line says what Ecko is doing: On, Voice
muted (with an **Unmute** button), Snoozed until a time, Off, or Not answering. A failed change shows
its error on that line. Every toggle below is a switch, and flipping one leaves the menu open.

| Item | On | Off | Calls |
| --- | --- | --- | --- |
| Ecko switch | LaunchAgent `com.ecko` is loaded | the service is unloaded; the status reads Off and the icon stays in place | `launchctl load` / `unload` of `com.ecko.plist` |
| Status: Not answering | the service is loaded but the daemon does not reply; the line reads "Not answering. Run: cli/ecko doctor" and every switch is greyed out | | `GET /health` |
| Notifications | macOS banners show | no banner | `POST /banner` |
| Audio | speech or sounds | silent mode | `POST /mode` |
| Text-to-speech | notifications are spoken | sounds only | `POST /mode` |
| Audio feedback | the notification sound plays (before the speech when text-to-speech is on) | no sound | `POST /feedback`, `POST /mode` |
| Voice-ask microphone | an agent can ask you a question and hear your answer (macOS permission is separate) | `mic` mute | `POST /mute` |
| Status: Voice muted, Unmute button | | | `POST /mute`; keeps a microphone mute |
| Snooze 30 minutes | mutes everything for 30 minutes; the status shows when it ends | resumes now | `POST /mute` scope `all`; ends back on any standing mute |
| Open dashboard… | | | opens the [dashboard](#dashboard) |
| Install / Uninstall Command Line Tool… | | | see [Command line tool](#command-line-tool) |
| About Ecko Menu | | | shows the app's version |

The last audible choice cannot be turned off: with only text-to-speech or only audio feedback on,
that switch is greyed out, and Audio is the switch for no sound at all. While Audio is off the app
remembers which of the two were on and restores them. A snooze over a mute you already had on
quiets everything while it runs, then returns to that mute: a microphone mute survives a
30-minute snooze, and so does a voice mute. When Ecko stops answering, the menu says so and
points to `cli/ecko doctor`; an error from a change stays visible for at least a minute. Quitting the menu bar app leaves the
daemon running. Turning Ecko off leaves the icon in place, with the status Off. The app is ad-hoc
signed for this Mac only and lives at `~/Library/Application Support/ecko/Ecko.app`, started
by LaunchAgent `com.ecko.menu`. `cli/ecko uninstall` removes it too.

### Command line tool

The app carries the `ecko` command. **Install Command Line Tool…** in its menu links it onto
your PATH, the way VS Code or Docker do; the same script runs from a terminal:

```bash
cli/ecko cli install         # or: npx agent-echo cli install
cli/ecko cli status
cli/ecko cli uninstall
```

The link goes to `/usr/local/bin/ecko` when that folder is writable, otherwise to
`~/.local/bin/ecko` when that folder is on your PATH, otherwise the app asks for an
administrator password (the terminal command exits 77; rerun it with `sudo`). `--prefix DIR`
picks the folder. It points at the copy of Ecko the app was built from, so `ecko` runs the
same `cli/ecko` commands as the checkout or `npx agent-echo`; there is no second installer. It
never replaces a file that is not Ecko's, including the `ecko` link an `npm install -g agent-echo` creates.
`cli/ecko uninstall` removes the link, and `cli/ecko menubar uninstall` removes a link left
pointing into the removed app.

## Dashboard

```bash
cli/ecko dashboard           # open http://localhost:3246/ in the browser
cli/ecko dashboard --print   # print the URL without opening it
```

The daemon serves a local control page on its own port.

| Light | Dark |
| --- | --- |
| ![Ecko dashboard in light mode with the Right now card, Sound and alerts, Quiet time, Replay, and Voices](assets/screenshots/dashboard-light.png) | ![The same dashboard in dark mode](assets/screenshots/dashboard-dark.png) |

From it you can:

- see what Ecko is doing right now (speaking, sounds only, silent, muted, snoozed, or not
  running), with one main action for that state;
- under **Sound and alerts**, in the same order as the menu bar: turn macOS banners on or off,
  pick how Ecko sounds (Speak, Sounds only, or Silent), turn audio feedback on or off, and turn
  the voice-ask microphone on or off;
- under **Quiet time**, mute everything, only the spoken voice, or only the microphone until you
  turn it back on, or snooze for a quick pick, a length of time, or until a date and time;
- replay recent lines and list the configured voices;
- read your `config.json` with secret-looking keys redacted. `.env` is never read.

Each click shows a short confirmation. The page updates live: a change from the menu bar, the
CLI, or another session shows up within a moment, through
[`GET /events`](http-api.md#get-events), so the page never needs a reload.

![The dashboard while snoozed: the Right now card reads Snoozed with the time it ends](assets/screenshots/dashboard-snoozed-light.png)

Snooze on the dashboard is the same machine-wide mute as `cli/ecko mute`, so it covers every agent
at once. Like the menu bar, a snooze over a standing mute returns to that mute when it ends.

The page answers only loopback requests addressed to `localhost` or `127.0.0.1` on the daemon's
port, and its buttons reject requests from other browser origins. That is a guard, not a login:
any local process can still call the same endpoints. Details:
[Dashboard and the same-origin guard](http-api.md#dashboard-and-the-same-origin-guard).

### Themes

The dashboard has four themes: Neutral (the default), High contrast, Cool slate, and Warm amber.
Each comes in light and dark; light or dark follows your system setting until you pick one, and
the browser remembers your choice.
