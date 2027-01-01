// "I am over 50 years old and I need large print" — Pebble Time 2 (emery, 200x228)
// Watchface: steps + battery, weather, big clock, date, next calendar event.
// Weather and calendar come from the Pebble app's plugin sources via PebbleKit JS.

#include <pebble.h>

// Next-event face: Nimbus Sans Narrow Bold 24, two centred lines. EV_Y is the
// top of the first line's rect and EV_GAP_Y the step to the second; measured
// on the emulator so the pair (descenders included) has 7 px of air above and
// below in the slot between the divider (167) and the bottom edge (227).
#define EV_Y        168
#define EV_GAP_Y    24

#define PKEY_DATA 1
#define PKEY_THEME 2

#define THEME_BG 0x0d0f15
#define THEME_FG 0xffd9bf
#define THEME_AC 0xffa21f
#define THEME_SEC 0x37abd2

static Window *s_window;
static Layer *s_canvas;

static GFont s_f_huge;   // clock
static GFont s_f_temp;   // temperature
static GFont s_f_desc;   // weather description
static GFont s_f_ev;     // next-event face, two stacked lines (Nimbus Narrow)
static GFont s_f_tiny;   // STEPS caption / battery %
static GFont s_f_med;    // event / date
static GFont s_f_small;  // description

// ---- colors: the phone sends four, the rest are derived -----------------
static GColor c_bg, c_amber, c_cream, c_blue, c_grey, c_red, c_green;

typedef struct {
  uint32_t bg, fg, ac, sec;      // the theme picked by hand
  uint32_t clock;                // 0 = follow the watch setting, 12 or 24 = forced
  uint32_t font;                 // which of the five clock faces below
  uint32_t dn;                   // light/dark switch: 0 off, 1 sunrise/sunset, 2 times
  uint32_t sunrise, sunset;      // epoch seconds, from the weather plugin
  uint32_t light_min, dark_min;  // minutes of the day the switch flips (times mode)
  uint32_t dbg, dfg, dac, dsec;  // light palette
  uint32_t nbg, nfg, nac, nsec;  // dark palette
} Theme;

static Theme s_theme = {
  THEME_BG, THEME_FG, THEME_AC, THEME_SEC, 0, 0,
  0, 0, 0, 7 * 60, 19 * 60,
  0xffffff, 0x000000, 0x0055aa, 0x555555,
  0x000000, 0xffffff, 0xffaa00, 0xaaaaaa
};

// The clock typefaces, in the order the settings page lists them. Each is sized
// so that "11:50" still fits the 200px screen.
#define CLOCK_FONTS 5
static const uint32_t CLOCK_FONT_ID[CLOCK_FONTS] = {
  RESOURCE_ID_FONT_CLOCK_BOLD_61,
  RESOURCE_ID_FONT_CLOCK_NARROW_72,
  RESOURCE_ID_FONT_CLOCK_SERIF_61,
  RESOURCE_ID_FONT_CLOCK_MONO_63,
  RESOURCE_ID_FONT_CLOCK_LIGHT_66
};

// Top of the clock text box for each face (same order as CLOCK_FONT_ID). Every
// face has its own ascent, so the digits are placed by hand: measured on the
// emulator so they sit between the weather line and the date with the same air.
static const int CLOCK_Y[CLOCK_FONTS] = { 80, 72, 80, 79, 77 };

/** Only the chosen face is held in RAM; switching unloads the old one. */
static void load_clock_font(void) {
  if (s_theme.font >= CLOCK_FONTS) s_theme.font = 0;
  if (s_f_huge) fonts_unload_custom_font(s_f_huge);
  s_f_huge = fonts_load_custom_font(resource_get_handle(CLOCK_FONT_ID[s_theme.font]));
}

/** Halfway between two colors, for the quiet labels and the battery shell. */
static uint32_t mix(uint32_t a, uint32_t b) {
  uint32_t r = (((a >> 16) & 0xff) + ((b >> 16) & 0xff)) / 2;
  uint32_t g = (((a >> 8) & 0xff) + ((b >> 8) & 0xff)) / 2;
  uint32_t bl = ((a & 0xff) + (b & 0xff)) / 2;
  return (r << 16) | (g << 8) | bl;
}

/**
 * Is it the light half of the day? Sunrise/sunset from the weather plugin when
 * the switch is in mode 1 and they have arrived; the manual times otherwise
 * (and for mode 2). The manual window may cross midnight (light 22:00-06:00).
 */
