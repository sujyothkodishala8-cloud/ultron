# ULTRON — personal command centre

A private, local-first personal command centre built for its creator, styled after the crimson
ULTRON HUD reference: a glowing crimson particle orb in the middle, system vitals and today's
agenda on the left, daily focus and a weather briefing on the right, and a personal AI
assistant behind it.

It is a plain static site (HTML + CSS + JS, no build step, no dependencies, no trackers).
All of your data (tasks, agenda, stats, chat history, settings) stays in this browser's
`localStorage`.

## Identity — from the ULTRON reference (doc image 1)

- **Header** — bold glowing `ULTRON` wordmark with `ARTIFICIAL INTELLIGENCE // VERSION 7.0`.
- **Orb core** — the crimson particle-sphere orb sits at the centre with the reference's
  HUD around it: thick segmented arc bands (a few blocks lit), a bright segmented ring, tick
  rings, curved arc text and an amber scanner sweep. No text in the middle. Tap the orb to talk.
- **Quote bar** — "There are no strings on me. Only calculations. — ULTRON" under the core.
- **Red line-HUD panels** — small tracked red titles with a red block marker, thin crimson
  frames, hot-red alert tones instead of magenta.
- **Circular icon dock** — the app launcher is a row of round red icon buttons.
- **Footer** — `ULTRON OS v7.0`.

## Run it

Double-click **`start-ultron.bat`**, or from this folder:

```
python serve.py
```

It starts a local server on `http://localhost:8081/` (next free port if 8081 is taken) and
opens it in your default browser. Keep the terminal window open while you use it.
Chrome or Edge is recommended for voice input; a secure `localhost` origin is required for
the microphone.

> Opening `index.html` directly by double-click mostly works too, but microphone access and
> some AI endpoints are more reliable through `serve.py`.

## First run - generic by default

Nothing personal is baked in. `config.js` (and the built-in `DEFAULTS`) ship with **no name,
no city, and only generic starter shortcuts** (plain sites like YouTube, GitHub, Gmail, Maps
and Spotify). The first time you open the dashboard, a small **First-run setup** dialog asks
what to call you and which city to use for weather - both optional:

- Fill them in and press **Start** - the city is looked up with Open-Meteo (no account) and
  stored only in this browser; or
- press **Skip for now** to keep the fully generic defaults.

Until a city is set, the weather tile reads `SET LOCATION`, clicking the weather pill opens
Settings instead of fetching, and the `weather` / `brief me` replies say no city is set yet.
The top-bar greeting uses "sir" when no name is given. You can change your name, city, AI
provider, launcher tiles, quick links and add-ons any time from the **gear icon**; the setup
answer itself is remembered per browser (`ultronSetupV1`) and **Reset to defaults** keeps it.

## Connect Gemini (default AI provider)

**Chat is ready out of the box.** Each dashboard ships with its own built-in Gemini key in
`config.js` (`gemini.apiKey`), so Google Gemini is the default provider and anyone who opens
the local link or the GitHub Pages site can type a question straight away - no key entry
needed. The built-in key is public (it is part of a static web page), so treat it as shared:
if it is ever abused or runs out of quota, replace or rotate it at
<https://aistudio.google.com/apikey>.

To use **your own** key instead:

1. Get a free API key from Google AI Studio: <https://aistudio.google.com/apikey>
2. In the dashboard, click the **gear icon** (top right) → **02 AI Core**.
3. Provider is already **Google Gemini**. Paste your key into **Gemini API key**.
4. Press **Test** - it checks the key and model and tells you if anything is wrong.
5. Press **Save changes**. The vital changes to `GEMINI READY`.

Keys entered in Settings live only in this browser profile and are sent directly to Google's
`generativelanguage.googleapis.com` endpoint. Clearing the field, or having an older saved
settings entry with a blank key, falls back to the built-in key in `config.js`; the built-in
key itself is used for everyone until you change it there.

- Default model: `gemini-3.1-flash-lite`.
- If the chosen model is retired (HTTP 404), overloaded (HTTP 429 / 5xx), fails to connect,
  or stalls for 25 seconds before any text arrives, ULTRON automatically retries the next model:
  `gemini-flash-lite-latest`, then `gemini-3.5-flash-lite`.

## Other AI providers

In settings → **Provider** you can switch between:

