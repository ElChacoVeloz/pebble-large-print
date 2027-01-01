// Themes and the settings page for "I am over 50 years old and I need large print".
//
// Every colour here is already on the Pebble 64-colour palette (each channel is
// 00/55/aa/ff), so the swatches in the settings page are exactly what the watch
// paints. bg = background, fg = clock/temperature/event, ac = steps/date/event
// time, sec = weather description.

var PRESETS = {
  original:   { name: 'Original',    bg: '#000000', fg: '#ffaaaa', ac: '#ffaa00', sec: '#55aaaa' },
  light:      { name: 'Light',       bg: '#ffffff', fg: '#000000', ac: '#0055aa', sec: '#555555' },
  dark:       { name: 'Dark',        bg: '#000000', fg: '#ffffff', ac: '#ffaa00', sec: '#aaaaaa' },
  paper:      { name: 'Paper',       bg: '#ffffaa', fg: '#000000', ac: '#aa0000', sec: '#555555' },
  phosphor:   { name: 'Phosphor',    bg: '#000000', fg: '#00ff00', ac: '#00ff55', sec: '#00aa00' },
  amber:      { name: 'Amber CRT',   bg: '#000000', fg: '#ffaa00', ac: '#ffff00', sec: '#aa5500' },
  nightshift: { name: 'Night shift', bg: '#000000', fg: '#ff5555', ac: '#ff0000', sec: '#aa0000' },
  blueprint:  { name: 'Blueprint',   bg: '#000055', fg: '#ffffff', ac: '#00ffff', sec: '#55aaff' },
  highvis:    { name: 'High vis',    bg: '#000000', fg: '#ffff00', ac: '#ffffff', sec: '#00ffff' }
};

var DEFAULTS = { preset: 'original', units: 'C', clock: 'auto', font: 0, allday: false, wsrc: 'plugin',
                 daynight: 'off', lightAt: '07:00', darkAt: '19:00' };

// Must stay in the same order as CLOCK_FONT_ID in main.c. `css` styles the
// preview's clock the way each face looks on the watch.
var CLOCK_FONTS = [
  { name: 'Bold',   css: "font-family:system-ui,-apple-system,sans-serif;font-weight:800;letter-spacing:-2px" },
  { name: 'Narrow', css: "font-family:'Arial Narrow','HelveticaNeue-CondensedBold',sans-serif-condensed,sans-serif;font-weight:800;font-stretch:condensed;letter-spacing:-1px" },
  { name: 'Serif',  css: "font-family:Georgia,'Times New Roman',serif;font-weight:700;letter-spacing:-2px" },
  { name: 'Mono',   css: "font-family:ui-monospace,Menlo,monospace;font-weight:700;letter-spacing:-3px" },
  { name: 'Light',  css: "font-family:system-ui,-apple-system,sans-serif;font-weight:300;letter-spacing:-1px" }
];

/** Snap a colour to the 64 the watch can actually paint. */
function quantize(hex) {
  var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#000000';
  var v = parseInt(m[1], 16);
  var out = '#';
  for (var shift = 16; shift >= 0; shift -= 8) {
    var channel = (v >> shift) & 0xff;
    var snapped = Math.round(channel / 85) * 85;
    out += ('0' + snapped.toString(16)).slice(-2);
  }
  return out;
}

function toInt(hex) {
  return parseInt(quantize(hex).slice(1), 16);
}

/** The four colours a settings object resolves to. */
function colorsOf(settings) {
  var preset = PRESETS[settings.preset];
  if (preset) return { bg: preset.bg, fg: preset.fg, ac: preset.ac, sec: preset.sec };
  return {
    bg: quantize(settings.bg), fg: quantize(settings.fg),
    ac: quantize(settings.ac), sec: quantize(settings.sec)
  };
}

// The preview is the watch face itself, drawn 1.5x at 300x342 CSS px from the
// same geometry as src/c/main.c: same rows, same fonts, same colours. The
// weather glyph is the vector icon from the C code (partly cloudy) in an SVG.