static bool is_light_hour(void) {
  if (s_theme.dn == 0) return true;
  time_t now = time(NULL);
  if (s_theme.dn == 1 && s_theme.sunrise && s_theme.sunset) {
    return now >= (time_t)s_theme.sunrise && now < (time_t)s_theme.sunset;
  }
  struct tm *t = localtime(&now);
  int nowMin = t->tm_hour * 60 + t->tm_min;
  int light = (int)(s_theme.light_min % 1440);
  int dark = (int)(s_theme.dark_min % 1440);
  if (light == dark) return true;
  if (light < dark) return nowMin >= light && nowMin < dark;
  return nowMin >= light || nowMin < dark;
}

static void apply_theme(void) {
  uint32_t bg = s_theme.bg, fg = s_theme.fg, ac = s_theme.ac, sec = s_theme.sec;
  if (s_theme.dn) {
    if (is_light_hour()) {
      bg = s_theme.dbg; fg = s_theme.dfg; ac = s_theme.dac; sec = s_theme.dsec;
    } else {
      bg = s_theme.nbg; fg = s_theme.nfg; ac = s_theme.nac; sec = s_theme.nsec;
    }
  }
  c_bg = GColorFromHEX(bg);
  c_cream = GColorFromHEX(fg);
  c_amber = GColorFromHEX(ac);
  c_blue = GColorFromHEX(sec);
  c_grey = GColorFromHEX(mix(bg, fg));
  c_red = GColorFromHEX(0xee4a2a);
  c_green = GColorFromHEX(0x4ad24a);
  if (s_window) window_set_background_color(s_window, c_bg);
}

// ---- data from the phone -------------------------------------------------
typedef struct {
  char temp[12];    // "13°C"
  char desc[28];    // "Partly cloudy"
  char loc[32];     // "Houston" (weather location name)
  char icon[18];    // "partly-cloudy"
  char ev_t[14];    // "8:45" / "Today" / "Wed 9:00"
  char ev_ti[42];   // event title
  char ev_cal[26];  // calendar name
  char updated[10]; // "12:17"
  char err[40];
} Data;

static Data s_data;
static bool s_has_data = false;

// ---- local state ---------------------------------------------------------
static char s_time[8] = "--:--";
static char s_ampm[4] = "";      // "AM"/"PM" when the clock is 12-hour
static char s_date[24] = "";
static int s_steps = 0;
static int s_batt = 0;
static bool s_charging = false;

// =========================================================================

static void update_steps(void) {
#if defined(PBL_HEALTH)
  HealthServiceAccessibilityMask m = health_service_metric_accessible(
      HealthMetricStepCount, time_start_of_today(), time(NULL));
  if (m & HealthServiceAccessibilityMaskAvailable) {
    s_steps = (int)health_service_sum_today(HealthMetricStepCount);
  }
#endif
}

static void format_steps(char *out, size_t n) {
  snprintf(out, n, "%d", s_steps);
}

// ---- weather icon (vector, no bitmaps) -----------------------------------

static bool icon_has(const char *needle) {
  const char *h = s_data.icon;
  size_t nl = strlen(needle), hl = strlen(h);
  if (nl == 0 || nl > hl) return false;
  for (size_t i = 0; i + nl <= hl; i++) {
    if (strncmp(h + i, needle, nl) == 0) return true;
  }
  return false;
}

static void draw_sun(GContext *ctx, GPoint c, int r, GColor col) {
  graphics_context_set_fill_color(ctx, col);
  graphics_fill_circle(ctx, c, r);
  graphics_context_set_stroke_color(ctx, col);
  graphics_context_set_stroke_width(ctx, 3);
  int d = r + 5, e = r + 10;
  // 8 rays
  const int dx[8] = {0, 1, 1, 1, 0, -1, -1, -1};
  const int dy[8] = {-1, -1, 0, 1, 1, 1, 0, -1};
  for (int i = 0; i < 8; i++) {
    int f = (dx[i] && dy[i]) ? 7 : 10;  // diagonals a bit shorter
    GPoint a = GPoint(c.x + dx[i] * d * f / 10, c.y + dy[i] * d * f / 10);
    GPoint b = GPoint(c.x + dx[i] * e * f / 10, c.y + dy[i] * e * f / 10);
    graphics_draw_line(ctx, a, b);
  }
  graphics_context_set_stroke_width(ctx, 1);
}

static void draw_moon(GContext *ctx, GPoint c, int r, GColor col) {
  graphics_context_set_fill_color(ctx, col);
  graphics_fill_circle(ctx, c, r);
  graphics_context_set_fill_color(ctx, c_bg);
  graphics_fill_circle(ctx, GPoint(c.x + r / 2, c.y - r / 3), r);
}