| Provider | Notes |
| --- | --- |
| **Google Gemini** | Cloud, default - uses the built-in key out of the box (or your own, above). |
| **Local Ollama** | Fully private, runs on this PC. Default `http://127.0.0.1:11434`, model `qwen3.5:4b`. Use **Scan** to list installed models. If the browser reports a connection/CORS error, restart Ollama with `OLLAMA_ORIGINS=*` (or `OLLAMA_ORIGINS=http://localhost:8081`). |
| **OpenAI-compatible API** | Any `/chat/completions` endpoint (OpenAI, OpenRouter, Groq, LM Studio, …). Needs base URL, model and key. |
| **Offline** | No AI at all — local commands still work. |

The dashboard also works fully while the AI core is offline or has no key: all local
commands are handled in the browser.

## Local commands (always work)

Type them in the command console (press `/` or click the orb) or say them after tapping the orb:

- `brief me` — greeting, weather, agenda and task summary
- `add task ...` / `remind me to ...` — add to the priority queue
- `my tasks`, `complete 1`, `delete 2`, `clear done` — manage tasks
- `what's on my schedule` / `agenda` — today's agenda
- `add block Deep work at 10:00` / `schedule a meeting with team at 4:30 pm` — add a block
- `start a 25 minute focus session`, `cancel focus` — focus timer
- `weather`, `time` — quick facts
- `system status`, `cpu`, `memory`, `battery` — live machine data from the local bridge
- `show calendar`, `notifications`, `clear notifications`, `enable desktop notifications`
- `open notepad`, `launch calculator`, `open vs code`, `open terminal`, `open files`,
  `open browser`, `open spotify`, `open settings` — desktop apps (through the local bridge)
- `open youtube`, `open github`, `open my site`, `search for ...` — open quick links and any
  custom "Website link" launcher tile by name (edit them in Settings → Shortcuts & add-ons)
- `open settings`, `help`, `stop`

Anything else goes to the AI core. ULTRON also receives a live snapshot (time, weather,
agenda, tasks, timer, CPU/RAM) with each AI request so it can answer questions about your day.

## New in v5 — the extra modules

- **Voice + AI chat** — click the orb to talk, press `/` to type; local commands always work,
  anything else goes to Gemini / Ollama / any OpenAI-compatible endpoint / offline.
- **Orb with arc rings** — the particle core stays in the middle (no text in the centre);
  segmented arc bands, tick rings, an amber scanner sweep and curved arc text circle it.
- **Date & calendar** — the date under the clock, the `Agenda | Calendar` tabs, and the
  `show calendar` command open a month view. Pick any day to see its agenda; `+ Block` adds
  the block to the selected day. Dots mark days that have blocks.
- **Live weather** — Open-Meteo in the Daily Briefing panel and the top-bar pill.
- **System information** — host, OS, host uptime and display under System Vitals.
- **CPU & RAM monitor** — live CPU load, memory used/total and battery, polled every 2 s
  from `GET /api/system` on the local bridge (`serve.py`).
- **App launcher** — the dock under the orb launches allow-listed desktop apps through
  `POST /api/launch`. Browser and Spotify fall back to a new tab when the bridge is offline.
- **Notifications** — the bell in the top bar opens the notification centre (unread badge,
  mark all read, clear). Desktop alerts use the browser Notification API; the bell footer or
  settings → Voice & sound enables them. Alerts fire for focus-timer completion, agenda
  blocks starting, low battery (≤ 20 %) and a test alert.

The bridge only listens on `127.0.0.1`, checks the request origin, and only launches apps
from a fixed allow-list with `{"id": "notepad"}`-style calls (never a shell). If you open
`index.html` without `serve.py`, the dashboard still works: CPU/RAM show "bridge offline"
and the launcher uses browser-tab links where available.

## Make it yours — shortcuts & add-ons

Open the **gear icon → 04 Shortcuts & add-ons**. Everything there is saved in this browser
(`ultronConfigV1`) and overrides the defaults.

- **Launcher tiles** — rename a tile, pick its icon, choose what it launches, reorder it with
  the arrows, remove it, or **+ Add tile** for a new one. Each tile is either:
  - a **desktop app** from the bridge's fixed allow-list (Browser, VS Code, Terminal, Files,
    Notepad, Calculator, Spotify, PC Settings, Task Manager, Paint, Command Prompt, PowerShell),
    with an optional fallback link that opens in a new tab when the bridge is offline; or
  - a **Website link** that opens in a new tab directly (no bridge call at all).

  Up to 16 tiles. Link-tiles answer to their labels in voice/chat too (e.g. `open docs`).