var STYLE =
  ':root{color-scheme:light dark}' +
  'body{font:16px system-ui,-apple-system,sans-serif;margin:0;padding:20px}' +
  'h1{font-size:20px;margin:0 0 2px}' +
  '.hint{font-size:13px;opacity:.7;margin:0 0 18px}' +
  'label{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.05em;' +
  'opacity:.6;margin:16px 0 6px}' +
  'select{width:100%;padding:12px;font-size:17px;border-radius:10px;' +
  'border:1px solid rgba(128,128,128,.5);background:transparent;color:inherit}' +
  '.seg{display:flex;gap:8px}' +
  '.seg button{flex:1;padding:12px;font-size:17px;border-radius:10px;cursor:pointer;' +
  'border:1px solid rgba(128,128,128,.5);background:transparent;color:inherit}' +
  '.seg button.on{background:#0a84ff;border-color:#0a84ff;color:#fff}' +
  '#dnAuto{font-size:13px;padding:12px 2px}' +
  '.times{margin-top:10px}' +
  '.times div+div{margin-top:12px}' +
  '.times b{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.05em;' +
  'opacity:.6;margin-bottom:6px;font-weight:500}' +
  '.times input{display:block;width:100%;min-width:0;box-sizing:border-box;padding:10px;' +
  'font-size:17px;border-radius:10px;border:1px solid rgba(128,128,128,.5);' +
  'background:transparent;color:inherit;-webkit-appearance:none;appearance:none}' +
  '.colors{display:grid;grid-template-columns:1fr 1fr;gap:10px}' +
  '.sw{display:flex;align-items:center;gap:10px;border:1px solid rgba(128,128,128,.4);' +
  'border-radius:10px;padding:8px 10px}' +
  '.sw input{width:40px;height:40px;border:none;background:none;padding:0}' +
  '.sw b{font-weight:500;font-size:14px}' +
  // --- the watch ---
  '#watch{margin:22px auto 0;width:324px;padding:12px 12px 16px;box-sizing:border-box;' +
  'border-radius:46px;background:#15161a;box-shadow:0 8px 26px rgba(0,0,0,.45),' +
  'inset 0 0 0 2px #2a2c33}' +
  '#face{position:relative;width:300px;height:342px;overflow:hidden;border-radius:30px;' +
  'background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,sans-serif}' +
  '#face .top{position:absolute;left:9px;top:0;display:flex;align-items:baseline;gap:6px;height:36px}' +
  '#face .steps{font-size:25px;font-weight:700;line-height:34px;color:var(--ac);letter-spacing:-1px}' +
  '#face .slbl{font-size:14px;font-weight:700;letter-spacing:.5px;color:var(--gray)}' +
  '#face .batp{position:absolute;left:144px;top:5px;width:63px;text-align:right;' +
  'font-size:16px;font-weight:700;color:var(--gray)}' +
  '#face .bat{position:absolute;left:216px;top:6px;width:66px;height:27px;box-sizing:border-box;' +
  'border:2.5px solid var(--gray);border-radius:3px;display:flex;gap:3px;padding:3px}' +
  '#face .bat i{flex:1;border-radius:1px;background:transparent}' +
  '#face .bat:after{content:"";position:absolute;right:-8px;top:8px;width:5px;height:8px;' +
  'background:var(--gray);border-radius:1px}' +
  '#face .wx{position:absolute;left:0;top:43px;width:100%;display:flex;' +
  'justify-content:center;align-items:center;gap:9px}' +
  '#face .wicon{width:72px;height:69px;flex:none}' +
  '#face .temp{font-size:54px;font-weight:700;line-height:1;letter-spacing:-1px}' +
  '#face .desc{position:absolute;left:6px;right:6px;top:105px;text-align:center;' +
  'font-size:21px;font-weight:700;line-height:30px;color:var(--sec);white-space:nowrap;letter-spacing:-0.5px;' +
  'overflow:hidden;text-overflow:ellipsis}' +
  '#face .clock{position:absolute;left:0;right:0;top:118px;height:120px;text-align:center;' +
  'font-size:99px;line-height:120px;white-space:nowrap}' +
  '#face .date{position:absolute;left:0;right:0;top:218px;text-align:center;' +
  'font-size:22px;font-weight:700;line-height:30px;color:var(--ac)}' +
  '#face .ampm{position:absolute;right:12px;top:218px;font-size:22px;font-weight:700;' +
  'line-height:30px;color:var(--ac)}' +
  '#face .line{position:absolute;left:9px;right:9px;top:250px;height:1.5px;background:var(--gray)}' +
  '#face .ev{position:absolute;left:9px;right:9px;top:256px;font-size:30px;font-weight:700;' +
  'font-stretch:condensed;font-family:\'Arial Narrow\',sans-serif-condensed,sans-serif;' +
  'line-height:36px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '#face .ev span{display:block;overflow:hidden;text-overflow:ellipsis}' +
  '#face .evt{color:var(--ac)}';

