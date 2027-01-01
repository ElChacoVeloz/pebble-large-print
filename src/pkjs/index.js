// "I am over 50 years old and I need large print" — phone side.
//
// No home network, no API keys. The calendar always comes from the Pebble
// mobile app's plugin sources; the weather from one of two places, picked in
// settings:
//   plugin     weather/location -> temperature, condition, code, sunrise/sunset,
//              name (the first location saved in the Pebble app's Weather)
//   openmeteo  api.open-meteo.com for the phone's GPS position (no place name)
//   calendar/event -> instances[0] is the next event

var settingsPage = require('./settings.js');

var SETTINGS_KEY = 'largeprint:settings';

var MAX_DESC = 24;
var MAX_TITLE = 40;

var snapshot = {
  WX_TEMP: '--\u00b0C',
  WX_DESC: '',
  WX_ICON: 'unknown',
  EV_T: '',
  EV_TI: '',
  EV_CAL: '',
  UPDATED: '',
  ERR: ''
};
var lastTemperature = null;   // kept so a unit change redraws without waiting
var watch24 = true;           // the watch reports its own 12/24 setting (W_CLK24)
var settings = loadSettings();
var pending = null;
var subscriptions = [];
var sun = { rise: null, set: null };
var weatherSub = null;        // the weather/location subscription, when it is the source
var omTimer = null;
var omLast = 0;               // ms of the last Open-Meteo request

var OM_EVERY_MS = 30 * 60 * 1000;
var OM_MIN_GAP_MS = 10 * 60 * 1000;

function log(m) { console.log('[LargePrint] ' + m); }

function pad(n) { return (n < 10 ? '0' : '') + n; }

function nowHM() {
  var d = new Date();
  return d.getHours() + ':' + pad(d.getMinutes());
}

/** Shorten to at most `max` UTF-8 bytes without splitting a character. */
function clipBytes(s, max) {
  s = String(s == null ? '' : s);
  var out = '', used = 0;
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    var code = s.charCodeAt(i);
    if (code >= 0xD800 && code <= 0xDBFF && i + 1 < s.length) ch += s.charAt(++i);  // surrogate pair
    var bytes = unescape(encodeURIComponent(ch)).length;
    if (used + bytes > max) break;
    out += ch; used += bytes;
  }
  return out;
}

function clip(s, n) {
  s = String(s == null ? '' : s);
  return s.length > n ? s.slice(0, n - 1) + '.' : s;
}

function text(property, shape) {
  var payload = property && property[shape];
  return payload && payload.text ? payload.text : '';
}

// Any shape of a reading is the same value, so take whichever the plugin sent.
function anyText(property) {
  return text(property, 'shortText') || text(property, 'longText');
}

/** The reading in Celsius, whatever units the phone reports; null if unreadable. */
function toCelsius(property) {
  var n = property && property.numericValue;
  if (n && typeof n.value === 'number') {
    return (n.unit === '\u00b0F') ? (n.value - 32) * 5 / 9 : n.value;
  }
  var t = anyText(property);        // e.g. "18°C" when there is no numericValue
  var m = /(-?\d+(?:\.\d+)?)\s*\u00b0?\s*([CF])?/.exec(t || '');
  if (!m) return null;
  var v = parseFloat(m[1]);
  return m[2] === 'F' ? (v - 32) * 5 / 9 : v;
}

/** Printed in the unit the settings page asked for. */
function formatTemp(celsiusValue) {
  if (celsiusValue === null || celsiusValue === undefined) {
    return '--\u00b0' + (settings.units === 'F' ? 'F' : 'C');
  }
  if (settings.units === 'F') {
    return Math.round(celsiusValue * 9 / 5 + 32) + '\u00b0F';
  }
  return Math.round(celsiusValue) + '\u00b0C';
}

/**
 * The Pebble app names the clear-sky code "Sunny" around the clock; at night
 * the icon is already a moon, so say "Clear" (and "Mostly clear", ...) too.
 */
function nightWording(desc, night) {
  if (!night) return desc;
  return String(desc)
    .replace(/^Sunny$/i, 'Clear')
    .replace(/^Mostly sunny$/i, 'Mostly clear')
    .replace(/^Partly sunny$/i, 'Partly cloudy')
    .replace(/\bsunny\b/gi, 'clear')
    .replace(/^./, function (c) { return c.toUpperCase(); });
}