static void draw_cloud(GContext *ctx, GRect box, GColor col) {
  graphics_context_set_fill_color(ctx, col);
  int r = box.size.h / 3;
  graphics_fill_circle(ctx, GPoint(box.origin.x + r + 2, box.origin.y + box.size.h - r - 2), r);
  graphics_fill_circle(ctx, GPoint(box.origin.x + box.size.w - r - 2, box.origin.y + box.size.h - r - 2), r);
  graphics_fill_circle(ctx, GPoint(box.origin.x + box.size.w / 2, box.origin.y + r + 2), r + 3);
  graphics_fill_rect(ctx,
      GRect(box.origin.x + r + 2, box.origin.y + box.size.h - 2 * r - 2,
            box.size.w - 2 * r - 4, 2 * r), 0, GCornerNone);
}

static void draw_drops(GContext *ctx, GRect box, GColor col, bool snow) {
  graphics_context_set_fill_color(ctx, col);
  graphics_context_set_stroke_color(ctx, col);
  graphics_context_set_stroke_width(ctx, 3);
  for (int i = 0; i < 3; i++) {
    int x = box.origin.x + 8 + i * 14;
    int y = box.origin.y;
    if (snow) {
      graphics_fill_circle(ctx, GPoint(x, y + 5), 3);
    } else {
      graphics_draw_line(ctx, GPoint(x + 3, y), GPoint(x - 2, y + 11));
    }
  }
  graphics_context_set_stroke_width(ctx, 1);
}

static void draw_weather_icon(GContext *ctx, GRect box) {
  GPoint c = GPoint(box.origin.x + box.size.w / 2, box.origin.y + box.size.h / 2);
  bool night = icon_has("night");

  if (icon_has("thunder") || icon_has("storm")) {
    draw_cloud(ctx, GRect(box.origin.x + 2, box.origin.y + 2, box.size.w - 4, box.size.h - 20), c_grey);
    graphics_context_set_fill_color(ctx, c_amber);
    GPathInfo bolt = {4, (GPoint[]){{0, 0}, {-9, 16}, {-1, 15}, {-6, 28}}};
    GPath *p = gpath_create(&bolt);
    gpath_move_to(p, GPoint(c.x + 6, box.origin.y + box.size.h - 30));
    graphics_context_set_stroke_color(ctx, c_amber);
    graphics_context_set_stroke_width(ctx, 4);
    gpath_draw_outline_open(ctx, p);
    graphics_context_set_stroke_width(ctx, 1);
    gpath_destroy(p);
    return;
  }
  if (icon_has("rain_and_snow") || icon_has("sleet")) {
    // mixed: one drop and one flake under the cloud
    draw_cloud(ctx, GRect(box.origin.x + 2, box.origin.y, box.size.w - 4, box.size.h - 18), c_cream);
    graphics_context_set_stroke_color(ctx, c_blue);
    graphics_context_set_stroke_width(ctx, 3);
    graphics_draw_line(ctx, GPoint(box.origin.x + 13, box.origin.y + box.size.h - 18),
                       GPoint(box.origin.x + 8, box.origin.y + box.size.h - 7));
    graphics_context_set_stroke_width(ctx, 1);
    graphics_context_set_fill_color(ctx, c_cream);
    graphics_fill_circle(ctx, GPoint(box.origin.x + 30, box.origin.y + box.size.h - 12), 4);
    return;
  }
  if (icon_has("rain") || icon_has("drizzle") || icon_has("shower")) {
    draw_cloud(ctx, GRect(box.origin.x + 2, box.origin.y, box.size.w - 4, box.size.h - 18), c_cream);
    draw_drops(ctx, GRect(box.origin.x + 2, box.origin.y + box.size.h - 18, box.size.w - 4, 16), c_blue, false);
    return;
  }
  if (icon_has("snow") || icon_has("sleet")) {
    draw_cloud(ctx, GRect(box.origin.x + 2, box.origin.y, box.size.w - 4, box.size.h - 18), c_cream);
    draw_drops(ctx, GRect(box.origin.x + 2, box.origin.y + box.size.h - 18, box.size.w - 4, 16), c_cream, true);
    return;
  }
  if (icon_has("fog") || icon_has("mist") || icon_has("haze")) {
    graphics_context_set_stroke_color(ctx, c_grey);
    graphics_context_set_stroke_width(ctx, 4);
    for (int i = 0; i < 4; i++) {
      int y = box.origin.y + 10 + i * 10;
      int inset = (i % 2) ? 8 : 2;
      graphics_draw_line(ctx, GPoint(box.origin.x + inset, y),
                         GPoint(box.origin.x + box.size.w - inset, y));
    }
    graphics_context_set_stroke_width(ctx, 1);
    return;
  }
  if (icon_has("partly") || icon_has("mostly")) {
    if (night) draw_moon(ctx, GPoint(box.origin.x + 16, box.origin.y + 15), 11, c_cream);
    else draw_sun(ctx, GPoint(box.origin.x + 17, box.origin.y + 16), 9, c_amber);
    draw_cloud(ctx, GRect(box.origin.x + 8, box.origin.y + 16, box.size.w - 10, box.size.h - 20), c_cream);
    return;
  }
  if (icon_has("cloud") || icon_has("overcast")) {
    draw_cloud(ctx, GRect(box.origin.x + 1, box.origin.y + 4, box.size.w - 2, box.size.h - 12), c_cream);
    return;
  }
  if (icon_has("unknown") || s_data.icon[0] == '\0') {
    // no reading: a dim cloud rather than a confident sun
    draw_cloud(ctx, GRect(box.origin.x + 1, box.origin.y + 4, box.size.w - 2, box.size.h - 12), c_grey);
    return;
  }
  // clear / sunny / unknown
  if (night) draw_moon(ctx, c, 16, c_cream);
  else draw_sun(ctx, c, 12, c_amber);
}