- **Quick links** — add, rename, re-point or remove the links used by `open <name>` in voice and
  chat (e.g. `open github`, `open my site`). Up to 24 links; names are case-insensitive.
- **Add-on switches** — hide the app launcher dock and/or the quick command chips in Daily
  Briefing.

Links are normalised to `https://` and only `http(s)` URLs are kept; anything else is skipped
with a warning. **Reset to defaults** restores `config.js` values.

Permanent defaults can also be set in `config.js` using the same shape as `DEFAULTS` in
`app.js`: `launcher: [{ id, label, icon, url? }]` (use an `id` starting with `link-` plus a
`url` for a website tile), `quickLinks: { name: "https://…" }`, and
`addons: { launcher: true, quickCommands: true }`.

## Using the interface

- **Orb** — click/tap the orb to talk (speech recognition). Tap again to stop listening; tap while it
  is speaking to interrupt. Orb states: `VOICE LINK READY`, `VOICE LINK ONLINE`,
  `PROCESSING REQUEST`, `VOICE LINK ACTIVE`, `CORE LINK TROUBLE`.
- **`/`** — open the command console from anywhere and type. `Enter` sends, `Shift+Enter`
  adds a line, `Esc` stops listening/generation/speech or closes the console.
- **Tasks** — click the circle to complete, hover and click × to delete. History is tracked
  as a 7-day completion sparkline.
- **Agenda** — `+ Block` adds a block; the active block is highlighted and "Up Next" shows a
  countdown.
- **Focus timer** — shows a chip above the orb state; plays a chime and ULTRON announces the
  end. (The chip's × cancels it.)
- **Weather** — live from Open-Meteo (no key) for the city in settings; click the weather pill
  in the top bar to refresh. If offline, the last reading is kept for the session.
- **Speaker button** — mutes/unmutes spoken replies. Sound effects and voice options are in
  settings → Voice & sound.
- **Vitals** — Uplink (network), AI Core (click to re-check), Voice (browser speech support),
  Power (battery, when the browser exposes it).

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Dashboard markup: top bar, three-column grid, command console, settings dialog. |
| `styles.css` | All styling, responsive layout (desktop → tablet → phone), reduced-motion support. |
| `app.js` | Orb canvas animation, clock, weather, vitals, agenda, tasks, timer, speech, chat, local commands, AI providers, settings. |
| `config.js` | Default configuration (owner, location, provider, models, voice, quick links). Launcher tiles and add-on switches start from `DEFAULTS` in `app.js`. |
| `serve.py` / `start-ultron.bat` | Local static server + launcher + local bridge (`/api/system`, `/api/launch`). |
| `icon.svg` | Favicon / hexagon mark. |

Settings saved through the gear dialog are stored in `localStorage` under `ultronConfigV1`
and override `config.js` (including your edited launcher tiles, quick links and add-on
switches). Other keys: `ultronTasksV1`, `ultronAgendaV1`, `ultronStatsV1`,
`ultronChatV1`, `ultronWeatherV1`, `ultronNotifV1`. **Reset to defaults** in settings restores
`config.js` values but keeps your tasks, agenda and chat.

## Privacy

- No analytics, telemetry or external scripts beyond Google Fonts (with system fallbacks).
- Network calls: Open-Meteo (weather + city search), Google Fonts, and whichever AI provider
  you enable. Gemini is enabled by default with the built-in shared key in `config.js`, so
  chat prompts go to Google unless you switch to Ollama or Offline in Settings.
- Chat history and tasks never leave this browser unless they are included in a prompt you
  send to a cloud AI provider.
- The built-in Gemini key in `config.js` is public by design (it ships with the static site).
  Never put a secret key you want to keep private in this folder.

## Troubleshooting

- **"No Gemini API key" / "Google rejected the key"** — paste the key in settings and press
  Test; make sure there is no stray space and that the key is enabled for the Generative
  Language API in your Google AI Studio project.
- **Quota / rate limit (429)** — Gemini's free tier has per-minute limits; wait a moment or
  pick a lighter model such as `gemini-2.5-flash-lite`.
- **Voice button does nothing / microphone blocked** — use Chrome or Edge at
  `http://localhost:8081/`, click the site-controls icon in the address bar and allow
  Microphone. Speech recognition also needs an internet connection.
- **Ollama unreachable** — make sure the Ollama app is running, the URL is right, and restart
  Ollama after setting `OLLAMA_ORIGINS`. First request after a restart can take 10–30 s while
  the model loads.
- **Weather unavailable** — check the connection, then click the weather pill in the top bar.