var FACE =
  '<div id="watch"><div id="face">' +
  '<div class="top"><span class="steps" id="p_steps">7421</span><span class="slbl">STEPS</span></div>' +
  '<div class="batp" id="p_bat">78%</div>' +
  '<div class="bat"><i></i><i></i><i></i><i></i><i></i></div>' +
  '<div class="wx">' +
  '<svg class="wicon" viewBox="0 0 52 50">' +
  '<g id="p_sun" stroke-width="3" stroke-linecap="round">' +
  '<circle cx="17" cy="15" r="8" stroke="none"/>' +
  '<line x1="17" y1="0" x2="17" y2="3"/><line x1="28" y1="4" x2="25" y2="7"/>' +
  '<line x1="32" y1="15" x2="29" y2="15"/><line x1="28" y1="26" x2="25" y2="23"/>' +
  '<line x1="17" y1="30" x2="17" y2="27"/><line x1="6" y1="26" x2="9" y2="23"/>' +
  '<line x1="2" y1="15" x2="5" y2="15"/><line x1="6" y1="4" x2="9" y2="7"/>' +
  '</g>' +
  '<g id="p_cloud" stroke="none">' +
  '<circle cx="22" cy="37" r="10"/><circle cx="40" cy="37" r="10"/>' +
  '<circle cx="31" cy="27" r="12"/>' +
  '<rect x="22" y="33" width="18" height="14"/></g>' +
  '</svg>' +
  '<span class="temp" id="p_temp">13&deg;C</span>' +
  '</div>' +
  '<div class="desc" id="p_desc">Houston - Partly cloudy</div>' +
  '<div class="clock" id="p_clock">16:35</div>' +
  '<div class="date" id="p_date">Tue Dec 29</div>' +
  '<div class="ampm" id="p_ampm">PM</div>' +
  '<div class="line"></div>' +
  '<div class="ev"><span class="evt" id="p_evt">8:45</span><span id="p_ev">Dr. Anwar</span></div>' +
  '</div></div>';