// ---- battery graph -------------------------------------------------------

static void draw_battery(GContext *ctx, GRect box) {
  const int segs = 5;
  GColor col = s_charging ? c_green
             : (s_batt <= 20 ? c_red : (s_batt <= 40 ? c_amber : c_cream));

  // shell + nub
  graphics_context_set_stroke_color(ctx, c_grey);
  graphics_context_set_stroke_width(ctx, 2);
  graphics_draw_rect(ctx, box);
  graphics_context_set_fill_color(ctx, c_grey);
  graphics_fill_rect(ctx, GRect(box.origin.x + box.size.w, box.origin.y + box.size.h / 3, 4,
                                box.size.h / 3), 0, GCornerNone);
  graphics_context_set_stroke_width(ctx, 1);

  // segments
  int inner_w = box.size.w - 6;
  int sw = inner_w / segs;
  int filled = (s_batt * segs + 99) / 100;  // round up, so 1% still shows a bar
  graphics_context_set_fill_color(ctx, col);
  for (int i = 0; i < filled && i < segs; i++) {
    graphics_fill_rect(ctx, GRect(box.origin.x + 3 + i * sw, box.origin.y + 3,
                                  sw - 2, box.size.h - 6), 0, GCornerNone);
  }
}

// ---- next-event text layout ----------------------------------------------


static int text_width(const char *s, GFont f) {
  return graphics_text_layout_get_content_size(
      s, f, GRect(0, 0, 400, 60), GTextOverflowModeTrailingEllipsis,
      GTextAlignmentLeft).w;
}

/**
 * How many bytes of `title` fit on the first line after "when " in this font.
 * Breaks only at spaces; 0 means not even the first word fits.
 */
static int ev_split(const char *when, const char *title, GFont f, int avail) {
  char line[96];
  int len = (int)strlen(title);
  int best = 0;
  for (int i = 1; i <= len; i++) {
    if (i < len && title[i] != ' ') continue;
    int n = snprintf(line, sizeof line, "%s %.*s", when, i, title);
    if (n <= 0 || n >= (int)sizeof line) break;
    if (text_width(line, f) <= avail) best = i;
    else break;
  }
  return best;
}

/**
 * "Houston - Cloudy". When it doesn't fit, the place is shortened with an
 * ellipsis (cut on a UTF-8 boundary) and the condition always stays whole;
 * if not even one letter of the place fits, only the condition is shown.
 */
static void weather_line(char *out, size_t n, const char *loc, const char *desc,
                         GFont f, int avail) {
  if (!loc[0]) { snprintf(out, n, "%s", desc); return; }
  snprintf(out, n, "%s - %s", loc, desc);
  if (text_width(out, f) <= avail) return;
  int len = (int)strlen(loc);
  while (len > 0) {
    len--;
    while (len > 0 && ((unsigned char)loc[len] & 0xC0) == 0x80) len--;   // UTF-8 lead byte
    int keep = len;
    while (keep > 0 && loc[keep - 1] == ' ') keep--;                      // no "Rio …"
    if (keep == 0) break;
    snprintf(out, n, "%.*s\xe2\x80\xa6 - %s", keep, loc, desc);
    if (text_width(out, f) <= avail) return;
  }
  snprintf(out, n, "%s", desc);
}

