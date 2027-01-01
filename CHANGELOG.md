# Changelog

All notable changes to **I am over 50 years old and I need large print**, newest first.
Version numbers are the appstore releases; dates are UTC.

## 0.9.6 — 2027-01-01

New
- **Intro animation when the face comes back on screen** — first launch after install, back from an app or the timeline, or a notification just dismissed (`AppFocusService.did_focus`). Seven frames, 70 ms apart (~0.5 s), easing out: the **weather icon drops in from the top** (it comes out from behind the steps row, which repaints a background band over it), the **clock slides in from the left**, and the **next event rises from the bottom**. The temperature and condition line stay still, and nothing animates between appearances.
- Store description mentions the animation.

## 0.9.5 — 2027-01-01

New
- **Place name in the weather line**: `Houston - Cloudy`. When the line does not fit, the place is shortened with `…` (on a whole character) and the condition always stays whole; if not even one letter of the place fits, only the condition shows.
- **Weather source setting**: *Pebble app* (the default — the weather plugin configured in the Pebble app, first saved location, with its place name) or *Open-Meteo* (api.open-meteo.com for the phone's GPS position, rounded to 2 decimals; no place name; WMO weather codes mapped onto the same vector icons, day/night from `is_day`; sunrise/sunset feed the Light/Dark switch). Open-Meteo credit is in the settings page and the store listing: weather data by Open-Meteo.com, CC BY 4.0.
- Night wording: at night `Sunny` reads `Clear` (`Mostly sunny` → `Mostly clear`, `Partly sunny` → `Partly cloudy`), since the icon already shows a moon.
- Weather refresh: the watch asks the phone at :00 and :30 (`W_REFRESH`); the phone answers at most every 10 minutes and also polls every 30 minutes on its own.

Fixed
- **Message ping-pong between watch and phone** (present since 0.9.2): the watch repeats its 12/24 style after every message it receives, and the phone replied to each one by resending the next event — about 130 messages in 40 seconds. The phone now answers only a real change of the 12/24 style.

Changed
- **Next calendar event**: always two centred lines (when above in the accent colour, title below) in Nimbus Sans Narrow 24 px, with 7 px of air above and below including descenders. A title too wide for that size falls back to the two-line 24 px Gothic wrap.
- The settings preview draws the event the same way, and the weather line with the place name.

## 0.9.4 — 2026-12-31

- Event faces reduced to 38 / 34 / 30 px; one big line only when it fits with ~4 px of air at each side, otherwise stacked. Only the 30 px face stacks: two 34 px lines with a descender need 59 px in a 58 px slot.
- Store screenshots redrawn for the new event layout.

## 0.9.3 — 2026-12-31

- Time and date moved up ~16 px so the next-event slot is two lines tall.
- Short event titles drawn in a large condensed face (Nimbus Sans Narrow); long ones wrap onto two lines in the usual 24 px Gothic.
- Each clock font got its own measured `CLOCK_Y`, so Narrow no longer clipped the date.

## 0.9.2 — 2026-12-30

- Calendar event time follows the clock's 12/24 setting, including when Clock is set to Watch (the watch sends `W_CLK24`).

## 0.9.1 — 2026-12-30

- First public release: large-print watchface for Pebble Time 2 (`emery`), five clock fonts, steps and battery, weather and next calendar event from Pebble plugin sources, nine colour schemes plus custom colours, Light/Dark switch, settings page with live preview.