var SCRIPT =
  'var ids=["bg","fg","ac","sec"];' +
  'function q(h){var v=parseInt(h.slice(1),16),o="#";for(var s=16;s>=0;s-=8){' +
  'var c=(v>>s)&255;o+=("0"+(Math.round(c/85)*85).toString(16)).slice(-2);}return o;}' +
  'function mix(a,b){var A=parseInt(a.slice(1),16),B=parseInt(b.slice(1),16);' +
  'var r=((A>>16&255)+(B>>16&255))>>1,g=((A>>8&255)+(B>>8&255))>>1,l=((A&255)+(B&255))>>1;' +
  'return q("#"+((1<<24)+(r<<16)+(g<<8)+l).toString(16).slice(1));}' +
  'function colors(){var p=PRESETS[state.preset];' +
  'return p?{bg:p.bg,fg:p.fg,ac:p.ac,sec:p.sec}:{bg:q(state.bg),fg:q(state.fg),ac:q(state.ac),sec:q(state.sec)};}' +
  'var SUN={sunrise:0,sunset:0};' +
  'function toMin(s){var a=String(s||"").split(":");' +
  'return (parseInt(a[0],10)||0)*60+(parseInt(a[1],10)||0);}' +
  'function isLightNow(){var dn=state.daynight||"off";if(dn==="off")return true;' +
  'if(dn==="auto"&&SUN.sunrise&&SUN.sunset){var t=Date.now()/1000;' +
  'return t>=SUN.sunrise&&t<SUN.sunset;}' +
  'var n=new Date(),m=n.getHours()*60+n.getMinutes(),' +
  'L=toMin(state.lightAt||"07:00"),D=toMin(state.darkAt||"19:00");' +
  'if(L===D)return true;return L<D?(m>=L&&m<D):(m>=L||m<D);}' +
  'function activeColors(){var dn=state.daynight||"off";if(dn==="off")return colors();' +
  'var p=PRESETS[isLightNow()?"light":"dark"];return {bg:p.bg,fg:p.fg,ac:p.ac,sec:p.sec};}' +
  'function paint(){var c=activeColors(),mc=colors();' +
  'ids.forEach(function(k){document.getElementById(k).value=mc[k];});' +
  'var dn=state.daynight||"off";' +
  'document.getElementById("dnOff").className=dn==="off"?"on":"";' +
  'document.getElementById("dnAuto").className=dn==="auto"?"on":"";' +
  'document.getElementById("dnMan").className=dn==="manual"?"on":"";' +
  'document.getElementById("lt").value=state.lightAt||"07:00";' +
  'document.getElementById("dk").value=state.darkAt||"19:00";' +
  'document.getElementById("dnNow").textContent=dn==="off"?"":' +
  '"Now: "+(isLightNow()?"Light":"Dark")+" preset"+(dn==="auto"&&!(SUN.sunrise&&SUN.sunset)' +
  '?" (no sunrise from the weather plugin, using the times)":"");' +
  'document.getElementById("preset").value=state.preset;' +
  'var f=document.getElementById("face");' +
  'f.style.setProperty("--bg",c.bg);f.style.setProperty("--fg",c.fg);' +
  'f.style.setProperty("--ac",c.ac);f.style.setProperty("--sec",c.sec);' +
  'f.style.setProperty("--gray",mix(c.bg,c.fg));' +
  'document.getElementById("p_sun").setAttribute("fill",c.ac);' +
  'document.getElementById("p_sun").setAttribute("stroke",c.ac);' +
  'document.getElementById("p_cloud").setAttribute("fill",c.fg);' +
  'document.getElementById("p_steps").textContent="7421";' +
  'document.getElementById("p_bat").textContent="78%";' +
  'var segs=document.querySelectorAll("#face .bat i");' +
  'for(var s=0;s<segs.length;s++){segs[s].style.background=s<4?c.fg:"transparent";}' +
  'document.getElementById("p_temp").textContent=state.units==="F"?"55\\u00b0F":"13\\u00b0C";' +
  'var om=state.wsrc==="openmeteo";' +
  'document.getElementById("wsPlug").className=om?"":"on";' +
  'document.getElementById("wsOM").className=om?"on":"";' +
  'document.getElementById("wsHint").textContent=om?' +
  '"Weather data by Open-Meteo.com, for the phone\\u2019s location (no place name).":' +
  '"From the weather set up in the Pebble app: its first saved location, with the place name.";' +
  'document.getElementById("p_desc").textContent=om?"Partly cloudy":"Houston - Partly cloudy";' +
  'document.getElementById("unitC").className=state.units==="F"?"":"on";' +
  'document.getElementById("unitF").className=state.units==="F"?"on":"";' +
  'var ck=state.clock||"auto";' +
  'document.getElementById("clkA").className=ck==="auto"?"on":"";' +
  'document.getElementById("clk12").className=ck==="12"?"on":"";' +
  'document.getElementById("clk24").className=ck==="24"?"on":"";' +
  'document.getElementById("p_clock").textContent=ck==="12"?"4:35":ck==="24"?"16:35":"16:35";' +
  'document.getElementById("p_ampm").style.display=ck==="12"?"block":"none";' +
  'var ad=state.allday===true;' +
  'document.getElementById("adShow").className=ad?"on":"";' +
  'document.getElementById("adSkip").className=ad?"":"on";' +
  'document.getElementById("p_evt").textContent=ad?"Today":(ck==="12"?"8:45 AM":"8:45");' +
  'var fi=state.font||0;document.getElementById("font").value=fi;' +
  'document.getElementById("p_clock").style.cssText="position:absolute;left:0;right:0;' +
  'top:118px;height:120px;text-align:center;font-size:99px;line-height:120px;"+FONTS[fi].css;}' +
  'function save(){if(typeof Pebble==="undefined")return;' +
  'Pebble.sendMessage("pkjs",{type:"set",settings:state});}' +
  'document.getElementById("preset").onchange=function(){' +
  'var v=this.value;if(v==="custom"){var c=colors();state.bg=c.bg;state.fg=c.fg;state.ac=c.ac;state.sec=c.sec;}' +
  'state.preset=v;paint();save();};' +
  'ids.forEach(function(k){document.getElementById(k).oninput=function(){' +
  'var c=colors();state.bg=c.bg;state.fg=c.fg;state.ac=c.ac;state.sec=c.sec;' +
  'state[k]=q(this.value);state.preset="custom";paint();save();};});' +
  'document.getElementById("font").onchange=function(){' +
  'state.font=parseInt(this.value,10)||0;paint();save();};' +
  'document.getElementById("wsPlug").onclick=function(){state.wsrc="plugin";paint();save();};' +
  'document.getElementById("wsOM").onclick=function(){state.wsrc="openmeteo";paint();save();};' +
  'document.getElementById("unitC").onclick=function(){state.units="C";paint();save();};' +
  'document.getElementById("unitF").onclick=function(){state.units="F";paint();save();};' +
  'document.getElementById("dnOff").onclick=function(){state.daynight="off";paint();save();};' +
  'document.getElementById("dnAuto").onclick=function(){state.daynight="auto";paint();save();};' +
  'document.getElementById("dnMan").onclick=function(){state.daynight="manual";paint();save();};' +
  'document.getElementById("lt").onchange=function(){state.lightAt=this.value||"07:00";paint();save();};' +
  'document.getElementById("dk").onchange=function(){state.darkAt=this.value||"19:00";paint();save();};' +
  'document.getElementById("adShow").onclick=function(){state.allday=true;paint();save();};' +
  'document.getElementById("adSkip").onclick=function(){state.allday=false;paint();save();};' +
  '["auto","12","24"].forEach(function(c){' +
  'document.getElementById(c==="auto"?"clkA":"clk"+c).onclick=function(){' +
  'state.clock=c;paint();save();};});' +
  'paint();' +
  'if(typeof Pebble!=="undefined"){Pebble.addEventListener("ready",function(e){' +
  'if(e.target!=="pkjs")return;' +
  'Pebble.sendMessage("pkjs",{type:"get"}).then(function(reply){' +
  'if(reply&&reply.settings)state=reply.settings;' +
  'if(reply){SUN.sunrise=reply.sunrise||0;SUN.sunset=reply.sunset||0;}paint();});});}';