// ---- main render ---------------------------------------------------------

// ---- intro animation ------------------------------------------------------
// Whenever the face comes back on screen (first launch, back from an app or
// the timeline, or a notification dismissed) the weather block drops in from
// the top and the next event rises from the bottom. Seven steps, 35 ms apart:
// ~250 ms of movement, then everything sits still until the next minute tick.
#define ANIM_STEPS 7
#define ANIM_FRAME_MS 70
static const int8_t ANIM_WX[ANIM_STEPS]  = { -44, -30, -18, -10, -4, -1, 0 };   // weather: down
static const int8_t ANIM_CLK[ANIM_STEPS] = { -90, -58, -34, -18, -8, -2, 0 };   // clock: in from the left
static const int8_t ANIM_EV[ANIM_STEPS]  = { 34, 24, 15, 8, 4, 1, 0 };          // event: up

static int s_anim_step = -1;        // -1 = at rest
static AppTimer *s_anim_timer = NULL;

static int anim_wx_dy(void)  { return s_anim_step < 0 ? 0 : ANIM_WX[s_anim_step]; }
static int anim_clk_dx(void) { return s_anim_step < 0 ? 0 : ANIM_CLK[s_anim_step]; }
static int anim_ev_dy(void)  { return s_anim_step < 0 ? 0 : ANIM_EV[s_anim_step]; }