/** Daylight decides sun vs moon; fall back to the clock if the plugin is quiet. */
function isNight(now) {
  if (sun.rise !== null && sun.set !== null) {
    return now < sun.rise || now >= sun.set;
  }
  var h = new Date().getHours();
  return h < 7 || h >= 19;
}

function push() {
  if (pending) return;
  pending = setTimeout(function () {
    pending = null;
    snapshot.UPDATED = nowHM();
    Pebble.sendAppMessage(snapshot, function () {}, function (e) {
      log('sendAppMessage failed: ' + JSON.stringify(e));
    });
  }, 200);
}

// ------------------------------------------------------------------ weather

function onWeather(envelope) {
  var place = envelope.instances && envelope.instances[0];
  if (!place) {
    snapshot.ERR = 'No weather location';
    push();
    return;
  }
  var p = place.properties;
  var stamp = function (name) {
    var v = p[name] && p[name].timestamp;
    return v && typeof v.value === 'number' ? v.value : null;
  };
  sun.rise = stamp('sunrise');
  sun.set = stamp('sunset');

  var code = anyText(p.condition_code) || 'unknown';
  var night = isNight(Date.now() / 1000);

  snapshot.ERR = '';
  lastTemperature = toCelsius(p.temperature);
  snapshot.WX_TEMP = formatTemp(lastTemperature);
  snapshot.WX_DESC = clip(nightWording(anyText(p.condition) || code.replace(/_/g, ' '), night), MAX_DESC);
  snapshot.WX_LOC = clipBytes(anyText(p.name), 31);  // fits char loc[32]; the watch shortens it to fit
  snapshot.WX_ICON = night ? code + '-night' : code;
  dayNightTheme();        // sunrise/sunset may have moved with the new reading
  push();
}

// ------------------------------------------------------------- open-meteo

/**
 * WMO weather codes (Open-Meteo's weather_code) -> the condition line and a
 * code whose words the watch's icon picker understands (sun, partly, cloud,
 * fog, drizzle/rain, snow, rain_and_snow, thunder).
 */
var WMO = {
  0: ['Clear', 'clear'], 1: ['Mainly clear', 'clear'], 2: ['Partly cloudy', 'partly_cloudy'],
  3: ['Overcast', 'cloudy'], 45: ['Fog', 'fog'], 48: ['Rime fog', 'fog'],
  51: ['Light drizzle', 'drizzle'], 53: ['Drizzle', 'drizzle'], 55: ['Heavy drizzle', 'drizzle'],
  56: ['Freezing drizzle', 'rain_and_snow'], 57: ['Freezing drizzle', 'rain_and_snow'],
  61: ['Light rain', 'light_rain'], 63: ['Rain', 'rain'], 65: ['Heavy rain', 'heavy_rain'],
  66: ['Freezing rain', 'rain_and_snow'], 67: ['Freezing rain', 'rain_and_snow'],
  71: ['Light snow', 'light_snow'], 73: ['Snow', 'snow'], 75: ['Heavy snow', 'heavy_snow'],
  77: ['Snow grains', 'light_snow'],
  80: ['Light showers', 'rain_showers'], 81: ['Showers', 'rain_showers'], 82: ['Heavy showers', 'heavy_rain'],
  85: ['Snow showers', 'snow'], 86: ['Heavy snow showers', 'heavy_snow'],
  95: ['Thunderstorm', 'thunderstorm'], 96: ['Thunderstorm, hail', 'thunderstorm'],
  99: ['Thunderstorm, hail', 'thunderstorm']
};

/** Open-Meteo's answer -> the same snapshot fields the plugin fills. */
function onOpenMeteo(data) {
  var cur = data && data.current;
  if (!cur || typeof cur.temperature_2m !== 'number') {
    snapshot.ERR = 'Weather: bad reply';
    push();
    return;
  }
  var daily = data.daily || {};
  sun.rise = (daily.sunrise && typeof daily.sunrise[0] === 'number') ? daily.sunrise[0] : null;
  sun.set = (daily.sunset && typeof daily.sunset[0] === 'number') ? daily.sunset[0] : null;
  var w = WMO[cur.weather_code] || ['Unknown', 'unknown'];
  var night = (cur.is_day === 0 || cur.is_day === 1) ? cur.is_day === 0 : isNight(Date.now() / 1000);

  snapshot.ERR = '';
  lastTemperature = cur.temperature_2m;          // asked for in Celsius
  snapshot.WX_TEMP = formatTemp(lastTemperature);
  snapshot.WX_DESC = clip(w[0], MAX_DESC);
  snapshot.WX_LOC = '';                          // Open-Meteo has no place names
  snapshot.WX_ICON = night ? w[1] + '-night' : w[1];
  dayNightTheme();
  push();
}