function page(settings) {
  var options = Object.keys(PRESETS).map(function (key) {
    return '<option value="' + key + '">' + PRESETS[key].name + '</option>';
  }).join('') + '<option value="custom">Custom…</option>';
  var fonts = CLOCK_FONTS.map(function (f, i) {
    return '<option value="' + i + '">' + f.name + '</option>';
  }).join('');

  return '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Large Print</title><style>' + STYLE + '</style></head><body>' +
    '<h1>Large Print</h1><p class="hint" id="status">Changes apply straight away.</p>' +

    '<label>Weather source</label><div class="seg">' +
    '<button id="wsPlug">Pebble app</button><button id="wsOM">Open-Meteo</button></div>' +
    '<p class="hint" id="wsHint" style="margin:10px 0 0"></p>' +

    '<label>Temperature</label><div class="seg">' +
    '<button id="unitC">Celsius</button><button id="unitF">Fahrenheit</button></div>' +

    '<label>Clock font</label><select id="font">' + fonts + '</select>' +

    '<label>Clock</label><div class="seg">' +
    '<button id="clkA">Watch</button><button id="clk12">12 h</button>' +
    '<button id="clk24">24 h</button></div>' +

    '<label>All-day events</label><div class="seg">' +
    '<button id="adShow">Show</button><button id="adSkip">Skip</button></div>' +

    '<label>Light/Dark switch</label><div class="seg">' +
    '<button id="dnOff">Off</button><button id="dnAuto">Sunrise/Sunset</button>' +
    '<button id="dnMan">Times</button></div>' +
    '<div class="times">' +
    '<div><b>Light at</b><input type="time" id="lt"></div>' +
    '<div><b>Dark at</b><input type="time" id="dk"></div>' +
    '</div>' +
    '<p class="hint" id="dnNow" style="margin:10px 0 0"></p>' +

    '<label>Colour preset</label><select id="preset">' + options + '</select>' +

    '<label>Colours</label><div class="colors">' +
    '<div class="sw"><input type="color" id="bg"><b>Background</b></div>' +
    '<div class="sw"><input type="color" id="fg"><b>Text</b></div>' +
    '<div class="sw"><input type="color" id="ac"><b>Accent</b></div>' +
    '<div class="sw"><input type="color" id="sec"><b>Weather</b></div>' +
    '</div>' +

    FACE +

    '<script>' +
    'var PRESETS=' + JSON.stringify(PRESETS) + ';' +
    'var FONTS=' + JSON.stringify(CLOCK_FONTS) + ';' +
    'var state=' + JSON.stringify(settings) + ';' +
    SCRIPT +
    '</script></body></html>';
}

module.exports = {
  PRESETS: PRESETS,
  DEFAULTS: DEFAULTS,
  quantize: quantize,
  toInt: toInt,
  colorsOf: colorsOf,
  page: page
};