static void canvas_update(Layer *layer, GContext *ctx) {
  GRect b = layer_get_bounds(layer);
  graphics_context_set_fill_color(ctx, c_bg);
  graphics_fill_rect(ctx, b, 0, GCornerNone);

  const int wy = anim_wx_dy();
  const int cx = anim_clk_dx();
  const int ey = anim_ev_dy();

  // ---------- row 2: weather, icon + temperature centred as one block --------
  // Drawn first so the intro can slide it in from behind the status row.
  const int ICON_W = 52, ICON_H = 50, GAP = 6;
  const char *temp = s_has_data ? s_data.temp : "--°C";
  GSize tw = graphics_text_layout_get_content_size(
      temp, s_f_temp, GRect(0, 0, 150, 54), GTextOverflowModeTrailingEllipsis,
      GTextAlignmentLeft);
  int block = ICON_W + GAP + tw.w;
  int x0 = (b.size.w - block) / 2;
  if (x0 < 2) x0 = 2;

  // Only the icon drops in; the temperature and the condition line stay put.
  draw_weather_icon(ctx, GRect(x0, 29 + wy, ICON_W, ICON_H));
  graphics_context_set_text_color(ctx, c_cream);
  graphics_draw_text(ctx, temp, s_f_temp,
                     GRect(x0 + ICON_W + GAP, 25, tw.w + 6, 54),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);

  graphics_context_set_text_color(ctx, c_blue);
  char cond_line[72];
  if (s_has_data) {
    weather_line(cond_line, sizeof cond_line, s_data.loc, s_data.desc, s_f_desc, b.size.w - 8);
  } else {
    strcpy(cond_line, "waiting for phone");
  }
  graphics_draw_text(ctx, cond_line, s_f_desc, GRect(4, 70, b.size.w - 8, 26),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);

  // ---------- row 1: steps + battery (kept slim; the weather gets the room) ----
  // The band above the weather is repainted so the block appears from behind it.
  if (wy < 0) {
    graphics_context_set_fill_color(ctx, c_bg);
    graphics_fill_rect(ctx, GRect(0, 0, b.size.w, 28), 0, GCornerNone);
  }
  char steps[12];
  format_steps(steps, sizeof steps);
  graphics_context_set_text_color(ctx, c_amber);
  graphics_draw_text(ctx, steps, s_f_med, GRect(6, -2, 92, 28),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
  GSize sw = graphics_text_layout_get_content_size(
      steps, s_f_med, GRect(0, 0, 92, 28), GTextOverflowModeTrailingEllipsis,
      GTextAlignmentLeft);
  graphics_context_set_text_color(ctx, c_grey);
  graphics_draw_text(ctx, "STEPS", s_f_tiny, GRect(10 + sw.w, 4, 60, 20),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);

  char bat[8];
  snprintf(bat, sizeof bat, "%d%%", s_batt);
  graphics_draw_text(ctx, bat, s_f_tiny, GRect(96, 2, 42, 22),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentRight, NULL);
  draw_battery(ctx, GRect(144, 4, 44, 18));

  // ---------- row 3: time ----------
  // "11:50" at 60px is as wide as the screen, so AM/PM rides on the date line.
  graphics_context_set_text_color(ctx, c_cream);
  graphics_draw_text(ctx, s_time, s_f_huge,
                     GRect(cx, CLOCK_Y[s_theme.font >= CLOCK_FONTS ? 0 : s_theme.font], b.size.w, 78),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);

  // ---------- row 4: date (+ AM/PM on the right in 12-hour mode) ----------
  graphics_context_set_text_color(ctx, c_amber);
  graphics_draw_text(ctx, s_date, s_f_small, GRect(0, 145, b.size.w, 22),
                     GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
  if (s_ampm[0]) {
    graphics_draw_text(ctx, s_ampm, s_f_small, GRect(0, 145, b.size.w - 8, 22),
                       GTextOverflowModeTrailingEllipsis, GTextAlignmentRight, NULL);
  }

  // ---------- row 5: next event ----------
  graphics_context_set_stroke_color(ctx, c_grey);
  graphics_draw_line(ctx, GPoint(6, 167), GPoint(b.size.w - 6, 167));

  // The event slot is two lines (170..227): when on top in the accent, title
  // below, both centred, in a modest condensed face so it doesn't crowd the
  // clock. A title too wide for that falls back to the 24px face, wrapped.
  const int EV_X = 6, EV_TOP = 170 + ey, EV_GAP = 8;
  const int avail = b.size.w - 2 * EV_X;
  const int fit = avail - 8;                 // keep ~4 px of air at the sides
  const int EV_MED_Y = EV_TOP + 12;          // one 24px line, centred

  if (s_has_data && s_data.err[0]) {
    graphics_context_set_text_color(ctx, c_red);
    graphics_draw_text(ctx, s_data.err, s_f_small, GRect(EV_X, EV_TOP + 15, avail, 30),
                       GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
  } else if (s_has_data && s_data.ev_ti[0]) {
    if (text_width(s_data.ev_t, s_f_ev) <= fit && text_width(s_data.ev_ti, s_f_ev) <= fit) {
      graphics_context_set_text_color(ctx, c_amber);
      graphics_draw_text(ctx, s_data.ev_t, s_f_ev, GRect(EV_X, EV_Y + ey, avail, 34),
                         GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
      graphics_context_set_text_color(ctx, c_cream);
      graphics_draw_text(ctx, s_data.ev_ti, s_f_ev, GRect(EV_X, EV_Y + EV_GAP_Y + ey, avail, 34),
                         GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
    } else {
      // long: two lines, 24px face
      int cut = ev_split(s_data.ev_t, s_data.ev_ti, s_f_med, avail);
      int whenW = text_width(s_data.ev_t, s_f_med);
      graphics_context_set_text_color(ctx, c_amber);
      graphics_draw_text(ctx, s_data.ev_t, s_f_med, GRect(EV_X, EV_TOP, whenW + 4, 30),
                         GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
      if (cut > 0) {
        char part[48];
        snprintf(part, sizeof part, "%.*s", cut, s_data.ev_ti);
        graphics_context_set_text_color(ctx, c_cream);
        int x = EV_X + whenW + EV_GAP;
        graphics_draw_text(ctx, part, s_f_med, GRect(x, EV_TOP, b.size.w - x - EV_X, 30),
                           GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
      }
      const char *rest = s_data.ev_ti + cut;
      while (*rest == ' ') rest++;
      if (*rest) {
        graphics_context_set_text_color(ctx, c_cream);
        graphics_draw_text(ctx, rest, s_f_med, GRect(EV_X, EV_TOP + 27, avail, 30),
                           GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
      }
    }
  } else {
    graphics_context_set_text_color(ctx, c_grey);
    graphics_draw_text(ctx, s_has_data ? "No upcoming events" : "Syncing...",
                       s_f_med, GRect(EV_X, EV_MED_Y, avail, 30),
                       GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
  }
}

// ---- services ------------------------------------------------------------

static bool use_24h(void) {
  if (s_theme.clock == 24) return true;
  if (s_theme.clock == 12) return false;
  return clock_is_24h_style();
}

// Tell the phone which 12/24 style the clock is drawn in, so the calendar
// event time comes back in the same style.
static int s_sent_24h = -1;

static void send_clock_mode(bool force) {
  int h24 = use_24h() ? 1 : 0;
  if (!force && h24 == s_sent_24h) return;
  DictionaryIterator *it;
  if (app_message_outbox_begin(&it) != APP_MSG_OK) return;
  dict_write_uint8(it, MESSAGE_KEY_W_CLK24, (uint8_t)h24);
  if (app_message_outbox_send() != APP_MSG_OK) return;
  s_sent_24h = h24;
}

/**
 * Every 30 minutes, nudge the phone to refresh the weather. The plugin source
 * pushes on its own (the JS ignores this then); Open-Meteo is polled, and PKJS
 * timers can sleep with the phone, so the watch's minute tick keeps it honest.
 */
static void ask_weather_refresh(void) {
  DictionaryIterator *it;
  if (app_message_outbox_begin(&it) != APP_MSG_OK) return;
  dict_write_uint8(it, MESSAGE_KEY_W_REFRESH, 1);
  app_message_outbox_send();
}

static void tick_handler(struct tm *t, TimeUnits units) {
  bool h24 = use_24h();
  if (t->tm_min % 30 == 0) ask_weather_refresh();
  strftime(s_time, sizeof s_time, h24 ? "%H:%M" : "%I:%M", t);
  if (!h24 && s_time[0] == '0') memmove(s_time, s_time + 1, strlen(s_time));
  if (h24) {
    s_ampm[0] = '\0';
  } else {
    strftime(s_ampm, sizeof s_ampm, "%p", t);
    if (!s_ampm[0]) strcpy(s_ampm, t->tm_hour < 12 ? "AM" : "PM");
  }
  strftime(s_date, sizeof s_date, "%a %b %e", t);
  update_steps();
  apply_theme();          // the light/dark switch may flip on this minute
  send_clock_mode(false); // the watch's own 12/24 setting could have changed
  layer_mark_dirty(s_canvas);
}

static void battery_handler(BatteryChargeState c) {
  s_batt = c.charge_percent;
  s_charging = c.is_charging || c.is_plugged;
  layer_mark_dirty(s_canvas);
}

#if defined(PBL_HEALTH)
static void health_handler(HealthEventType e, void *ctx) {
  if (e == HealthEventMovementUpdate || e == HealthEventSignificantUpdate) {
    update_steps();
    layer_mark_dirty(s_canvas);
  }
}
#endif

// ---- app message ---------------------------------------------------------

static void copy_tuple(DictionaryIterator *it, uint32_t key, char *dst, size_t n) {
  Tuple *t = dict_find(it, key);
  if (t && t->type == TUPLE_CSTRING) {
    strncpy(dst, t->value->cstring, n - 1);
    dst[n - 1] = '\0';
  }
}

static void inbox_received(DictionaryIterator *it, void *context) {
  copy_tuple(it, MESSAGE_KEY_WX_TEMP, s_data.temp, sizeof s_data.temp);
  copy_tuple(it, MESSAGE_KEY_WX_DESC, s_data.desc, sizeof s_data.desc);
  copy_tuple(it, MESSAGE_KEY_WX_LOC, s_data.loc, sizeof s_data.loc);
  copy_tuple(it, MESSAGE_KEY_WX_ICON, s_data.icon, sizeof s_data.icon);
  copy_tuple(it, MESSAGE_KEY_EV_T, s_data.ev_t, sizeof s_data.ev_t);
  copy_tuple(it, MESSAGE_KEY_EV_TI, s_data.ev_ti, sizeof s_data.ev_ti);
  copy_tuple(it, MESSAGE_KEY_EV_CAL, s_data.ev_cal, sizeof s_data.ev_cal);
  copy_tuple(it, MESSAGE_KEY_UPDATED, s_data.updated, sizeof s_data.updated);

  Tuple *err = dict_find(it, MESSAGE_KEY_ERR);
  if (err && err->type == TUPLE_CSTRING) {
    strncpy(s_data.err, err->value->cstring, sizeof s_data.err - 1);
    s_data.err[sizeof s_data.err - 1] = '\0';
  } else {
    s_data.err[0] = '\0';
  }

  s_has_data = true;
  persist_write_data(PKEY_DATA, &s_data, sizeof s_data);

  // ---- theme (sent whenever the settings page changes something)
  bool themed = false;
  Tuple *t;
  if ((t = dict_find(it, MESSAGE_KEY_TH_BG))) { s_theme.bg = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_FG))) { s_theme.fg = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_AC))) { s_theme.ac = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_SEC))) { s_theme.sec = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_DN))) { s_theme.dn = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_SUNR))) { s_theme.sunrise = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_SUNS))) { s_theme.sunset = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_LT))) { s_theme.light_min = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_DK))) { s_theme.dark_min = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_DBG))) { s_theme.dbg = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_DFG))) { s_theme.dfg = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_DAC))) { s_theme.dac = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_DSEC))) { s_theme.dsec = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_NBG))) { s_theme.nbg = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_NFG))) { s_theme.nfg = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_NAC))) { s_theme.nac = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_NSEC))) { s_theme.nsec = (uint32_t)t->value->int32; themed = true; }
  if ((t = dict_find(it, MESSAGE_KEY_TH_FNT))) {
    uint32_t want = (uint32_t)t->value->int32;
    if (want < CLOCK_FONTS && want != s_theme.font) {
      s_theme.font = want;
      load_clock_font();
    }
    themed = true;
  }
  if ((t = dict_find(it, MESSAGE_KEY_TH_CLK))) {
    s_theme.clock = (uint32_t)t->value->int32;
    themed = true;
    time_t now = time(NULL);
    tick_handler(localtime(&now), MINUTE_UNIT);   // redraw in the new format now
  }
  if (themed) {
    apply_theme();
    persist_write_data(PKEY_THEME, &s_theme, sizeof s_theme);
  }

  layer_mark_dirty(s_canvas);
  send_clock_mode(true);   // the phone is awake now: (re)send the 12/24 style
}