function fetchOpenMeteo(lat, lon) {
  // Two decimals (~1 km) is plenty for weather and keeps the exact spot private.
  var url = 'https://api.open-meteo.com/v1/forecast' +
    '?latitude=' + lat.toFixed(2) + '&longitude=' + lon.toFixed(2) +
    '&current=temperature_2m,weather_code,is_day' +
    '&daily=sunrise,sunset&forecast_days=1&timezone=auto&timeformat=unixtime' +
    '&temperature_unit=celsius';
  var xhr = new XMLHttpRequest();
  xhr.onload = function () {
    if (xhr.status !== 200) {
      log('open-meteo HTTP ' + xhr.status);
      snapshot.ERR = 'Weather: HTTP ' + xhr.status;
      push();
      return;
    }
    try {
      onOpenMeteo(JSON.parse(xhr.responseText));
    } catch (e) {
      log('open-meteo parse: ' + e);
      snapshot.ERR = 'Weather: bad reply';
      push();
    }
  };
  xhr.onerror = function () {
    log('open-meteo: network error');
    snapshot.ERR = 'Weather: offline';
    push();
  };
  xhr.open('GET', url);
  xhr.timeout = 20000;
  xhr.send();
}

/** Where the phone is, then the weather there. `force` skips the 10-minute gap. */
function refreshOpenMeteo(force) {
  if (settings.wsrc !== 'openmeteo') return;
  var now = Date.now();
  if (!force && now - omLast < OM_MIN_GAP_MS) return;
  omLast = now;
  navigator.geolocation.getCurrentPosition(function (pos) {
    fetchOpenMeteo(pos.coords.latitude, pos.coords.longitude);
  }, function (err) {
    log('geolocation: ' + (err && err.code) + ' ' + (err && err.message));
    snapshot.ERR = (err && err.code === 1) ? 'Weather: no location access' : 'Weather: no location';
    push();
  }, { enableHighAccuracy: false, timeout: 20000, maximumAge: 15 * 60 * 1000 });
}

// ----------------------------------------------------------------- calendar

var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Is the face showing 24-hour time? The Clock setting, or the watch's own. */
function is24h() {
  if (settings.clock === '24') return true;
  if (settings.clock === '12') return false;
  return watch24;
}

/** "19:15" or "7:15 PM", the same way the clock on the face reads. */
function clockTime(start) {
  var h = start.getHours(), m = pad(start.getMinutes());
  if (is24h()) return h + ':' + m;
  var h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return h12 + ':' + m + (h < 12 ? ' AM' : ' PM');
}

/**
 * starts_at reads "8:45" / "All day"; the timestamp says which day that is.
 * Timed events are real instants. All-day events are anchored to midnight UTC
 * of the local date (CalendarPlugin.kt / IosSystemCalendar.anchorAllDayToUtc),
 * so they must be read as a UTC date — reading them locally lands on yesterday.
 */
function eventWhen(p) {
  var shown = anyText(p.starts_at);
  var ts = p.starts_at && p.starts_at.timestamp;
  if (!ts || typeof ts.value !== 'number') return shown;

  var now = new Date();

  if (p.all_day && p.all_day.boolean && p.all_day.boolean.value) {
    var d = new Date(ts.value * 1000);
    var y = d.getUTCFullYear(), m = d.getUTCMonth(), dayOfMonth = d.getUTCDate();
    if (now.getFullYear() === y && now.getMonth() === m && now.getDate() === dayOfMonth) {
      return 'Today';
    }
    var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (tomorrow.getFullYear() === y && tomorrow.getMonth() === m && tomorrow.getDate() === dayOfMonth) {
      return 'Tomorrow';
    }
    return DAYS[d.getUTCDay()];
  }

  var start = new Date(ts.value * 1000);
  var clock = clockTime(start);
  if (start.toDateString() === now.toDateString()) return clock;
  return DAYS[start.getDay()] + ' ' + clock;
}

var calendarEnvelope = null;

/**
 * The plugin sends every upcoming event soonest first. All-day events sort
 * first and would always win the slot, so when the "all-day" switch is off
 * they are skipped and the next event with a time is the one shown.
 */
