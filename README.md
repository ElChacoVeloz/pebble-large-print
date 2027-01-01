# I am over 50 years old and I need large print

A watchface for **Pebble Time 2** (`emery`, 200×228) built for one thing: reading the time without reaching for your glasses.

**On the Pebble appstore:** <https://apps.rebble.com/d85befe670dc4e4398769c2d>  
**What changed in each version:** [CHANGELOG.md](CHANGELOG.md)

![Screenshots](store/screenshots/emery_1.png) ![Light theme](store/screenshots/emery_2.png) ![Paper theme](store/screenshots/emery_3.png) ![Phosphor theme](store/screenshots/emery_4.png) ![Blueprint theme](store/screenshots/emery_5.png)

## What it shows

```
 7421 STEPS    78% [|||| ]      steps today + battery graph
   (icon) 13°C                 weather icon + temperature
     Partly cloudy              condition
        8:15                    time, huge
     Tue Dec 29  AM             date (+ AM/PM when 12-hour)
 ───────────────────────────
    8:45 AM                    next event, short: two big stacked lines
    Dentist                    (one big line when it fits with air to spare;
                               a long title wraps onto two 24 px lines)
```

- **The time, big.** Five clock faces (Bold, Narrow, Serif, Mono, Light), each sized as large as the 200-pixel screen allows while still fitting `11:50`. The tallest, Narrow, draws the digits 72 pixels high.
- **A short welcome animation** whenever the face comes back on screen (first launch, back from an app or the timeline, a notification dismissed): the weather icon drops in from the top, the clock slides in from the left and the next event rises from the bottom — seven frames over ~0.5 s, triggered by `AppFocusService`'s `did_focus`.
- **Steps + battery**, read on the watch itself (Health API / `BatteryStateService`) — no phone needed. The battery icon goes amber at ≤ 40 % and red at ≤ 20 %.
- **Weather** with the place name: `Houston - Cloudy` (the place is shortened with `…` first if the line is tight; the condition stays whole). Vector-drawn icon with day and night variants, temperature in °C or °F. Two sources, picked in settings: the Pebble app's `weather/location` plugin (default, brings the place name) or [Open-Meteo](https://open-meteo.com/) for the phone's location (no place name; weather data by Open-Meteo.com, CC BY 4.0). At night `Sunny` reads `Clear`.
- **Next calendar event**, from `calendar/event`: `Today` / `Tomorrow` / weekday + time, in the same 12/24-hour style the clock is showing (the watch reports its setting to the phone). The event slot is two centred lines in Nimbus Sans Narrow 24 px: the when on the first line (accent colour), the title on the second, with 7 px of air above and below, descenders included. A title too wide for that size drops to the usual 24 px Gothic and wraps onto both lines. All-day events can be shown or skipped.
- **Nine colour schemes** (Original, Light, Dark, Paper, Phosphor, Amber CRT, Night shift, Blueprint, High vis) plus custom colours.
- **Light/Dark switch**: flips between the Light and Dark schemes at sunrise/sunset (from the weather plugin) or at two times you set.

![Banner](store/banner.png)

## How it gets its data

The watch has no network. `src/pkjs/index.js` runs in the Pebble mobile app and reads the app's **plugin sources** (needs Pebble app 2.0.0 or later), or Open-Meteo for the weather when that source is chosen in settings:

| Source | Properties used |
|---|---|
| `weather/location` | `name` (place), `temperature`, `condition`, `condition_code`, `sunrise`, `sunset` |
| `api.open-meteo.com` (optional weather source) | `current=temperature_2m,weather_code,is_day`, `daily=sunrise,sunset` for `navigator.geolocation`, 2-decimal coordinates |
| `calendar/event` | `name`, `starts_at`, `all_day`, `calendar` (up to 10 instances; the face picks the first one it wants) |

No accounts, no API keys, no server of ours. The only permissions asked are **Location** and **Calendar**; without them the face still shows time, date, steps and battery.

Two details worth knowing if you write your own face:

- An all-day event's `starts_at.timestamp` is midnight **UTC** of the local date (the phone app anchors it that way), so it must be read with `getUTC*` — reading it as local time lands on the previous day.
- All-day events sort before timed ones, so with *All-day events: Skip* the JS filters them out of the list and takes the next timed event.

## Settings

Configured from the Pebble app → the watchface → Settings. The page is embedded in the app as a `data:` URI (`src/pkjs/settings.js`), talks to the PKJS side with `Pebble.sendMessage` / `configmessage`, and shows a live preview of the face itself (300×342, 1.5× the real screen).

| Setting | Options |
|---|---|
| Weather source | Pebble app (default) / Open-Meteo |
| Temperature | Celsius / Fahrenheit |
| Clock font | Bold, Narrow, Serif, Mono, Light |
| Clock | Watch setting, 12 h, 24 h |
| All-day events | Show / Skip |
| Light/Dark switch | Off, Sunrise/Sunset, Times (light at / dark at, overnight windows OK) |
| Colour preset | 9 schemes + Custom |
| Colours | Background, Text, Accent, Weather (snapped to the 64-colour Pebble palette) |

Colours, clock font and the light/dark schedule are stored on the watch with `persist`, so they survive a reboot with no phone around; the Light/Dark decision is re-evaluated by the watch on every minute tick, so it still flips at dawn with the phone asleep.

## Build

Needs the [Pebble SDK](https://developer.rebble.com/sdk/) and the `pebble` CLI.

```bash
pebble build                                   # -> build/gridface.pbw
pebble install --emulator emery --vnc
pebble screenshot --emulator emery --vnc --no-open shot.png
```

The emulator serves the built-in plugin sources from fixtures. `test/fixtures-houston.json` has a sample (weather plus one event); the emulator re-reads it live, so conditions and events can be changed without rebuilding:

```bash
export PYPKJS_PLUGIN_FIXTURES=$PWD/test/fixtures-houston.json
pebble install --emulator emery --vnc
pebble emu-steps --emulator emery --vnc 7421
pebble emu-battery --emulator emery --vnc --percent 78
pebble emu-set-time --emulator emery --vnc "08:15:00"
```

The emulator reports 0 steps (no Health data); to check that layout, build a temporary binary with `s_steps` forced. `pebble send-app-message` only accepts numeric keys, so settings are best exercised from the settings page (`pebble emu-app-config --emulator emery`).

## Layout

```
src/c/main.c           watch side: drawing, health, battery, theme switching
src/pkjs/index.js      phone side: plugin subscriptions, app messages
src/pkjs/settings.js   themes, presets and the embedded settings page
resources/fonts/       five clock faces, temperature type, three next-event sizes (small subsets)
resources/images/      menu_icon.png (25x25 — the largest the SDK allows)
store/                 appstore listing: description, banner (720x320), icons, screenshots
test/                  sample plugin fixtures for the emulator
```

## Credits and licence

Code is MIT — see [LICENSE](LICENSE).

The bundled fonts keep their own licences: DejaVu Sans / Serif / Sans Mono (Bitstream Vera / DejaVu licence) and Nimbus Sans Narrow from the URW base35 set (AGPL-3 with font exception).

## Changelog

See [CHANGELOG.md](CHANGELOG.md). Newest entries: 0.9.6 adds the intro animation; 0.9.5 adds the place name to the weather line, the Open-Meteo weather source and the night wording fix, and fixes a watch↔phone message ping-pong present since 0.9.2.