// ---- intro animation, driven by AppFocusService --------------------------

static void anim_frame(void *data);

static void anim_start(void) {
  if (s_anim_timer) app_timer_cancel(s_anim_timer);
  s_anim_step = 0;
  if (s_canvas) layer_mark_dirty(s_canvas);
#ifndef ANIM_HOLD_STEP            // debug builds: freeze on one offset
  s_anim_timer = app_timer_register(ANIM_FRAME_MS, anim_frame, NULL);
#endif
}

static void anim_frame(void *data) {
  s_anim_timer = NULL;
  if (s_anim_step < 0) return;
  s_anim_step++;
  if (s_anim_step >= ANIM_STEPS) s_anim_step = -1;
  if (s_canvas) layer_mark_dirty(s_canvas);
  if (s_anim_step >= 0) s_anim_timer = app_timer_register(ANIM_FRAME_MS, anim_frame, NULL);
}

static void focus_handler(bool in_focus) {
  if (in_focus) {
    anim_start();
  } else {
    // a notification is covering us: stop mid-way and be at rest when we return
    if (s_anim_timer) { app_timer_cancel(s_anim_timer); s_anim_timer = NULL; }
    s_anim_step = -1;
  }
}

// ---- window --------------------------------------------------------------

static void window_load(Window *w) {
  Layer *root = window_get_root_layer(w);
  s_canvas = layer_create(layer_get_bounds(root));
  layer_set_update_proc(s_canvas, canvas_update);
  layer_add_child(root, s_canvas);
}