function pickEvent(envelope) {
  var list = (envelope && envelope.instances) || [];
  for (var i = 0; i < list.length; i++) {
    var p = list[i].properties || {};
    var allDay = !!(p.all_day && p.all_day.boolean && p.all_day.boolean.value);
    if (settings.allday || !allDay) return list[i];
  }
  return null;
}

function onCalendar(envelope) {
  calendarEnvelope = envelope;
  showNextEvent();
}

/** Also called when the switch flips, so the face answers before the next refresh. */
function showNextEvent() {
  var next = calendarEnvelope ? pickEvent(calendarEnvelope) : null;
  if (!next) {
    snapshot.EV_T = '';
    snapshot.EV_TI = '';
    snapshot.EV_CAL = '';
    push();
    return;
  }
  var p = next.properties;
  snapshot.EV_T = clip(eventWhen(p), 12);
  snapshot.EV_TI = clip(anyText(p.name), MAX_TITLE);
  snapshot.EV_CAL = clip(anyText(p.calendar), 24);
  push();
}

// ---------------------------------------------------------------- lifecycle

/** Start whichever weather source the settings ask for, and stop the other. */
function startWeather() {
  if (weatherSub) { weatherSub.unsubscribe(); weatherSub = null; }
  if (omTimer) { clearInterval(omTimer); omTimer = null; }

  if (settings.wsrc === 'openmeteo') {
    log('weather: Open-Meteo');
    refreshOpenMeteo(true);
    // PKJS timers may sleep with the phone; the watch also asks every 30 min (W_REFRESH).
    omTimer = setInterval(function () { refreshOpenMeteo(false); }, OM_EVERY_MS);
    return;
  }
  if (typeof Pebble.subscribeToSource !== 'function') {
    snapshot.ERR = 'Needs Pebble app 2.0';
    push();
    return;
  }
  log('weather: Pebble app plugin');
  weatherSub = Pebble.subscribeToSource({
    category: 'weather',
    item: 'location',
    properties: ['name', 'temperature', 'condition', 'condition_code', 'sunrise', 'sunset'],
    limit: 1,
    onData: onWeather,
    onError: function (err) {
      log('weather/location: ' + err.code + ' ' + err.message);
      snapshot.ERR = 'Weather: ' + err.code;
      push();
    }
  });
}

function subscribe() {
  subscriptions.forEach(function (s) { s.unsubscribe(); });
  subscriptions = [];

  subscriptions.push(Pebble.subscribeToSource({
    category: 'calendar',
    item: 'event',
    properties: ['name', 'starts_at', 'all_day', 'calendar'],
    limit: 10,
    onData: onCalendar,
    onError: function (err) {
      log('calendar/event: ' + err.code + ' ' + err.message);
      snapshot.EV_T = '';
      snapshot.EV_TI = '';
      snapshot.EV_CAL = '';
      push();
    }
  }));
}

// ----------------------------------------------------------------- settings

function loadSettings() {
  var stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {};
  } catch (e) {
    stored = {};
  }
  return {
    preset: stored.preset || settingsPage.DEFAULTS.preset,
    units: stored.units === 'F' ? 'F' : 'C',
    clock: (stored.clock === '12' || stored.clock === '24') ? stored.clock : 'auto',
    font: Math.min(4, Math.max(0, parseInt(stored.font, 10) || 0)),
    allday: stored.allday === true,
    wsrc: stored.wsrc === 'openmeteo' ? 'openmeteo' : 'plugin',
    daynight: (stored.daynight === 'auto' || stored.daynight === 'manual') ? stored.daynight : 'off',
    lightAt: normalizeTime(stored.lightAt, '07:00'),
    darkAt: normalizeTime(stored.darkAt, '19:00'),
    bg: stored.bg, fg: stored.fg, ac: stored.ac, sec: stored.sec
  };
}

/** "07:30" -> 450. */
function toMinutes(hhmm) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return 0;
  return Math.min(23, parseInt(m[1], 10)) * 60 + Math.min(59, parseInt(m[2], 10));
}

function normalizeTime(value, dflt) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ''));
  if (!m) return dflt;
  var h = Math.min(23, parseInt(m[1], 10)), mi = Math.min(59, parseInt(m[2], 10));
  return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
}

/**
 * The light/dark switch: the Light and Dark presets, flipped by the weather
 * plugin's sunrise/sunset (mode 1) or by the two times the user set (mode 2).
 * The watch does the flipping itself each minute, so no timer lives here.
 */