static void window_unload(Window *w) {
  layer_destroy(s_canvas);
}

static void init(void) {
  if (persist_exists(PKEY_THEME) &&
      persist_get_size(PKEY_THEME) == (int)sizeof s_theme) {
    persist_read_data(PKEY_THEME, &s_theme, sizeof s_theme);
  }
  apply_theme();

  load_clock_font();
  s_f_temp = fonts_load_custom_font(resource_get_handle(RESOURCE_ID_FONT_TEMP_40));
  s_f_desc = fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD);
  s_f_ev = fonts_load_custom_font(resource_get_handle(RESOURCE_ID_FONT_EV_24));
  s_f_tiny = fonts_get_system_font(FONT_KEY_GOTHIC_14_BOLD);
  s_f_med = fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD);
  s_f_small = fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD);

  if (persist_exists(PKEY_DATA) &&
      persist_read_data(PKEY_DATA, &s_data, sizeof s_data) == (int)sizeof s_data) {
    s_has_data = true;
  }

  s_window = window_create();
  window_set_background_color(s_window, c_bg);
  window_set_window_handlers(s_window, (WindowHandlers){
      .load = window_load, .unload = window_unload});
  window_stack_push(s_window, true);

  app_message_register_inbox_received(inbox_received);
  app_message_open(1024, 256);
  send_clock_mode(true);

  tick_timer_service_subscribe(MINUTE_UNIT, tick_handler);
  battery_state_service_subscribe(battery_handler);
  app_focus_service_subscribe_handlers((AppFocusHandlers){ .did_focus = focus_handler });
#if defined(PBL_HEALTH)
  health_service_events_subscribe(health_handler, NULL);
#endif

  time_t now = time(NULL);
  tick_handler(localtime(&now), MINUTE_UNIT);
  battery_handler(battery_state_service_peek());
}

static void deinit(void) {
  if (s_anim_timer) app_timer_cancel(s_anim_timer);
  app_focus_service_unsubscribe();
  window_destroy(s_window);
}

int main(void) {
  init();
  app_event_loop();
  deinit();
}