function dayNightTheme() {
  var P = settingsPage.PRESETS, int = settingsPage.toInt;
  snapshot.TH_DN = settings.daynight === 'auto' ? 1 : (settings.daynight === 'manual' ? 2 : 0);
  snapshot.TH_LT = toMinutes(settings.lightAt);
  snapshot.TH_DK = toMinutes(settings.darkAt);
  snapshot.TH_SUNR = sun.rise ? Math.round(sun.rise) : 0;
  snapshot.TH_SUNS = sun.set ? Math.round(sun.set) : 0;
  snapshot.TH_DBG = int(P.light.bg); snapshot.TH_DFG = int(P.light.fg);
  snapshot.TH_DAC = int(P.light.ac); snapshot.TH_DSEC = int(P.light.sec);
  snapshot.TH_NBG = int(P.dark.bg); snapshot.TH_NFG = int(P.dark.fg);
  snapshot.TH_NAC = int(P.dark.ac); snapshot.TH_NSEC = int(P.dark.sec);
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {
    log('could not store settings: ' + e);
  }
}

/** Colours ride along with the next payload; the watch persists them itself. */
function applySettings() {
  var c = settingsPage.colorsOf(settings);
  snapshot.TH_BG = settingsPage.toInt(c.bg);
  snapshot.TH_FG = settingsPage.toInt(c.fg);
  snapshot.TH_AC = settingsPage.toInt(c.ac);
  snapshot.TH_SEC = settingsPage.toInt(c.sec);
  snapshot.TH_CLK = settings.clock === '12' ? 12 : (settings.clock === '24' ? 24 : 0);
  snapshot.TH_FNT = settings.font;
  dayNightTheme();
  snapshot.WX_TEMP = formatTemp(lastTemperature);
  showNextEvent();
  push();
}

Pebble.addEventListener('showConfiguration', function () {
  Pebble.openURL('data:text/html;charset=utf-8,' +
                 encodeURIComponent(settingsPage.page(settings)));
});

Pebble.addEventListener('configmessage', function (e) {
  var message = e.data || {};
  if (message.type === 'get') {
    e.respond({ settings: settings, sunrise: sun.rise, sunset: sun.set });
    return;
  }
  if (message.type === 'set') {
    var incoming = message.settings || {};
    var oldSource = settings.wsrc;
    settings = {
      preset: incoming.preset || 'original',
      units: incoming.units === 'F' ? 'F' : 'C',
      clock: (incoming.clock === '12' || incoming.clock === '24') ? incoming.clock : 'auto',
      font: Math.min(4, Math.max(0, parseInt(incoming.font, 10) || 0)),
      allday: incoming.allday === true,
      wsrc: incoming.wsrc === 'openmeteo' ? 'openmeteo' : 'plugin',
      daynight: (incoming.daynight === 'auto' || incoming.daynight === 'manual') ? incoming.daynight : 'off',
      lightAt: normalizeTime(incoming.lightAt, '07:00'),
      darkAt: normalizeTime(incoming.darkAt, '19:00'),
      bg: incoming.bg, fg: incoming.fg, ac: incoming.ac, sec: incoming.sec
    };
    saveSettings();
    applySettings();
    if (settings.wsrc !== oldSource) {
      snapshot.WX_LOC = '';
      startWeather();
    }
    log('settings: ' + settings.preset + ' / \u00b0' + settings.units +
        ' / clock ' + settings.clock + ' / weather ' + settings.wsrc);
    e.respond({ ok: true });
    return;
  }
  e.respond({ error: 'unknown message type' });
});

// The watch tells us its own 12/24 setting so the event time can match the clock.
Pebble.addEventListener('appmessage', function (e) {
  var payload = (e && e.payload) || {};
  if (payload.W_REFRESH) refreshOpenMeteo(false);
  if (payload.W_CLK24 === undefined) return;
  // The watch repeats its 12/24 style after every message it gets from us, so
  // answer only a real change: replying every time made a message ping-pong.
  var h24 = !!payload.W_CLK24;
  if (h24 === watch24) return;
  watch24 = h24;
  log('watch clock: ' + (watch24 ? '24h' : '12h'));
  showNextEvent();
});

// ---------------------------------------------------------------- lifecycle

Pebble.addEventListener('ready', function () {
  applySettings();
  startWeather();
  if (typeof Pebble.subscribeToSource !== 'function') {
    log('no plugin API on this phone app');
    snapshot.ERR = 'Needs Pebble app 2.0';
    push();
    return;
  }
  log('ready; subscribing to calendar/event');
  subscribe();
});
