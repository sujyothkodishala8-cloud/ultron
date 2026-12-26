/* =================================================================
   ULTRON - personal dashboard application
   Plain JS, no build step, no dependencies. Everything is stored in
   this browser (localStorage); nothing is sent anywhere except the
   AI provider and weather service you configure.
   ================================================================= */
(function () {
  "use strict";

  /* ------------------------------------------------------------------
     0. Constants & tiny helpers
     ------------------------------------------------------------------ */
  var DAY = 86400000;
  var KEY = {
    config: "ultronConfigV1",
    tasks: "ultronTasksV1",
    agenda: "ultronAgendaV1",
    stats: "ultronStatsV1",
    chat: "ultronChatV1",
    weather: "ultronWeatherV1",
    notifications: "ultronNotifV1",
    setup: "ultronSetupV1"
  };

  var DEFAULTS = {
    // Generic out of the box: no name or city is baked in. The welcome dialog on
    // first run (and Settings → Operator) fills these in and keeps them in this browser.
    owner: "",
    location: { name: "", code: "", latitude: null, longitude: null, timezone: "auto" },
    provider: "gemini",
    gemini: { apiKey: "", model: "gemini-3.1-flash-lite", fallbackModels: ["gemini-flash-lite-latest", "gemini-3.5-flash-lite"] },
    ollama: { baseUrl: "http://127.0.0.1:11434", model: "qwen3.5:4b" },
    openai: { baseUrl: "https://api.openai.com/v1", apiKey: "", model: "gpt-4o-mini" },
    voice: { language: "en-IN", speakReplies: true, soundEffects: true },
    weatherRefreshMinutes: 20,
    notify: { desktop: true, agendaAlerts: true, lowBattery: true },
    // App launcher tiles. Apps run through the local bridge (serve.py); when url is
    // present the browser tab is used as a fallback while the bridge is offline.
    launcher: [
      { id: "browser", label: "Browser", icon: "globe", url: "https://www.google.com" },
      { id: "vscode", label: "VS Code", icon: "code" },
      { id: "terminal", label: "Terminal", icon: "terminal" },
      { id: "explorer", label: "Files", icon: "folder" },
      { id: "notepad", label: "Notepad", icon: "note" },
      { id: "calculator", label: "Calculator", icon: "calc" },
      { id: "spotify", label: "Spotify", icon: "music", url: "https://open.spotify.com" },
      { id: "settings", label: "PC Settings", icon: "gear" }
    ],
    quickLinks: {
      youtube: "https://www.youtube.com", github: "https://github.com", gmail: "https://mail.google.com",
      google: "https://www.google.com", maps: "https://maps.google.com", spotify: "https://open.spotify.com",
      whatsapp: "https://web.whatsapp.com", chatgpt: "https://chatgpt.com", calendar: "https://calendar.google.com"
    },
    // Add-on switches: hide the launcher dock or the quick command chips.
    addons: { launcher: true, quickCommands: true }
  };

  // Desktop apps the local bridge is allowed to launch (mirrors ALLOWED in serve.py).
  // Everything else is a "link-" tile that simply opens its URL in a new tab.
  var TILE_APPS = [
    ["browser", "Browser"], ["vscode", "VS Code"], ["terminal", "Terminal"], ["explorer", "Files"],
    ["notepad", "Notepad"], ["calculator", "Calculator"], ["spotify", "Spotify"], ["settings", "PC Settings"],
    ["taskmgr", "Task Manager"], ["paint", "Paint"], ["cmd", "Command Prompt"], ["powershell", "PowerShell"]
  ];
  var TILE_APP_NAMES = {}; TILE_APPS.forEach(function (p) { TILE_APP_NAMES[p[0]] = p[1]; });
  var TILE_ICON_NAMES = { globe: "Globe", code: "Code", terminal: "Terminal", folder: "Folder", note: "Note", calc: "Calculator", music: "Music", gear: "Gear", link: "Link", mail: "Mail", bolt: "Lightning" };
  var TILE_LIMIT = 16;
  var LINK_LIMIT = 24;

  function $(id) { return document.getElementById(id); }
  function pad(n, len) { n = String(n); while (n.length < (len || 2)) n = "0" + n; return n; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function deepMerge(base, extra) {
    var out = Array.isArray(base) ? base.slice() : Object.assign({}, base || {});
    if (!extra || typeof extra !== "object") return out;
    Object.keys(extra).forEach(function (k) {
      var v = extra[k], b = base ? base[k] : undefined;
      if (v && typeof v === "object" && !Array.isArray(v) && b && typeof b === "object" && !Array.isArray(b)) {
        out[k] = deepMerge(b, v);
      } else if (v !== undefined) {
        out[k] = v;
      }
    });
    return out;
  }
  function load(key, fallback) {
    try { var raw = localStorage.getItem(key); return raw == null ? fallback : JSON.parse(raw); }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full or blocked */ }
  }
  function dayKey(d) { return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-"); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function timeAgo(ts) {
    var s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (s < 8) return "just now";
    if (s < 60) return s + "s ago";
    var m = Math.floor(s / 60);
    if (m < 60) return m + "m ago";
    return Math.floor(m / 60) + "h ago";
  }
  function parseHM(str) {
    var m = String(str || "").match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }
  function minutesToHM(mins) { mins = ((mins % 1440) + 1440) % 1440; return pad(Math.floor(mins / 60)) + ":" + pad(mins % 60); }

  /* ------------------------------------------------------------------
     1. Configuration
     ------------------------------------------------------------------ */
  var fileCfg = deepMerge(DEFAULTS, window.ULTRON_CONFIG || {});
  var savedCfg = load(KEY.config, null);
  var cfg = savedCfg ? deepMerge(fileCfg, savedCfg) : deepMerge(DEFAULTS, {});

  // A blank saved key must never switch off the built-in shared key from config.js,
  // so every visitor can chat out of the box (Settings can still override it).
  function builtinGeminiKey() { return ((fileCfg.gemini && fileCfg.gemini.apiKey) || "").trim(); }
  if (!((cfg.gemini && cfg.gemini.apiKey) || "").trim()) cfg.gemini.apiKey = builtinGeminiKey();

  function persistConfig() { save(KEY.config, cfg); }
  function resetConfig() {
    try { localStorage.removeItem(KEY.config); } catch (e) {}
    cfg = deepMerge(fileCfg, {});
  }

  /* ------------------------------------------------------------------
     2. Application state + first-run starter data
     ------------------------------------------------------------------ */
  function seedTasks() {
    return [
      { id: uid(), text: "Review today's top 3 priorities", done: false, createdAt: Date.now() },
      { id: uid(), text: "Clear inbox and reply to pending messages", done: false, createdAt: Date.now() },
      { id: uid(), text: "30 minutes of focused learning", done: false, createdAt: Date.now() }
    ];
  }
  function seedAgenda() {
    return [
      { id: uid(), time: "07:00", title: "Morning routine", tag: "ROUTINE" },
      { id: uid(), time: "09:30", title: "Deep work block", tag: "DEEP WORK" },
      { id: uid(), time: "13:00", title: "Lunch break", tag: "BREAK" },
      { id: uid(), time: "15:00", title: "Admin and replies", tag: "ADMIN" },
      { id: uid(), time: "18:30", title: "Walk and wind down", tag: "WELLNESS" },
      { id: uid(), time: "21:30", title: "Plan tomorrow", tag: "ROUTINE" }
    ];
  }
  function seedStats() {
    var stats = {}, base = [2, 3, 1, 4, 2, 3];
    for (var i = 6; i >= 1; i--) stats[dayKey(addDays(new Date(), -i))] = base[6 - i];
    return stats;
  }
  var state = {
    tasks: (function () { var v = load(KEY.tasks, null); return Array.isArray(v) ? v : seedTasks(); })(),
    agenda: (function () { var v = load(KEY.agenda, null); return Array.isArray(v) ? v : seedAgenda(); })(),
    stats: (function () { var v = load(KEY.stats, null); return v && typeof v === "object" ? v : seedStats(); })(),
    weather: load(KEY.weather, null),
    history: [],
    orbState: "idle",
    listening: false,
    busy: false,
    speaking: false,
    timer: { endAt: 0, total: 0, active: false },
    abort: null,
    streamBubble: null,
    uptimeStart: Date.now(),
    lastExchangeAt: 0,
    /* v5 modules */
    sysOnline: null,          // null = checking, true = local bridge reachable, false = offline
    sys: null,                // last /api/system payload
    sysHistory: [],           // recent CPU samples for the sparkline
    viewDate: dayKey(new Date()),
    calMonth: { y: new Date().getFullYear(), m: new Date().getMonth() },
    agendaView: "list",
    notifications: (function () { var v = load(KEY.notifications, []); return Array.isArray(v) ? v : []; })(),
    notifiedBlocks: {},
    lowBattNotified: false,
    battery: null
  };

  /* Agenda blocks are stored per calendar day. Older saves had no date: treat them as today. */
  (function migrateAgendaDates() {
    var today = dayKey(new Date()), changed = false;
    state.agenda.forEach(function (b) {
      if (b && !b.date) { b.date = today; changed = true; }
    });
    if (changed) save(KEY.agenda, state.agenda);
  })();

  /* element shortcuts */
  var el = {
    clockTime: $("clockTime"), clockMs: $("clockMs"), clockDate: $("clockDate"), clockDateText: $("clockDateText"),
    weatherPillText: $("weatherPillText"), soundToggle: $("soundToggle"), settingsBtn: $("settingsBtn"),
    notifyBtn: $("notifyBtn"), notifyBadge: $("notifyBadge"), notifyPopover: $("notifyPopover"), notifyList: $("notifyList"),
    notifyPerm: $("notifyPerm"), notifyEnable: $("notifyEnable"), notifyRead: $("notifyRead"), notifyClear: $("notifyClear"),
    sessionUptime: $("sessionUptime"),
    vitalUplink: $("vitalUplink"), uplinkValue: $("uplinkValue"), uplinkBar: $("uplinkBar"), uplinkSub: $("uplinkSub"),
    vitalAi: $("vitalAi"), aiValue: $("aiValue"), aiBar: $("aiBar"), aiSub: $("aiSub"),
    vitalVoice: $("vitalVoice"), voiceValue: $("voiceValue"), voiceBar: $("voiceBar"), voiceSub: $("voiceSub"),
    vitalPower: $("vitalPower"), powerValue: $("powerValue"), powerBar: $("powerBar"), powerSub: $("powerSub"),
    vitalCpu: $("vitalCpu"), cpuValue: $("cpuValue"), cpuBar: $("cpuBar"), cpuSub: $("cpuSub"),
    vitalMem: $("vitalMem"), memValue: $("memValue"), memBar: $("memBar"), memSub: $("memSub"),
    siHost: $("siHost"), siOs: $("siOs"), siUptime: $("siUptime"), siDisplay: $("siDisplay"),
    launcherDock: $("launcherDock"), quickGrid: $("quickGrid"),
    launcherGrid: $("launcherGrid"), launcherStatus: $("launcherStatus"),
    agendaDate: $("agendaDate"), agendaCount: $("agendaCount"), agendaList: $("agendaList"), agendaForm: $("agendaForm"), agendaFoot: $("agendaFoot"),
    colLeft: document.querySelector(".col-left"),
    agendaView: $("agendaView"), calendarView: $("calendarView"), tabAgenda: $("tabAgenda"), tabCalendar: $("tabCalendar"),
    todayBtn: $("todayBtn"), calMonth: $("calMonth"), calPrev: $("calPrev"), calNext: $("calNext"), calGrid: $("calGrid"), calHint: $("calHint"),
    addBlockBtn: $("addBlockBtn"), agendaTime: $("agendaTime"), agendaTitle: $("agendaTitleInput"), agendaTag: $("agendaTag"), agendaCancel: $("agendaCancel"),
    orbStage: $("orbStage"), orbCanvas: $("orbCanvas"), orbTrigger: $("orbTrigger"),
    orbState: $("orbState"), orbStateLabel: $("orbStateLabel"), orbHint: $("orbHint"),
    timerChip: $("timerChip"), timerClock: $("timerClock"), timerBar: $("timerBar"), timerCancel: $("timerCancel"),
    focusDate: $("focusDate"), focusDone: $("focusDone"), focusTotal: $("focusTotal"), focusPct: $("focusPct"),
    focusProgressTrack: $("focusProgressTrack"), focusProgress: $("focusProgress"),
    focusSpark: $("focusSpark"), sparkDays: $("sparkDays"), sparkTotal: $("sparkTotal"),
    clearDoneBtn: $("clearDoneBtn"), taskList: $("taskList"), taskForm: $("taskForm"), taskInput: $("taskInput"),
    weatherIcon: $("weatherIcon"), weatherTemp: $("weatherTemp"), weatherDesc: $("weatherDesc"),
    weatherFeels: $("weatherFeels"), weatherHumidity: $("weatherHumidity"),
    nextTitle: $("nextTitle"), nextMeta: $("nextMeta"), briefBtn: $("briefBtn"),
    console: $("console"), consoleSub: $("consoleSub"), consoleMic: $("consoleMic"), consoleClear: $("consoleClear"),
    consoleClose: $("consoleClose"), chatLog: $("chatLog"), suggestions: $("suggestions"),
    composer: $("composer"), promptInput: $("promptInput"), sendButton: $("sendButton"),
    toast: $("toast"),
    settingsDialog: $("settingsDialog"), settingsForm: $("settingsForm"), settingsClose: $("settingsClose"),
    settingsCancel: $("cancelSettingsBtn"), resetSettingsBtn: $("resetSettingsBtn"),
    setName: $("setName"), citySearch: $("citySearch"), citySearchBtn: $("citySearchBtn"), cityResults: $("cityResults"),
    setProvider: $("setProvider"),
    setGeminiKey: $("setGeminiKey"), setGeminiModel: $("setGeminiModel"), testGeminiBtn: $("testGeminiBtn"), geminiHint: $("geminiHint"),
    setOllamaUrl: $("setOllamaUrl"), setOllamaModel: $("setOllamaModel"),
    detectModelsBtn: $("detectModelsBtn"), ollamaModels: $("ollamaModels"), ollamaHint: $("ollamaHint"),
    setOpenaiUrl: $("setOpenaiUrl"), setOpenaiModel: $("setOpenaiModel"), setOpenaiKey: $("setOpenaiKey"),
    setVoiceLang: $("setVoiceLang"), setSpeak: $("setSpeak"), setChime: $("setChime"), setNotify: $("setNotify"),
    tileEditor: $("tileEditor"), linkEditor: $("linkEditor"), addTileBtn: $("addTileBtn"), addLinkBtn: $("addLinkBtn"),
    setAddonLauncher: $("setAddonLauncher"), setAddonQuick: $("setAddonQuick"),
    setupDialog: $("setupDialog"), setupForm: $("setupForm"), setupName: $("setupName"), setupCity: $("setupCity"),
    setupHint: $("setupHint"), setupSkipBtn: $("setupSkipBtn")
  };

  /* ------------------------------------------------------------------
     3. Toast + sound effects
     ------------------------------------------------------------------ */
  var toastTimer = 0;
  function toast(message, tone) {
    el.toast.textContent = message;
    el.toast.dataset.tone = tone || "";
    el.toast.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove("is-show"); }, 3400);
  }

  var audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { audioCtx = new AC(); } catch (e) { return null; }
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
    return audioCtx;
  }
  function tone(freq, delay, dur, type, peak) {
    var ctx = ensureAudio(); if (!ctx) return;
    var t0 = ctx.currentTime + delay;
    var osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak || 0.05, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.03);
  }
  function playFx(kind) {
    if (!cfg.voice.soundEffects) return;
    try {
      if (kind === "listen") { tone(660, 0, 0.12, "sine", 0.05); tone(990, 0.07, 0.16, "sine", 0.05); }
      else if (kind === "send") { tone(560, 0, 0.07, "triangle", 0.035); }
      else if (kind === "done") { tone(880, 0, 0.14, "sine", 0.05); tone(1318, 0.09, 0.22, "sine", 0.045); }
      else if (kind === "error") { tone(330, 0, 0.16, "triangle", 0.055); tone(247, 0.11, 0.24, "triangle", 0.055); }
      else if (kind === "alarm") { tone(880, 0, 0.16, "sine", 0.07); tone(1175, 0.18, 0.16, "sine", 0.07); tone(880, 0.36, 0.16, "sine", 0.07); tone(1175, 0.54, 0.3, "sine", 0.07); }
      else if (kind === "notify") { tone(740, 0, 0.12, "sine", 0.045); tone(1108, 0.1, 0.2, "sine", 0.045); }
    } catch (e) { /* audio unavailable */ }
  }

  /* ------------------------------------------------------------------
     4. Clock + session uptime
     ------------------------------------------------------------------ */
  var lastClockDate = "";
  function tickClock() {
    var d = new Date();
    el.clockTime.textContent = pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
    el.clockMs.textContent = "." + pad(Math.floor(d.getMilliseconds() / 10));
    if (el.clockDateText) {
      var ds = WDAYS[d.getDay()] + " · " + pad(d.getDate()) + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
      if (ds !== lastClockDate) { lastClockDate = ds; el.clockDateText.textContent = ds; }
    }
  }
  function tickUptime() {
    var s = Math.floor((Date.now() - state.uptimeStart) / 1000);
    el.sessionUptime.textContent = "SESSION " + pad(Math.floor(s / 3600)) + ":" + pad(Math.floor(s / 60) % 60) + ":" + pad(s % 60);
  }
  function startClock() {
    tickClock();
    (function loop() { tickClock(); setTimeout(loop, 40); })();
    tickUptime();
    setInterval(function () { tickUptime(); renderAgenda(); renderFocus(); renderBriefing(); }, 30000);
  }

  /* ------------------------------------------------------------------
     5. Weather (Open-Meteo, no API key) + icons
     ------------------------------------------------------------------ */
  var WCODE = {
    0: ["Clear sky", "clear"], 1: ["Mainly clear", "partly"], 2: ["Partly cloudy", "partly"], 3: ["Overcast", "cloudy"],
    45: ["Foggy", "fog"], 48: ["Freezing fog", "fog"],
    51: ["Light drizzle", "rain"], 53: ["Drizzle", "rain"], 55: ["Heavy drizzle", "rain"],
    56: ["Freezing drizzle", "rain"], 57: ["Freezing drizzle", "rain"],
    61: ["Light rain", "rain"], 63: ["Moderate rain", "rain"], 65: ["Heavy rain", "rain"],
    66: ["Freezing rain", "rain"], 67: ["Freezing rain", "rain"],
    71: ["Light snow", "snow"], 73: ["Snow", "snow"], 75: ["Heavy snow", "snow"], 77: ["Snow grains", "snow"],
    80: ["Light showers", "rain"], 81: ["Rain showers", "rain"], 82: ["Violent showers", "rain"],
    85: ["Snow showers", "snow"], 86: ["Heavy snow showers", "snow"],
    95: ["Thunderstorm", "thunder"], 96: ["Thunderstorm, hail", "thunder"], 99: ["Severe thunderstorm", "thunder"]
  };
  function weatherInfo(code) { return WCODE[code] || ["Current conditions", "cloudy"]; }

  function weatherSvg(group) {
    var open = '<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">';
    var sun = '<circle cx="24" cy="24" r="8" stroke="currentColor" stroke-width="2.2"/><path d="M24 7v5M24 36v5M7 24h5M36 24h5M12 12l3.5 3.5M32.5 32.5 36 36M36 12l-3.5 3.5M15.5 32.5 12 36" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';
    var cloud = '<path d="M15 34h19a6.5 6.5 0 0 0 .8-13 9.5 9.5 0 0 0-18.2-2.4A7.8 7.8 0 0 0 15 34Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>';
    var drops = '<path d="M17 38.5l-1.5 3M25 38.5l-1.5 3M33 38.5l-1.5 3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';
    if (group === "clear") return open + sun + "</svg>";
    if (group === "partly") return open + '<circle cx="18" cy="18" r="6" stroke="currentColor" stroke-width="2.2"/><path d="M18 6v3M6 18h3M9.5 9.5l2 2M26.5 9.5l-2 2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M17 37h17a5.5 5.5 0 0 0 .7-11 8 8 0 0 0-15.4-2A6.6 6.6 0 0 0 17 37Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>' + "</svg>";
    if (group === "cloudy") return open + '<path d="M12 36h22a7 7 0 0 0 .9-14 10 10 0 0 0-19.2-2.5A8.3 8.3 0 0 0 12 36Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>' + "</svg>";
    if (group === "fog") return open + cloud + '<path d="M10 39h28M14 43h20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' + "</svg>";
    if (group === "rain") return open + '<path d="M14 31h20a6 6 0 0 0 .7-12 9 9 0 0 0-17.3-2.2A7.2 7.2 0 0 0 14 31Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>' + drops + "</svg>";
    if (group === "thunder") return open + '<path d="M14 30h20a6 6 0 0 0 .7-12 9 9 0 0 0-17.3-2.2A7.2 7.2 0 0 0 14 30Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="m25 32-4 7h5l-2.5 6 7.5-9h-5l2-4Z" fill="currentColor"/>' + "</svg>";
    if (group === "snow") return open + '<path d="M14 31h20a6 6 0 0 0 .7-12 9 9 0 0 0-17.3-2.2A7.2 7.2 0 0 0 14 31Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M17 37v4M15 39h4M25 37v4M23 39h4M33 37v4M31 39h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' + "</svg>";
    return open + cloud + "</svg>";
  }

  function fetchWithTimeout(url, options, ms) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms || 8000);
    var opts = Object.assign({}, options || {}, { signal: ctrl.signal });
    return fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r;
    }).finally(function () { clearTimeout(timer); });
  }

  var weatherPending = null;
  function hasLocation() {
    var l = cfg.location || {};
    return l.latitude != null && l.longitude != null && l.latitude !== "" && l.longitude !== "" &&
      isFinite(Number(l.latitude)) && isFinite(Number(l.longitude)) && Math.abs(Number(l.latitude)) <= 90 && Math.abs(Number(l.longitude)) <= 180;
  }
  function weatherFresh() {
    var w = state.weather;
    return !!(hasLocation() && w && w.lat === Number(cfg.location.latitude) && w.lon === Number(cfg.location.longitude) && (Date.now() - w.fetchedAt) < cfg.weatherRefreshMinutes * 60000);
  }
  function ensureWeather(force) {
    if (!hasLocation()) { renderWeather(); return Promise.resolve(null); }
    if (!force && weatherFresh()) { renderWeather(); return Promise.resolve(state.weather); }
    if (weatherPending) return weatherPending;
    var loc = cfg.location;
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + encodeURIComponent(loc.latitude) +
      "&longitude=" + encodeURIComponent(loc.longitude) +
      "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto";
    weatherPending = fetchWithTimeout(url, {}, 8000).then(function (r) { return r.json(); }).then(function (data) {
      var c = data && data.current;
      if (!c) throw new Error("No current weather in response");
      state.weather = {
        fetchedAt: Date.now(), lat: Number(loc.latitude), lon: Number(loc.longitude),
        temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature),
        humidity: Math.round(c.relative_humidity_2m), wind: Math.round(c.wind_speed_10m),
        code: c.weather_code
      };
      save(KEY.weather, state.weather);
      renderWeather();
      renderBriefing();
      return state.weather;
    }).catch(function () {
      renderWeather();
      renderBriefing();
      return null;
    }).finally(function () { weatherPending = null; });
    return weatherPending;
  }
  function weatherLine() {
    var w = state.weather;
    if (!w || !weatherFresh()) return null;
    var info = weatherInfo(w.code);
    return info[0] + ", " + w.temp + " degrees in " + cfg.location.name + " (feels like " + w.feels + ", humidity " + w.humidity + " percent).";
  }
  function renderWeather() {
    var w = state.weather, fresh = weatherFresh();
    if (!hasLocation()) {
      el.weatherIcon.innerHTML = weatherSvg("partly");
      el.weatherTemp.textContent = "--";
      el.weatherDesc.textContent = "Set your city in Settings to see local weather";
      el.weatherFeels.textContent = "--";
      el.weatherHumidity.textContent = "--%";
      el.weatherPillText.textContent = "SET LOCATION";
      el.weatherPillText.parentElement.title = "No city set yet · click to choose one in Settings";
      return;
    }
    if (!w) {
      el.weatherIcon.innerHTML = weatherSvg("cloudy");
      el.weatherTemp.textContent = "--";
      el.weatherDesc.textContent = "Weather unavailable - tap to retry";
      el.weatherFeels.textContent = "--";
      el.weatherHumidity.textContent = "--%";
      el.weatherPillText.textContent = (cfg.location.code || "WX") + " · --" + String.fromCharCode(176) + "C";
      return;
    }
    var info = weatherInfo(w.code);
    el.weatherIcon.innerHTML = weatherSvg(info[1]);
    el.weatherTemp.textContent = w.temp;
    el.weatherDesc.textContent = info[0] + " · " + (w.wind != null ? "wind " + w.wind + " km/h" : cfg.location.name);
    el.weatherFeels.textContent = w.feels + String.fromCharCode(176) + "C";
    el.weatherHumidity.textContent = w.humidity + "%";
    el.weatherPillText.textContent = (cfg.location.code || "WX") + " · " + w.temp + String.fromCharCode(176) + "C";
    el.weatherPillText.parentElement.title = (fresh ? "Weather for " : "Cached weather for ") + cfg.location.name + " · click to refresh";
  }

  /* ------------------------------------------------------------------
     6. System vitals
     ------------------------------------------------------------------ */
  var aiCoreOnline = null; // true | false | null (checking)
  function setVital(row, valueEl, barEl, subEl, tone, label, pct, sub) {
    row.dataset.tone = tone;
    valueEl.textContent = label;
    barEl.style.width = clamp(pct, 4, 100) + "%";
    subEl.textContent = sub;
  }

  function checkUplink() {
    var online = navigator.onLine !== false;
    if (online) setVital(el.vitalUplink, el.uplinkValue, el.uplinkBar, el.uplinkSub, "good", "ONLINE", 100, "Network reachable");
    else setVital(el.vitalUplink, el.uplinkValue, el.uplinkBar, el.uplinkSub, "bad", "OFFLINE", 14, "No internet connection");
  }

  function checkAiCore() {
    var p = cfg.provider;
    if (p === "offline") {
      aiCoreOnline = false;
      setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "muted", "OFFLINE MODE", 30, "Local commands only · change in settings");
      updateConsoleSub();
      return Promise.resolve(false);
    }
    if (p === "gemini") {
      var gkey = (cfg.gemini.apiKey || "").trim();
      if (gkey) {
        aiCoreOnline = true;
        setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "good", "GEMINI READY", 92, (cfg.gemini.model || "gemini") + " · Google AI");
      } else {
        aiCoreOnline = false;
        setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "warn", "NO API KEY", 26, "Add a Gemini key in settings to chat");
      }
      updateConsoleSub();
      return Promise.resolve(!!gkey);
    }
    if (p === "openai") {
      var key = (cfg.openai.apiKey || "").trim();
      if (key) {
        aiCoreOnline = true;
        setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "good", "REMOTE READY", 88, cfg.openai.model + " · OpenAI-compatible");
      } else {
        aiCoreOnline = false;
        setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "warn", "NO API KEY", 26, "Add a key in settings, or switch to Ollama");
      }
      updateConsoleSub();
      return Promise.resolve(!!key);
    }
    // local Ollama
    setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "muted", "CHECKING", 45, "Looking for a local model...");
    var base = (cfg.ollama.baseUrl || DEFAULTS.ollama.baseUrl).replace(/\/+$/, "");
    return fetchWithTimeout(base + "/api/tags", { method: "GET" }, 4500).then(function (r) { return r.json(); }).then(function (data) {
      var names = (data.models || []).map(function (m) { return m.name; });
      var want = cfg.ollama.model;
      var exact = names.indexOf(want) >= 0 || names.indexOf(want + ":latest") >= 0;
      el.ollamaModels.innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join("");
      if (exact) {
        aiCoreOnline = true;
        setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "good", "ONLINE", 100, want + " · local · private");
      } else if (names.length) {
        aiCoreOnline = false;
        setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "warn", "MODEL MISSING", 40, "Installed: " + names.join(", ").slice(0, 70));
      } else {
        aiCoreOnline = false;
        setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "warn", "NO MODELS", 26, "Run: ollama pull " + want);
      }
      updateConsoleSub();
      return aiCoreOnline;
    }).catch(function () {
      aiCoreOnline = false;
      setVital(el.vitalAi, el.aiValue, el.aiBar, el.aiSub, "warn", "UNREACHABLE", 22, "Start Ollama, or switch provider in settings");
      updateConsoleSub();
      return false;
    });
  }
  function updateConsoleSub() {
    if (state.busy) { el.consoleSub.textContent = "Working on it..."; return; }
    var p = cfg.provider, s;
    if (p === "offline") s = "Offline mode · local commands only";
    else if (p === "gemini") s = (cfg.gemini.apiKey ? cfg.gemini.model : "No Gemini API key") + " · Google Gemini";
    else if (p === "openai") s = (cfg.openai.apiKey ? cfg.openai.model : "No API key") + " · remote";
    else s = cfg.ollama.model + (aiCoreOnline === false ? " · core offline" : aiCoreOnline ? " · local core online" : " · checking core...");
    el.consoleSub.textContent = s;
  }

  function initVoiceVital() {
    var sr = androidHasSpeech() || !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    var tts = androidHasTts() || ("speechSynthesis" in window && "SpeechSynthesisUtterance" in window);
    if (sr && tts) setVital(el.vitalVoice, el.voiceValue, el.voiceBar, el.voiceSub, "good", "READY", 100, "Speech in · speech out");
    else if (tts) setVital(el.vitalVoice, el.voiceValue, el.voiceBar, el.voiceSub, "warn", "OUTPUT ONLY", 55, "Speech out only · use Chrome or Edge for voice input");
    else if (sr) setVital(el.vitalVoice, el.voiceValue, el.voiceBar, el.voiceSub, "warn", "INPUT ONLY", 55, "Speech in only · replies stay on screen");
    else setVital(el.vitalVoice, el.voiceValue, el.voiceBar, el.voiceSub, "bad", "UNAVAILABLE", 10, "This browser has no speech support");
  }

  function initPower() {
    if (!navigator.getBattery) {
      setVital(el.vitalPower, el.powerValue, el.powerBar, el.powerSub, "muted", "--", 40, "Battery info not available on this device");
      return;
    }
    navigator.getBattery().then(function (b) {
      function paint() {
        var pct = Math.round(b.level * 100);
        var tone = b.charging ? "good" : pct <= 20 ? "bad" : pct <= 40 ? "warn" : "good";
        setVital(el.vitalPower, el.powerValue, el.powerBar, el.powerSub, tone, pct + "%", pct,
          (b.charging ? "Charging" : "On battery") + (b.charging && b.chargingTime && isFinite(b.chargingTime) && pct < 100 ? " · full in " + Math.round(b.chargingTime / 60) + " min" : " · " + cfg.location.code + " node"));
      }
      paint();
      b.addEventListener("levelchange", paint);
      b.addEventListener("chargingchange", paint);
    }).catch(function () {
      setVital(el.vitalPower, el.powerValue, el.powerBar, el.powerSub, "muted", "--", 40, "Battery info not available on this device");
    });
  }

  /* ------------------------------------------------------------------
     6b. Local bridge: live system info + CPU / RAM monitoring
     ------------------------------------------------------------------ */
  function bridgeHeaders(extra) {
    return Object.assign({ "X-Ultron-Bridge": "1" }, extra || {});
  }
  function fmtGB(bytes) { return (Number(bytes || 0) / 1073741824).toFixed(1); }
  function fmtUptime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var d = Math.floor(sec / 86400), h = Math.floor(sec / 3600) % 24, m = Math.floor(sec / 60) % 60;
    if (d) return d + "d " + pad(h) + "h " + pad(m) + "m";
    if (h) return h + "h " + pad(m) + "m";
    return m + "m " + pad(sec % 60) + "s";
  }
  function browserPlatform() {
    try {
      if (navigator.userAgentData && navigator.userAgentData.platform) return navigator.userAgentData.platform;
    } catch (e) {}
    return navigator.platform || "Browser";
  }
  function screenInfo() {
    return screen.width + "×" + screen.height + (navigator.hardwareConcurrency ? " · " + navigator.hardwareConcurrency + " cores" : "");
  }
  function browserSystemInfo() {
    var dm = navigator.deviceMemory ? "about " + navigator.deviceMemory + " GB RAM (browser estimate)" : "RAM not exposed by this browser";
    return browserPlatform() + ", " + (navigator.hardwareConcurrency || "unknown") + " logical cores, " + dm + ", screen " + screen.width + "×" + screen.height + ".";
  }
  var sysPolling = false;
  function pollSystem() {
    if (sysPolling) return;
    sysPolling = true;
    fetchWithTimeout("./api/system", { cache: "no-store", headers: bridgeHeaders() }, 4500)
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok || !d.cpu || !d.memory) throw new Error("bad payload");
        state.sysOnline = true;
        state.sys = d;
        state.sysHistory.push({ t: Date.now(), cpu: Number(d.cpu.percent) || 0, mem: Number(d.memory.percent) || 0 });
        if (state.sysHistory.length > 48) state.sysHistory.shift();
        if (d.battery) { state.battery = d.battery; maybeLowBattery(d.battery.percent, d.battery.plugged); }
        renderSystem();
      })
      .catch(function () {
        if (state.sysOnline !== false) {
          state.sysOnline = false;
          state.sys = null;
          state.sysHistory = [];
          renderSystem();
        }
      })
      .finally(function () { sysPolling = false; });
  }
  function setSysInfo(node, text, title) {
    if (!node) return;
    node.textContent = text;
    node.title = title || text;
  }
  function renderSystem() {
    var s = state.sys, online = state.sysOnline === true;
    if (online) {
      var cpu = clamp(Math.round(s.cpu.percent), 0, 100);
      var cpuTone = cpu >= 85 ? "bad" : cpu >= 60 ? "warn" : "good";
      setVital(el.vitalCpu, el.cpuValue, el.cpuBar, el.cpuSub, cpuTone, cpu + "%", Math.max(cpu, 3),
        (s.cpu.name || "CPU") + " · " + (s.cpu.logical || "?") + " threads");
      el.cpuBar.style.width = Math.max(cpu, 3) + "%";
      var mem = clamp(Math.round(s.memory.percent), 0, 100);
      var memTone = mem >= 88 ? "bad" : mem >= 72 ? "warn" : "good";
      setVital(el.vitalMem, el.memValue, el.memBar, el.memSub, memTone, mem + "%", Math.max(mem, 3),
        fmtGB(s.memory.used) + " of " + fmtGB(s.memory.total) + " GB used · " + fmtGB(Math.max(0, s.memory.total - s.memory.used)) + " GB free");
      el.memBar.style.width = Math.max(mem, 3) + "%";
      setSysInfo(el.siHost, s.host.hostname, "Host " + s.host.hostname + " · " + s.host.arch);
      setSysInfo(el.siOs, s.host.os);
      setSysInfo(el.siUptime, fmtUptime(s.host.uptime), "Host uptime " + fmtUptime(s.host.uptime));
      setSysInfo(el.siDisplay, screenInfo());
      el.launcherStatus.textContent = "LOCAL BRIDGE · LIVE";
      el.launcherStatus.classList.remove("is-offline");
      return;
    }
    var checking = state.sysOnline === null;
    setVital(el.vitalCpu, el.cpuValue, el.cpuBar, el.cpuSub, "muted", checking ? "…" : "--", 4,
      checking ? "Looking for the local bridge…" : "Bridge offline · " + (navigator.hardwareConcurrency || "?") + " logical cores visible to browser");
    setVital(el.vitalMem, el.memValue, el.memBar, el.memSub, "muted", checking ? "…" : "--", 4,
      checking ? "Looking for the local bridge…" : "Run start-ultron.bat for live CPU / RAM monitoring");
    setSysInfo(el.siHost, checking ? "…" : "browser only");
    setSysInfo(el.siOs, browserPlatform());
    setSysInfo(el.siUptime, "--");
    setSysInfo(el.siDisplay, screenInfo());
    el.launcherStatus.textContent = checking ? "CONNECTING TO BRIDGE…" : "LIMITED · BRIDGE OFFLINE";
    el.launcherStatus.classList.toggle("is-offline", !checking);
  }
  function systemInfoText() {
    if (state.sysOnline === true && state.sys) {
      var s = state.sys;
      var bits = [];
      bits.push("Host **" + s.host.hostname + "** running " + s.host.os + " (" + s.host.arch + ").");
      bits.push("Processor: " + s.cpu.name + " (" + s.cpu.logical + " logical cores), currently at **" + Math.round(s.cpu.percent) + "%**.");
      bits.push("Memory: **" + Math.round(s.memory.percent) + "%** used — " + fmtGB(s.memory.used) + " of " + fmtGB(s.memory.total) + " GB.");
      if (s.disk) bits.push("Disk " + s.disk.mount + ": " + Math.round(s.disk.percent) + "% used (" + fmtGB(s.disk.total - s.disk.used) + " GB free).");
      bits.push("Uptime: " + fmtUptime(s.host.uptime) + ".");
      if (s.battery) bits.push("Battery: " + s.battery.percent + "%" + (s.battery.plugged ? " and on AC power." : " and running on battery."));
      return bits.join(" ");
    }
    if (state.sysOnline === null) return "I am still checking the local bridge - try again in a second.";
    return "The local bridge is offline, so I cannot read live CPU or memory. Start the dashboard with **start-ultron.bat** (serve.py) to enable monitoring. From the browser I can see: " + browserSystemInfo();
  }

  /* ------------------------------------------------------------------
     6c. App launcher (desktop apps through the local bridge)
     ------------------------------------------------------------------ */
  var LAUNCHER_ICONS = {
    globe: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.4" stroke="currentColor" stroke-width="1.6"/><path d="M3.6 12h16.8M12 3.6c2.5 2.4 3.8 5.2 3.8 8.4s-1.3 6-3.8 8.4c-2.5-2.4-3.8-5.2-3.8-8.4s1.3-6 3.8-8.4Z" stroke="currentColor" stroke-width="1.5"/></svg>',
    code: '<svg viewBox="0 0 24 24" fill="none"><path d="M8.4 7.2 3.6 12l4.8 4.8M15.6 7.2 20.4 12l-4.8 4.8M13.4 4.8l-2.8 14.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    terminal: '<svg viewBox="0 0 24 24" fill="none"><rect x="3.2" y="4.6" width="17.6" height="14.8" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="m7 9.4 3 2.6-3 2.6M12.4 15.2h4.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none"><path d="M3.4 7.2a2 2 0 0 1 2-2h4l2 2.2h7.2a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2V7.2Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none"><path d="M6.4 3.6h8.2l3 3v13.8H6.4V3.6Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14.4 3.8v3.2h3.2M9.2 11h5.6M9.2 14.2h5.6M9.2 17.2h3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    calc: '<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="3.2" width="14" height="17.6" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M8.2 7.2h7.6v3.2H8.2zM8.6 14h.01M12 14h.01M15.4 14h.01M8.6 17.2h.01M12 17.2h.01M15.4 17.2h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    music: '<svg viewBox="0 0 24 24" fill="none"><path d="M9.4 17.6V6.4l9-2v11" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="7" cy="17.6" r="2.5" stroke="currentColor" stroke-width="1.6"/><circle cx="16" cy="15.4" r="2.5" stroke="currentColor" stroke-width="1.6"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.6"/><path d="M12 3.6v2.2M12 18.2v2.2M3.6 12h2.2M18.2 12h2.2M6.1 6.1l1.5 1.5M16.4 16.4l1.5 1.5M17.9 6.1l-1.5 1.5M7.6 16.4l-1.5 1.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="6.6" stroke="currentColor" stroke-width="1.3" opacity=".4"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none"><path d="M10.2 13.8a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.4 1.4M13.8 10.2a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.4-1.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none"><rect x="3.2" y="5.4" width="17.6" height="13.2" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="m4.2 7.2 7.8 6 7.8-6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none"><path d="M13.2 3.4 5.6 13.4h5.6l-.8 7.2 7.6-10h-5.6l.8-7.2Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>'
  };
  var APP_ALIASES = {
    browser: ["browser", "web browser", "default browser", "internet"],
    vscode: ["vs code", "vscode", "visual studio code", "vs-code", "code editor"],
    terminal: ["terminal", "windows terminal", "wt"],
    explorer: ["files", "file explorer", "explorer", "file manager", "my files"],
    notepad: ["notepad", "note pad", "text editor", "notes"],
    calculator: ["calculator", "calc"],
    spotify: ["spotify", "spotify app", "spotify desktop"],
    settings: ["pc settings", "windows settings", "system settings", "computer settings"],
    taskmgr: ["task manager", "taskmgr"],
    paint: ["paint", "mspaint", "ms paint"],
    cmd: ["command prompt", "cmd"],
    powershell: ["powershell"]
  };
  function isLinkTile(id) { return String(id || "").indexOf("link-") === 0; }
  function launcherApps() { return Array.isArray(cfg.launcher) ? cfg.launcher : DEFAULTS.launcher; }
  function renderLauncher() {
    var apps = launcherApps();
    el.launcherGrid.innerHTML = apps.length ? apps.map(function (a) {
      return '<button type="button" class="launch-tile" data-launch="' + esc(a.id) + '" title="' + (isLinkTile(a.id) ? "Open " : "Launch ") + esc(a.label) + '">' +
        '<span class="launch-icon" aria-hidden="true">' + (LAUNCHER_ICONS[a.icon] || LAUNCHER_ICONS.gear) + '</span>' +
        '<span class="launch-label">' + esc(a.label) + '</span></button>';
    }).join("") : '<div class="launcher-empty">No launcher tiles yet — add some in Settings → Shortcuts &amp; add-ons.</div>';
  }
  function appAliasFromText(text) {
    var n = String(text || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    n = n.replace(/^(the|my)\s+/, "").replace(/\s+(app|application|program|desktop app)$/, "").trim();
    if (!n) return null;
    // Prefer what is actually on the launcher, so renamed/custom tiles answer to their labels.
    var tiles = launcherApps();
    for (var t = 0; t < tiles.length; t++) {
      if (String(tiles[t].label || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim() === n) return { id: tiles[t].id, label: tiles[t].label };
    }
    var ids = Object.keys(APP_ALIASES);
    for (var i = 0; i < ids.length; i++) {
      if (APP_ALIASES[ids[i]].indexOf(n) >= 0) {
        var tile = tiles.filter(function (a) { return a.id === ids[i]; })[0];
        if (tile) return { id: ids[i], label: tile.label };
        return { id: ids[i], label: (DEFAULTS.launcher.filter(function (a) { return a.id === ids[i]; })[0] || {}).label || ids[i] };
      }
    }
    return null;
  }
  function appById(id) {
    var list = launcherApps();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  /* Launch via bridge; falls back to the tile's url, if it has one. opts.quiet skips toasts. */
  function launchApp(id, opts) {
    opts = opts || {};
    var app = appById(id) || { id: id, label: id, icon: "gear" };
    function fallback(reason) {
      if (app.url) {
        var ok = openUrl(app.url);
        if (ok) return { ok: true, id: app.id, label: app.label, url: true };
        return { ok: false, id: app.id, label: app.label, error: "Your browser blocked the new tab" };
      }
      return { ok: false, id: app.id, label: app.label, error: reason || "not available" };
    }
    function done(res) {
      if (!opts.quiet) {
        if (res.ok) { playFx("done"); toast(res.url ? "Opened " + app.label + " in a new tab." : "Launched " + (res.label || app.label) + "."); }
        else toast("Could not launch " + app.label + ": " + (res.error || "not available") + (!app.url && state.sysOnline === false ? " (local bridge offline)" : ""), "bad");
      }
      return res;
    }
    if (!isLinkTile(app.id) && state.sysOnline === true) {
      return fetchWithTimeout("./api/launch", {
        method: "POST", headers: bridgeHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ id: id })
      }, 6000).then(function (r) { return r.json(); }).then(function (res) {
        if (res && res.ok) return done(res);
        return done(fallback((res && res.error) || "not available"));
      }).catch(function () {
        return done(fallback("the bridge did not answer"));
      });
    }
    return Promise.resolve(done(fallback(state.sysOnline === null ? "the local bridge is still connecting" : "the local bridge is offline")));
  }

  /* ------------------------------------------------------------------
     6d. Notifications (in-app centre + desktop alerts)
     ------------------------------------------------------------------ */
  var NOTIF_ICONS = {
    bell: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M6.3 10.2a5.7 5.7 0 0 1 11.4 0c0 4.3 1.5 5.6 2.3 6.4H4c.8-.8 2.3-2.1 2.3-6.4Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9.8 19.4a2.4 2.4 0 0 0 4.4 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    agenda: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none"><rect x="3.6" y="5" width="16.8" height="15" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M3.6 9.6h16.8M8 3.2v3.6M16 3.2v3.6M8.4 13.4h3M8.4 16.4h6.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    timer: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none"><circle cx="12" cy="13.2" r="7.6" stroke="currentColor" stroke-width="1.7"/><path d="M12 9.4v4l2.6 1.8M9.4 3.4h5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    system: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none"><rect x="3.6" y="5.4" width="16.8" height="11.2" rx="1.8" stroke="currentColor" stroke-width="1.7"/><path d="M9 20h6M12 16.8V20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'
  };
  /* Native Android notification bridge (system tray alerts). Absent in desktop browsers. */
  var ANDROID_NOTIFY = (function () {
    try {
      var b = window.AndroidNotify;
      return (b && typeof b.notify === "function") ? b : null;
    } catch (e) { return null; }
  })();
  var nativeNotifPerm = "default";
  var nativeNotifWaiters = [];
  if (ANDROID_NOTIFY) { try { nativeNotifPerm = String(ANDROID_NOTIFY.permission() || "default"); } catch (e) { nativeNotifPerm = "default"; } }
  window.__androidNotify = function (event, state) {
    if (event !== "permission") return;
    var prev = nativeNotifPerm;
    nativeNotifPerm = String(state || "denied");
    var waiters = nativeNotifWaiters.splice(0, nativeNotifWaiters.length);
    for (var i = 0; i < waiters.length; i++) { try { waiters[i](nativeNotifPerm); } catch (e) {} }
    if (nativeNotifPerm !== prev && typeof renderNotifications === "function") { try { renderNotifications(); } catch (e) {} }
  };
  function notifSupported() { return !!ANDROID_NOTIFY || typeof window.Notification === "function"; }
  function notifPermission() {
    if (ANDROID_NOTIFY) return nativeNotifPerm;
    try { return typeof window.Notification === "function" ? Notification.permission : "unsupported"; } catch (e) { return "unsupported"; }
  }
  function notifRequestPermission(cb) {
    if (ANDROID_NOTIFY) {
      if (cb) nativeNotifWaiters.push(cb);
      try { ANDROID_NOTIFY.requestPermission(); }
      catch (e) {
        nativeNotifWaiters = [];
        if (cb) cb("denied");
      }
      return;
    }
    if (typeof window.Notification !== "function") { if (cb) cb("unsupported"); return; }
    try {
      var p = Notification.requestPermission(function (perm) { if (cb) cb(perm || Notification.permission); });
      if (p && p.then) p.then(function (perm) { if (cb) cb(perm || Notification.permission); }).catch(function () {});
    } catch (e) { if (cb) cb("denied"); }
  }
  function notifCancelAll() {
    if (!ANDROID_NOTIFY) return;
    try { if (typeof ANDROID_NOTIFY.cancelAll === "function") ANDROID_NOTIFY.cancelAll(); } catch (e) {}
  }
  function saveNotifs() { save(KEY.notifications, state.notifications.slice(0, 40)); }
  function unreadCount() { return state.notifications.filter(function (n) { return !n.read; }).length; }

  /* Adds to the notification centre, shows a toast + chime, and fires a desktop alert when allowed. */
  function pushNotification(n) {
    n = n || {};
    var item = { id: uid(), ts: Date.now(), read: false, kind: n.kind || "bell", title: String(n.title || "ULTRON").slice(0, 90), body: String(n.body || "").slice(0, 220) };
    state.notifications.unshift(item);
    state.notifications = state.notifications.slice(0, 40);
    saveNotifs();
    renderNotifications();
    toast(item.title + (item.body ? " — " + item.body : ""));
    playFx("notify");
    if (notifPermission() === "granted" && !(cfg.notify && cfg.notify.desktop === false)) {
      if (ANDROID_NOTIFY) {
        try { ANDROID_NOTIFY.notify(item.title, item.body, "ultron-" + item.kind + "-" + item.id); } catch (e) {}
      } else {
        try {
          var d = new Notification(item.title, { body: item.body, tag: "ultron-" + item.kind + "-" + item.id, silent: true, icon: "./icon.svg" });
          d.onclick = function () { try { window.focus(); d.close(); } catch (e) {} };
        } catch (e) { /* some browsers only allow notifications from a service worker */ }
      }
    }
    return item;
  }
  function renderNotifications() {
    if (!el.notifyList) return;
    var unread = unreadCount();
    if (el.notifyBadge) {
      el.notifyBadge.hidden = unread === 0;
      el.notifyBadge.textContent = unread > 9 ? "9+" : String(unread);
    }
    el.notifyBtn.classList.toggle("has-unread", unread > 0);
    el.notifyBtn.setAttribute("aria-label", "Notifications" + (unread ? " (" + unread + " unread)" : ""));
    var perm = notifPermission();
    el.notifyPerm.classList.toggle("is-on", perm === "granted");
    el.notifyPerm.classList.toggle("is-blocked", perm === "denied" || perm === "unsupported");
    el.notifyPerm.textContent = perm === "granted" ? "DESKTOP ALERTS · ON" : perm === "denied" ? "DESKTOP ALERTS · BLOCKED" : perm === "unsupported" ? "DESKTOP ALERTS · UNSUPPORTED" : "DESKTOP ALERTS · OFF";
    if (perm === "granted") { el.notifyEnable.textContent = "Send test alert"; el.notifyEnable.disabled = false; }
    else if (perm === "denied") { el.notifyEnable.textContent = ANDROID_NOTIFY ? "Blocked — allow notifications in Android settings" : "Blocked — allow in browser site settings"; el.notifyEnable.disabled = true; }
    else if (perm === "unsupported") { el.notifyEnable.textContent = "Not supported in this browser"; el.notifyEnable.disabled = true; }
    else { el.notifyEnable.textContent = "Enable desktop alerts"; el.notifyEnable.disabled = false; }
    if (!state.notifications.length) {
      el.notifyList.innerHTML = '<div class="notify-empty">No notifications yet.<br>Agenda blocks, focus timers and low battery alerts will show up here.</div>';
      return;
    }
    el.notifyList.innerHTML = state.notifications.map(function (n) {
      return '<button type="button" class="notif-item' + (n.read ? "" : " is-unread") + '" data-nid="' + esc(n.id) + '" data-kind="' + esc(n.kind) + '">' +
        '<span class="notif-icon" aria-hidden="true">' + (NOTIF_ICONS[n.kind] || NOTIF_ICONS.bell) + '</span>' +
        '<span class="notif-copy"><strong>' + esc(n.title) + '</strong><span>' + esc(n.body) + '</span></span>' +
        '<span class="notif-time">' + esc(timeAgo(n.ts)) + '</span></button>';
    }).join("");
  }
  function enableDesktopAlerts() {
    if (!notifSupported()) { toast("This browser does not support desktop notifications.", "bad"); return; }
    if (notifPermission() === "granted") {
      pushNotification({ kind: "test", title: "Desktop alerts are working", body: "ULTRON will notify you here about agenda blocks, timers and battery." });
      return;
    }
    if (notifPermission() === "denied") { toast(ANDROID_NOTIFY ? "Desktop alerts are blocked. Allow notifications for this app in Android settings." : "Desktop alerts are blocked. Allow notifications for this site in your browser settings.", "bad"); return; }
    var handled = false;
    function done(perm) {
      if (handled) return;
      handled = true;
      renderNotifications();
      if (perm === "granted") {
        if (cfg.notify) { cfg.notify.desktop = true; persistConfig(); }
        pushNotification({ kind: "test", title: "Desktop alerts enabled", body: "ULTRON will now notify you about agenda blocks, timers and low battery." });
      } else toast("Desktop alerts were not allowed. In-app notifications still work.", "bad");
    }
    notifRequestPermission(done);
  }
  function openNotifyPopover() {
    closeNotifyPopover();
    el.notifyPopover.hidden = false;
    el.notifyBtn.setAttribute("aria-expanded", "true");
    renderNotifications();
  }
  function closeNotifyPopover() {
    if (!el.notifyPopover || el.notifyPopover.hidden) return;
    el.notifyPopover.hidden = true;
    el.notifyBtn.setAttribute("aria-expanded", "false");
  }
  function maybeLowBattery(pct, plugged) {
    if (plugged || pct > 20 || state.lowBattNotified) return;
    if (cfg.notify && cfg.notify.lowBattery === false) return;
    state.lowBattNotified = true;
    pushNotification({ kind: "system", title: "Battery low · " + pct + "%", body: "Power is running low. Plug in the charger soon." });
  }
  /* Notify when today's agenda block starts (checked every ~15 s). */
  function checkAgendaAlerts() {
    if (cfg.notify && cfg.notify.agendaAlerts === false) return;
    var now = new Date(), key = dayKey(now), mins = now.getHours() * 60 + now.getMinutes();
    var today = todayKey();
    Object.keys(state.notifiedBlocks).forEach(function (k) { if (k.indexOf(today) !== 0) delete state.notifiedBlocks[k]; });
    blocksOn(key).forEach(function (b) {
      var start = parseHM(b.time);
      if (start == null) return;
      var token = key + "|" + b.id + "|" + b.time;
      if (mins === start && !state.notifiedBlocks[token]) {
        state.notifiedBlocks[token] = true;
        pushNotification({ kind: "agenda", title: "Now: " + b.title, body: "Started at " + b.time + " · " + (b.tag || "BLOCK") + "." });
      }
    });
  }

  /* ------------------------------------------------------------------
     7. Agenda
     ------------------------------------------------------------------ */
  var MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  var WDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function todayKey() { return dayKey(new Date()); }
  function dateFromKey(key) {
    var m = String(key || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
  }
  function keyOf(y, m, d) { return [y, pad(m + 1), pad(d)].join("-"); }
  function dateKeyLabel(key) {
    var d = dateFromKey(key);
    return WDAYS[d.getDay()] + " " + pad(d.getDate()) + " " + MONTHS[d.getMonth()];
  }
  function blocksOn(key) {
    key = key || todayKey();
    return state.agenda.filter(function (b) { return (b.date || todayKey()) === key; }).sort(function (a, b) { return (parseHM(a.time) || 0) - (parseHM(b.time) || 0); });
  }
  /* Status of a given day (default: today). Only today gets active / next / past flags. */
  function agendaStatus(key) {
    key = key || todayKey();
    var now = new Date();
    var isToday = key === dayKey(now);
    var nowMin = isToday ? now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60 : -1;
    var blocks = blocksOn(key);
    var active = null, next = null, nextIdx = -1;
    if (isToday) {
      for (var i = 0; i < blocks.length; i++) {
        var start = parseHM(blocks[i].time);
        if (start == null) continue;
        if (start <= nowMin) {
          var nextStart = i + 1 < blocks.length ? parseHM(blocks[i + 1].time) : null;
          if ((nextStart == null || nowMin < nextStart) && nowMin - start <= 240) active = blocks[i];
        } else if (!next) { next = blocks[i]; nextIdx = i; }
      }
    }
    return { nowMin: nowMin, blocks: blocks, active: active, next: next, nextIdx: nextIdx, isToday: isToday, dateKey: key };
  }
  function countdownText(mins) {
    mins = Math.max(0, Math.round(mins));
    if (mins < 60) return "IN " + Math.max(1, mins) + " MIN";
    return "IN " + Math.floor(mins / 60) + "H " + pad(mins % 60) + "M";
  }

  function saveAgenda() { save(KEY.agenda, state.agenda); }

  function renderAgenda() {
    var key = state.viewDate || todayKey();
    var isToday = key === todayKey();
    var st = agendaStatus(key);
    el.agendaDate.textContent = (isToday ? "TODAY · " : "") + dateKeyLabel(key) + (isToday ? "" : " " + dateFromKey(key).getFullYear());
    el.agendaCount.textContent = st.blocks.length + (st.blocks.length === 1 ? " BLOCK" : " BLOCKS");
    if (el.todayBtn) el.todayBtn.hidden = !(state.agendaView === "list" && !isToday);
    if (!st.blocks.length) {
      el.agendaList.innerHTML = '<div class="agenda-empty">' + (isToday
        ? 'No blocks scheduled today.<br>Tap "+ Block" or tell ULTRON: "add block Deep work at 10:00".'
        : 'Nothing scheduled on ' + esc(dateKeyLabel(key)) + '.<br>Tap "+ Block" to plan this day.') + '</div>';
      el.agendaFoot.textContent = (isToday ? "TODAY" : dateKeyLabel(key)) + " · 0 BLOCKS";
      return;
    }
    var activeId = st.active ? st.active.id : null;
    el.agendaList.innerHTML = st.blocks.map(function (b) {
      var start = parseHM(b.time);
      var past = st.isToday && b.id !== activeId && start != null && start <= st.nowMin;
      var cls = "agenda-row" + (b.id === activeId ? " is-now" : "") + (past ? " is-past" : "");
      return '<div class="' + cls + '" role="listitem" data-id="' + esc(b.id) + '">' +
        '<span class="a-time">' + esc(b.time) + '</span>' +
        '<span class="a-title" title="' + esc(b.title) + '">' + esc(b.title) + '</span>' +
        '<span class="a-tag">' + esc(b.tag || "") + '</span></div>';
    }).join("");
    if (st.next) el.agendaFoot.textContent = "NEXT · " + st.next.time + " " + st.next.title;
    else if (st.active) el.agendaFoot.textContent = "IN PROGRESS · " + st.active.title;
    else el.agendaFoot.textContent = isToday ? "TODAY · " + st.blocks.length + " BLOCKS · ALL DONE" : st.blocks.length + " BLOCKS SCHEDULED";
  }

  function addBlock(time, title, tag, dateKeyStr) {
    time = String(time || "").trim();
    title = String(title || "").trim();
    if (parseHM(time) == null) return { ok: false, error: "Give me a valid time like 14:30." };
    if (!title) return { ok: false, error: "What should the block be called?" };
    var block = {
      id: uid(), time: (time.length === 4 ? "0" + time : time), title: title.slice(0, 70),
      tag: String(tag || "PERSONAL").toUpperCase().slice(0, 14),
      date: dateKeyStr || state.viewDate || todayKey()
    };
    state.agenda.push(block);
    saveAgenda();
    renderAgenda();
    renderCalendar();
    renderBriefing();
    return { ok: true, block: block };
  }

  /* ---------------- calendar (month view) ---------------- */
  function eventCounts() {
    var counts = {}, today = todayKey();
    state.agenda.forEach(function (b) { var k = b.date || today; counts[k] = (counts[k] || 0) + 1; });
    return counts;
  }
  function renderCalendar() {
    var y = state.calMonth.y, m = state.calMonth.m;
    var first = new Date(y, m, 1);
    var startDow = first.getDay();
    var daysInMonth = new Date(y, m + 1, 0).getDate();
    var prevDays = new Date(y, m, 0).getDate();
    var total = Math.ceil((startDow + daysInMonth) / 7) * 7;
    var todayK = todayKey(), selK = state.viewDate;
    var counts = eventCounts();
    el.calMonth.textContent = MONTH_NAMES[m] + " " + y;
    var cells = [], i;
    for (i = 0; i < total; i++) {
      var dayNum, cy = y, cm = m, out = false;
      if (i < startDow) { dayNum = prevDays - startDow + 1 + i; cm = m - 1; out = true; }
      else if (i >= startDow + daysInMonth) { dayNum = i - startDow - daysInMonth + 1; cm = m + 1; out = true; }
      else dayNum = i - startDow + 1;
      var dt = new Date(cy, cm, dayNum);
      cy = dt.getFullYear(); cm = dt.getMonth();
      var k = keyOf(cy, cm, dt.getDate());
      var dow = dt.getDay();
      var cls = "cal-day" + (out ? " is-out" : "") + (dow === 0 || dow === 6 ? " is-weekend" : "") +
        (k === todayK ? " is-today" : "") + (k === selK ? " is-selected" : "") + (counts[k] ? " has-events" : "");
      var ar = dateKeyLabel(k) + " " + cy + (counts[k] ? ", " + counts[k] + " block" + (counts[k] === 1 ? "" : "s") : ", no blocks") + (k === todayK ? ", today" : "");
      cells.push('<button type="button" class="' + cls + '" data-date="' + k + '" role="gridcell" aria-label="' + esc(ar) + '"' + (k === selK ? ' aria-selected="true"' : "") + ' title="' + esc(ar) + '">' + dt.getDate() + '</button>');
    }
    el.calGrid.innerHTML = cells.join("");
    var monthBlocks = 0;
    for (var d = 1; d <= daysInMonth; d++) monthBlocks += counts[keyOf(y, m, d)] || 0;
    el.calHint.textContent = monthBlocks + (monthBlocks === 1 ? " BLOCK" : " BLOCKS") + " IN " + MONTH_NAMES[m].toUpperCase() + " · PICK A DAY";
  }
  function setAgendaView(view) {
    state.agendaView = view === "calendar" ? "calendar" : "list";
    var cal = state.agendaView === "calendar";
    el.agendaView.hidden = cal;
    el.calendarView.hidden = !cal;
    el.tabAgenda.setAttribute("aria-selected", cal ? "false" : "true");
    el.tabCalendar.setAttribute("aria-selected", cal ? "true" : "false");
    el.tabAgenda.classList.toggle("is-active", !cal);
    el.tabCalendar.classList.toggle("is-active", cal);
    el.tabAgenda.tabIndex = cal ? -1 : 0;
    el.tabCalendar.tabIndex = cal ? 0 : -1;
    /* on desktop the left column tightens the vitals panel so the month grid gets room */
    if (el.colLeft) el.colLeft.classList.toggle("cal-mode", cal);
    if (cal) {
      var vd = dateFromKey(state.viewDate);
      state.calMonth = { y: vd.getFullYear(), m: vd.getMonth() };
      renderCalendar();
      el.todayBtn.hidden = true;
    } else {
      renderAgenda();
    }
  }
  function openCalendar() { setAgendaView("calendar"); }
  function shiftCalendarMonth(delta) {
    var d = new Date(state.calMonth.y, state.calMonth.m + delta, 1);
    state.calMonth = { y: d.getFullYear(), m: d.getMonth() };
    renderCalendar();
  }
  function selectCalendarDate(key) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
    state.viewDate = key;
    var d = dateFromKey(key);
    state.calMonth = { y: d.getFullYear(), m: d.getMonth() };
    setAgendaView("list");
    renderAgenda();
    renderCalendar();
  }

  /* ------------------------------------------------------------------
     8. Tasks + daily focus + 7-day sparkline
     ------------------------------------------------------------------ */
  function saveTasks() { save(KEY.tasks, state.tasks); }
  function saveStats() { save(KEY.stats, state.stats); }
  function todayDoneCount() {
    return state.tasks.filter(function (t) { return t.done && t.doneAt && dayKey(new Date(t.doneAt)) === dayKey(new Date()); }).length;
  }
  function bumpStat(delta) {
    var k = dayKey(new Date());
    state.stats[k] = Math.max(0, (state.stats[k] || 0) + delta);
    if (!state.stats[k]) delete state.stats[k];
    saveStats();
  }

  function addTask(text) {
    text = String(text || "").replace(/^to\s+/i, "").trim().slice(0, 100);
    if (!text) return null;
    var task = { id: uid(), text: text, done: false, createdAt: Date.now() };
    state.tasks.unshift(task);
    saveTasks();
    renderTasks();
    renderFocus();
    return task;
  }
  function setTaskDone(id, done) {
    var task = state.tasks.filter(function (t) { return t.id === id; })[0];
    if (!task || task.done === done) return null;
    task.done = done;
    if (done) { task.doneAt = Date.now(); bumpStat(1); }
    else {
      if (task.doneAt && dayKey(new Date(task.doneAt)) === dayKey(new Date())) bumpStat(-1);
      task.doneAt = null;
    }
    saveTasks();
    renderTasks();
    renderFocus();
    return task;
  }
  function deleteTask(id) {
    state.tasks = state.tasks.filter(function (t) { return t.id !== id; });
    saveTasks();
    renderTasks();
    renderFocus();
  }
  function clearDoneTasks() {
    var n = state.tasks.filter(function (t) { return t.done; }).length;
    if (!n) return 0;
    state.tasks = state.tasks.filter(function (t) { return !t.done; });
    saveTasks();
    renderTasks();
    renderFocus();
    return n;
  }
  function pendingTasks() { return state.tasks.filter(function (t) { return !t.done; }); }

  function renderTasks() {
    var pending = [], done = [];
    state.tasks.forEach(function (t) { (t.done ? done : pending).push(t); });
    var all = pending.concat(done);
    if (!all.length) {
      el.taskList.innerHTML = '<li class="task-empty">No tasks yet.<br>Add one below, or say "add task ..." to ULTRON.</li>';
      return;
    }
    var check = '<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="m2 6.4 2.6 2.6L10 3.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var cross = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    el.taskList.innerHTML = all.map(function (t) {
      return '<li class="task-item' + (t.done ? " is-done" : "") + '" data-id="' + esc(t.id) + '">' +
        '<button class="task-check" type="button" data-act="toggle" aria-pressed="' + (t.done ? "true" : "false") + '" aria-label="' + (t.done ? "Mark as not done: " : "Mark as done: ") + esc(t.text) + '">' + check + '</button>' +
        '<span class="task-text">' + esc(t.text) + '</span>' +
        '<button class="task-del" type="button" data-act="delete" aria-label="Delete task: ' + esc(t.text) + '" title="Delete task">' + cross + '</button>' +
        '</li>';
    }).join("");
  }

  function sparkPoints(values, width, height, padX, padTop, padBottom) {
    var max = Math.max.apply(null, values.concat([1]));
    var n = values.length;
    var usableW = width - padX * 2, usableH = height - padTop - padBottom;
    return values.map(function (v, i) {
      return { x: padX + (n === 1 ? usableW / 2 : (i / (n - 1)) * usableW), y: padTop + usableH - (v / max) * usableH, v: v };
    });
  }

  function renderSparkline() {
    var today = new Date(), keys = [], labels = [], values = [];
    for (var i = 6; i >= 0; i--) {
      var d = addDays(today, -i);
      keys.push(dayKey(d));
      labels.push(["S", "M", "T", "W", "T", "F", "S"][d.getDay()]);
      values.push(i === 0 ? Math.max(state.stats[keys[keys.length - 1]] || 0, todayDoneCount()) : (state.stats[keys[keys.length - 1]] || 0));
    }
    var total = values.reduce(function (a, b) { return a + b; }, 0);
    el.sparkTotal.textContent = total + " DONE · 7D";
    el.sparkDays.innerHTML = labels.map(function (l, i) { return '<span' + (i === 6 ? ' class="is-today"' : "") + ">" + l + "</span>"; }).join("");
    var W = 300, H = 74;
    var pts = sparkPoints(values, W, H, 4, 8, 8);
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1); }).join(" ");
    var area = line + " L" + pts[pts.length - 1].x.toFixed(1) + " " + H + " L" + pts[0].x.toFixed(1) + " " + H + " Z";
    var dots = pts.map(function (p, i) {
      var last = i === pts.length - 1;
      return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (last ? 3 : 1.6) + '" fill="' + (last ? "#fff0e6" : "#ff5648") + '"' + (last ? ' stroke="#ff5648" stroke-width="1.6"' : "") + "/>";
    }).join("");
    el.focusSpark.innerHTML =
      '<defs><linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#ff5648" stop-opacity=".34"/><stop offset="1" stop-color="#ff5648" stop-opacity="0"/></linearGradient>' +
      '<linearGradient id="sparkLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c22f45"/><stop offset=".6" stop-color="#ff5648"/><stop offset="1" stop-color="#ffb347"/></linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#sparkFill)"/>' +
      '<path d="' + line + '" fill="none" stroke="url(#sparkLine)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
      dots;
  }

  function renderFocus() {
    var now = new Date();
    el.focusDate.textContent = WDAYS[now.getDay()] + " · " + pad(now.getDate()) + " " + MONTHS[now.getMonth()];
    var total = state.tasks.length, done = state.tasks.filter(function (t) { return t.done; }).length;
    var pct = total ? Math.round((done / total) * 100) : 0;
    el.focusDone.textContent = done;
    el.focusTotal.textContent = total;
    el.focusPct.textContent = pct + "%";
    el.focusProgress.style.width = pct + "%";
    el.focusProgressTrack.setAttribute("aria-valuenow", String(pct));
    renderSparkline();
  }

  /* ------------------------------------------------------------------
     9. Briefing panel
     ------------------------------------------------------------------ */
  function renderBriefing() {
    renderWeather();
    var st = agendaStatus();
    if (st.next) {
      var mins = parseHM(st.next.time) - st.nowMin;
      el.nextTitle.textContent = st.next.title;
      el.nextMeta.textContent = countdownText(mins) + " · " + st.next.time + " · " + (st.next.tag || "BLOCK");
    } else if (st.active) {
      el.nextTitle.textContent = st.active.title;
      el.nextMeta.textContent = "IN PROGRESS · SINCE " + st.active.time + " · " + (st.active.tag || "BLOCK");
    } else {
      el.nextTitle.textContent = "Agenda clear";
      el.nextMeta.textContent = "NOTHING ELSE SCHEDULED TODAY";
    }
  }

  /* ------------------------------------------------------------------
     10. Focus timer
     ------------------------------------------------------------------ */
  var timerInterval = 0;
  function paintTimer() {
    if (!state.timer.active) return;
    var remaining = Math.max(0, state.timer.endAt - Date.now());
    var secs = Math.ceil(remaining / 1000);
    var h = Math.floor(secs / 3600), m = Math.floor(secs / 60) % 60, s = secs % 60;
    el.timerClock.textContent = h ? h + ":" + pad(m) + ":" + pad(s) : pad(m) + ":" + pad(s);
    el.timerBar.style.width = clamp((remaining / state.timer.total) * 100, 0, 100) + "%";
  }
  function startTimer(minutes, label) {
    minutes = clamp(Math.round(Number(minutes) || 25), 1, 240);
    state.timer.endAt = Date.now() + minutes * 60000;
    state.timer.total = minutes * 60000;
    state.timer.active = true;
    state.timer.label = label || "FOCUS PROTOCOL";
    el.timerChip.hidden = false;
    paintTimer();
    clearInterval(timerInterval);
    timerInterval = setInterval(paintTimer, 250);
    if (minutes > 1) toast("Focus timer started · " + minutes + " minutes");
    return minutes;
  }
  function stopTimer(silent) {
    if (!state.timer.active) return false;
    state.timer.active = false;
    clearInterval(timerInterval);
    el.timerChip.hidden = true;
    if (!silent) toast("Focus timer cancelled");
    return true;
  }
  function completeTimer() {
    state.timer.active = false;
    clearInterval(timerInterval);
    el.timerChip.hidden = true;
    playFx("alarm");
    pushNotification({ kind: "timer", title: "Focus session complete", body: "Well done. Take five minutes, then decide what is next." });
    notifyUltron("Focus session complete. Well done, " + (cfg.owner || "sir") + ". Take five minutes, then decide what is next.");
  }
  function timerTick() {
    if (!state.timer.active) return;
    if (Date.now() >= state.timer.endAt) completeTimer();
  }
  setInterval(timerTick, 300);

  /* ------------------------------------------------------------------
     11. The orb - canvas particle sphere, rings, ticks, core glow
     ------------------------------------------------------------------ */
  var orb = (function () {
    var canvas = el.orbCanvas;
    var ctx = canvas.getContext("2d");
    var stage = el.orbStage;
    var TAU = Math.PI * 2;
    var w = 360, h = 360, dpr = 1, R = 180;
    var reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    var particles = [], dust = [], pulses = [];
    var sprite = null, spriteErr = null;
    var time = 0, spin = 0, sway = 0, energy = 0.2, errMix = 0, lastT = 0, pulseAt = 0, raf = 0, running = false;
    var pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    var curState = "idle";
    var ENERGY = { idle: 0.16, listening: 0.55, thinking: 0.85, speaking: 0.6, error: 0.3 };
    var PULSE_GAP = { idle: 2.8, listening: 0.85, thinking: 0.42, speaking: 0.7, error: 1.7 };

    function makeSprite(r, g, b) {
      var c = document.createElement("canvas");
      c.width = c.height = 64;
      var x = c.getContext("2d");
      var grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, "rgba(255,255,255,1)");
      grad.addColorStop(0.16, "rgba(" + r + "," + g + "," + b + ",0.98)");
      grad.addColorStop(0.4, "rgba(" + r + "," + g + "," + b + ",0.46)");
      grad.addColorStop(1, "rgba(" + r + "," + g + "," + b + ",0)");
      x.fillStyle = grad;
      x.fillRect(0, 0, 64, 64);
      return c;
    }

    function build() {
      particles = [];
      var N = 640, golden = Math.PI * (3 - Math.sqrt(5));
      for (var i = 0; i < N; i++) {
        var y = 1 - (i / (N - 1)) * 2;
        var rad = Math.sqrt(Math.max(0, 1 - y * y));
        var th = golden * i;
        particles.push({
          x: Math.cos(th) * rad, y: y, z: Math.sin(th) * rad,
          seed: Math.random(), size: 0.55 + Math.random() * 1.0, tw: Math.random() * TAU
        });
      }
      dust = [];
      for (var d = 0; d < 70; d++) {
        dust.push({ a: Math.random() * TAU, r: 0.5 + Math.random() * 0.46, s: 0.5 + Math.random() * 0.9, drift: (Math.random() - 0.5) * 0.05, tw: Math.random() * TAU, sp: 0.3 + Math.random() * 0.8 });
      }
      sprite = makeSprite(255, 130, 90);
      spriteErr = makeSprite(255, 100, 190);
    }

    function ink(a) {
      var r = 255, g = Math.round(92 - 13 * errMix), b = Math.round(72 + 91 * errMix);
      return "rgba(" + r + "," + g + "," + b + "," + clamp(a, 0, 1) + ")";
    }

    function draw(dt) {
      if (!sprite) build();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 1;
      var cx = w / 2, cy = h / 2;
      R = Math.min(w, h) / 2;
      var i, k, a;

      /* soft volumetric haze */
      var haze = ctx.createRadialGradient(cx, cy, R * 0.04, cx, cy, R * 0.96);
      haze.addColorStop(0, ink(0.15 + energy * 0.08));
      haze.addColorStop(0.42, ink(0.05 + energy * 0.03));
      haze.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, w, h);

      /* distant twinkling dust */
      for (i = 0; i < dust.length; i++) {
        var du = dust[i];
        a = du.a + time * du.drift;
        var dr = du.r * R;
        var dx = cx + Math.cos(a) * dr, dy = cy + Math.sin(a) * dr;
        var da = 0.1 + 0.3 * (0.5 + 0.5 * Math.sin(time * du.sp + du.tw));
        ctx.fillStyle = ink(da);
        ctx.beginPath();
        ctx.arc(dx, dy, du.s, 0, TAU);
        ctx.fill();
      }

      /* ---------- outer HUD arc assembly (segmented bands around the orb) ---------- */
      /* faint guide circles framing the bands */
      ctx.lineWidth = 1;
      ctx.strokeStyle = ink(0.2);
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.985, 0, TAU); ctx.stroke();
      ctx.strokeStyle = ink(0.085);
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.825, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.505, 0, TAU); ctx.stroke();

      /* outer tick ring (majors every 8th tick) */
      var tickR = R * 0.848, tickN = 96, base = spin * 0.12;
      for (i = 0; i < tickN; i++) {
        a = base + (i / tickN) * TAU;
        var major = i % 8 === 0;
        var len = R * (major ? 0.044 : 0.02);
        var ca = Math.cos(a), sa = Math.sin(a);
        ctx.strokeStyle = ink(major ? 0.62 : 0.26);
        ctx.lineWidth = major ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(cx + ca * tickR, cy + sa * tickR);
        ctx.lineTo(cx + ca * (tickR + len), cy + sa * (tickR + len));
        ctx.stroke();
      }

      /* thick segmented band: chunky arc blocks, a couple lit like the reference */
      ctx.lineCap = "butt";
      var bandR = R * 0.722, bandW = R * 0.066, bandN = 16;
      var bandBase = spin * 0.17 + TAU / 32;
      for (i = 0; i < bandN; i++) {
        var seg = TAU / bandN;
        var aS = bandBase + i * seg + seg * 0.13;
        var aE = bandBase + (i + 1) * seg - seg * 0.13;
        var mod = i % 8;
        if (mod === 1 || mod === 6) { aS += seg * 0.08; aE -= seg * 0.13; }
        var lit = mod === 2 || mod === 5;
        if (lit) {
          var glow = 0.55 + 0.28 * (0.5 + 0.5 * Math.sin(time * 1.5 + i * 0.9));
          ctx.strokeStyle = ink(0.3);
          ctx.lineWidth = bandW;
          ctx.beginPath(); ctx.arc(cx, cy, bandR, aS, aE); ctx.stroke();
          ctx.strokeStyle = "rgba(255, 233, 210, " + (glow + energy * 0.18).toFixed(3) + ")";
          ctx.lineWidth = bandW * 0.46;
          ctx.beginPath(); ctx.arc(cx, cy, bandR, aS, aE); ctx.stroke();
        } else {
          ctx.strokeStyle = ink(0.17 + 0.05 * energy);
          ctx.lineWidth = bandW;
          ctx.beginPath(); ctx.arc(cx, cy, bandR, aS, aE); ctx.stroke();
          ctx.strokeStyle = ink(0.36);
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(cx, cy, bandR - bandW / 2, aS, aE); ctx.stroke();
          ctx.beginPath(); ctx.arc(cx, cy, bandR + bandW / 2, aS, aE); ctx.stroke();
        }
      }

      /* thin counter-rotating segmented arc just inside the band */
      var thinR = R * 0.646, thinN = 6;
      for (k = 0; k < thinN; k++) {
        var t0 = -spin * 0.3 + k * TAU / thinN + 0.2;
        var tLen = k % 2 ? 0.42 : 0.72;
        ctx.strokeStyle = ink(0.42);
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(cx, cy, thinR, t0, t0 + tLen); ctx.stroke();
        ctx.strokeStyle = ink(0.9);
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(cx, cy, thinR, t0, t0 + 0.045); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, thinR, t0 + tLen - 0.03, t0 + tLen); ctx.stroke();
      }

      /* bright segmented ring hugging the orb (the "load" ring in the reference) */
      var dashR = R * 0.556, dashN = 20, dashBase = -spin * 0.42;
      for (i = 0; i < dashN; i++) {
        a = dashBase + (i / dashN) * TAU;
        var dLen = (TAU / dashN) * (i % 5 === 0 ? 0.42 : 0.6);
        var flick = 0.62 + 0.3 * (0.5 + 0.5 * Math.sin(time * 1.9 + i * 0.78)) + energy * 0.1;
        ctx.strokeStyle = ink(Math.min(1, flick));
        ctx.lineWidth = R * (i % 5 === 0 ? 0.03 : 0.022);
        ctx.beginPath(); ctx.arc(cx, cy, dashR, a, a + dLen); ctx.stroke();
        if (i % 5 === 2) {
          ctx.strokeStyle = "rgba(255, 240, 226, 0.9)";
          ctx.lineWidth = R * 0.011;
          ctx.beginPath(); ctx.arc(cx, cy, dashR, a + dLen * 0.2, a + dLen * 0.8); ctx.stroke();
        }
      }

      /* inner tick ring + counter-rotating dot ring close to the sphere */
      var inTickR = R * 0.493, inTickN = 60, inBase = -spin * 0.5;
      for (i = 0; i < inTickN; i++) {
        a = inBase + (i / inTickN) * TAU;
        var inMajor = i % 5 === 0;
        ctx.strokeStyle = ink(inMajor ? 0.58 : 0.22);
        ctx.lineWidth = inMajor ? 1.4 : 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inTickR, cy + Math.sin(a) * inTickR);
        ctx.lineTo(cx + Math.cos(a) * (inTickR + R * (inMajor ? 0.024 : 0.012)), cy + Math.sin(a) * (inTickR + R * (inMajor ? 0.024 : 0.012)));
        ctx.stroke();
      }
      var dotR = R * 0.462, dotN = 36;
      for (i = 0; i < dotN; i++) {
        a = spin * 0.9 + (i / dotN) * TAU;
        var dAlpha = 0.14 + 0.34 * (0.5 + 0.5 * Math.sin(time * 1.8 + i * 1.37));
        ctx.fillStyle = ink(dAlpha);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * dotR, cy + Math.sin(a) * dotR, 1.05, 0, TAU);
        ctx.fill();
      }

      /* cardinal pips on the guide ring */
      for (k = 0; k < 4; k++) {
        a = Math.PI / 4 + k * Math.PI / 2;
        var mx = cx + Math.cos(a) * R * 0.825, my = cy + Math.sin(a) * R * 0.825;
        ctx.fillStyle = "#1a0709";
        ctx.beginPath(); ctx.arc(mx, my, R * 0.022, 0, TAU); ctx.fill();
        ctx.fillStyle = ink(0.85);
        ctx.beginPath(); ctx.arc(mx, my, R * 0.0075, 0, TAU); ctx.fill();
      }

      /* curved arc text on the outer ring - never in the middle */
      var fs = Math.max(7, Math.min(11, R * 0.032));
      ctx.font = "600 " + fs.toFixed(1) + "px 'Share Tech Mono', ui-monospace, monospace";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      var textR = R * 0.928;
      var arcText = function (str, start, dir, flip, alpha) {
        ctx.fillStyle = ink(alpha);
        for (var j = 0; j < str.length; j++) {
          var ang = start + dir * j * ((fs * 0.82) / textR);
          ctx.save();
          ctx.translate(cx + Math.cos(ang) * textR, cy + Math.sin(ang) * textR);
          ctx.rotate(ang + (flip ? -Math.PI / 2 : Math.PI / 2));
          ctx.fillText(str.charAt(j), 0, 0);
          ctx.restore();
        }
      };
      var arcTop = "ULTRON  //  CORE SYSTEMS  //  NEURAL LINK  //  ONLINE  //  ";
      var arcBot = "VOICE  /  MEMORY  /  SCHEDULER  /  WEATHER  /  FOCUS  /  SYSTEM  /  ";
      var topSpan = arcTop.length * (fs * 0.82) / textR, botSpan = arcBot.length * (fs * 0.82) / textR;
      var textSway = Math.sin(sway * 0.6) * 0.05;
      arcText(arcTop, -Math.PI / 2 - topSpan / 2 + textSway, 1, false, 0.72);
      arcText(arcBot, Math.PI / 2 + botSpan / 2 + textSway, -1, true, 0.5);
      ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";

      if (stage && stage.dataset.state !== curState) stage.dataset.state = curState;

      /* expanding pulse rings */
      if (!reduce) {
        var gap = PULSE_GAP[curState] || 2;
        if (time - pulseAt > gap) {
          pulseAt = time;
          pulses.push({ r: R * 0.12, a: curState === "idle" ? 0.2 : 0.46, v: R * (0.2 + energy * 0.22) });
        }
        for (i = pulses.length - 1; i >= 0; i--) {
          var pu = pulses[i];
          pu.r += pu.v * dt;
          pu.a -= dt * (0.4 + energy * 0.14);
          if (pu.a <= 0.012 || pu.r > R * 0.5) { pulses.splice(i, 1); continue; }
          ctx.strokeStyle = ink(pu.a);
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(cx, cy, pu.r, 0, TAU); ctx.stroke();
        }
      }

      /* particle sphere - Fibonacci points on a rotating 3D sphere */
      var ay = spin + pointer.x * 0.55 + sway * 0.08;
      var ax = -0.34 - pointer.y * 0.38 + Math.sin(sway) * 0.07;
      var cosY = Math.cos(ay), sinY = Math.sin(ay), cosX = Math.cos(ax), sinX = Math.sin(ax);
      var sphereR = R * 0.318 * (1 - 0.04 * energy + 0.02 * Math.sin(time * 1.5));
      var scale = clamp(R / 330, 0.72, 1.3);
      var spr = errMix > 0.5 ? spriteErr : sprite;
      for (i = 0; i < particles.length; i++) {
        var p = particles[i];
        var x1 = p.x * cosY + p.z * sinY;
        var z1 = -p.x * sinY + p.z * cosY;
        var y2 = p.y * cosX - z1 * sinX;
        var z2 = p.y * sinX + z1 * cosX;
        var depth = (z2 + 1) * 0.5;
        var tw = 0.72 + 0.28 * Math.sin(time * (1.4 + p.seed * 2.2) + p.tw);
        var rr = sphereR * (1 + 0.055 * Math.sin(p.tw * 1.7 + time * (0.9 + energy * 1.8)) + 0.07 * (depth - 0.5));
        var persp = 1 + z2 * 0.09;
        var sx = cx + x1 * rr * persp;
        var sy = cy + y2 * rr * persp + Math.sin(time * 0.9 + p.tw) * p.size * scale * (0.25 + energy * 0.9);
        var alpha = (0.14 + 0.72 * depth * depth) * tw * (0.82 + 0.25 * energy);
        var d = (0.85 + 2.3 * depth * depth) * p.size * scale;
        var s = d * 4.2;
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.drawImage(spr, sx - s / 2, sy - s / 2, s, s);
      }
      ctx.globalAlpha = 1;

      /* glowing core */
      var beat = 1 + 0.05 * Math.sin(time * 2.2) + energy * 0.06 * Math.sin(time * (5 + energy * 5));
      var coreR = R * 0.088 * beat * (1 + energy * 0.22);
      var g1 = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.45);
      g1.addColorStop(0, ink(0.34 + energy * 0.12));
      g1.addColorStop(0.4, ink(0.12));
      g1.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g1;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.45, 0, TAU); ctx.fill();

      var g2 = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 3.4);
      g2.addColorStop(0, "rgba(255,255,255," + (0.5 + energy * 0.2) + ")");
      g2.addColorStop(0.28, ink(0.38));
      g2.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g2;
      ctx.beginPath(); ctx.arc(cx, cy, coreR * 3.4, 0, TAU); ctx.fill();

      var g3 = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
      g3.addColorStop(0, "rgba(255,255,255,1)");
      g3.addColorStop(0.42, "rgba(228,252,255,0.96)");
      g3.addColorStop(0.78, ink(0.55));
      g3.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g3;
      ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, TAU); ctx.fill();

      var g4 = ctx.createRadialGradient(cx - coreR * 0.08, cy - coreR * 0.08, 0, cx, cy, coreR * 0.52);
      g4.addColorStop(0, "rgba(255,255,255,1)");
      g4.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g4;
      ctx.beginPath(); ctx.arc(cx, cy, coreR * 0.52, 0, TAU); ctx.fill();

      var streak = ctx.createLinearGradient(cx - coreR * 4.2, 0, cx + coreR * 4.2, 0);
      streak.addColorStop(0, "rgba(0,0,0,0)");
      streak.addColorStop(0.5, ink(0.32 + energy * 0.26));
      streak.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = streak;
      ctx.fillRect(cx - coreR * 4.2, cy - 0.8, coreR * 8.4, 1.6);
    }

    function frame(now) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      var dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
      lastT = now;
      if (!reduce) { time += dt; spin += dt * (0.1 + energy * 0.42); sway += dt * (0.5 + energy * 0.4); }
      energy += ((ENERGY[curState] || 0.2) - energy) * Math.min(1, dt * 3);
      errMix += ((curState === "error" ? 1 : 0) - errMix) * Math.min(1, dt * 4);
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 4);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 4);
      draw(dt);
    }

    function resize() {
      var rect = stage.getBoundingClientRect();
      var size = Math.max(140, Math.round(Math.min(rect.width, rect.height)));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = size; h = size;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      if (!running) draw(0.016);
    }

    function setRunning(on) {
      if (on === running) return;
      running = on;
      lastT = 0;
      if (on) raf = requestAnimationFrame(frame);
      else cancelAnimationFrame(raf);
    }

    function setState(s) {
      if (s === curState) return;
      curState = s;
      if (!reduce) {
        for (var i = 0; i < 3; i++) pulses.push({ r: R * (0.1 + i * 0.075), a: 0.5 - i * 0.11, v: R * 0.3 });
      }
      pulseAt = time;
    }

    function boot() {
      resize();
      setRunning(true);
      stage.addEventListener("pointermove", function (e) {
        var rect = stage.getBoundingClientRect();
        pointer.tx = clamp(((e.clientX - rect.left) / rect.width - 0.5) * 2, -1, 1);
        pointer.ty = clamp(((e.clientY - rect.top) / rect.height - 0.5) * 2, -1, 1);
      });
      stage.addEventListener("pointerleave", function () { pointer.tx = 0; pointer.ty = 0; });
      document.addEventListener("visibilitychange", function () { setRunning(!document.hidden); });
      if (window.ResizeObserver) { new ResizeObserver(function () { resize(); }).observe(stage); }
      window.addEventListener("resize", resize);
    }

    return { boot: boot, setState: setState, resize: resize };
  })();

  /* ------------------------------------------------------------------
     12. Speech - synthesis (out) and recognition (in)
     ------------------------------------------------------------------ */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var synth = ("speechSynthesis" in window) ? window.speechSynthesis : null;
  var voices = [];
  var recognition = null;
  var listenActive = false;

  /* Native Android voice bridge (SpeechRecognizer in + TextToSpeech out).
     Present only inside the Android app; desktop browsers keep the Web Speech API. */
  var ANDROID_VOICE = (function () {
    try {
      var b = window.AndroidVoice;
      return (b && typeof b.startListening === "function") ? b : null;
    } catch (e) { return null; }
  })();
  var androidListen = { active: false, finalText: "", hadError: false, sawStart: false };
  var androidTts = { seq: 0, activeId: 0, onEnd: null, guard: null };

  function androidHasSpeech() {
    if (!ANDROID_VOICE) return false;
    try { return !!ANDROID_VOICE.hasSpeechRecognition(); } catch (e) { return false; }
  }
  function androidHasTts() {
    if (!ANDROID_VOICE) return false;
    try { return !!ANDROID_VOICE.hasTts(); } catch (e) { return false; }
  }
  function androidFinishTts(id) {
    if (!id || id !== androidTts.activeId) return;
    androidTts.activeId = 0;
    if (androidTts.guard) { clearInterval(androidTts.guard); androidTts.guard = null; }
    var cb = androidTts.onEnd; androidTts.onEnd = null;
    if (cb) cb();
  }
  function finishAndroidListening() {
    androidListen.active = false;
    listenActive = false;
    state.listening = false;
    el.consoleMic.classList.remove("is-active");
    if (state.orbState === "listening") setOrbState(state.speaking ? "speaking" : "idle");
    updateConsoleSub();
    var said = androidListen.finalText.trim();
    var heard = androidListen.sawStart;
    var bad = androidListen.hadError;
    androidListen.finalText = "";
    if (said) {
      el.promptInput.value = "";
      autoGrowInput();
      handleUserMessage(said, { voice: true });
    } else if (!bad && heard) {
      toast("I did not catch that. Try again.", "");
    }
  }
  window.__androidVoice = function (event, payloadJson) {
    var p = {};
    try { p = JSON.parse(payloadJson || "{}") || {}; } catch (e) { p = {}; }
    if (event === "ttsstart" || event === "ttsend") {
      if (event === "ttsend") androidFinishTts(p.id);
      return;
    }
    if (!androidListen.active) return;
    if (event === "start") {
      androidListen.sawStart = true;
      listenActive = true; state.listening = true;
      setOrbState("listening");
      el.consoleMic.classList.add("is-active");
      el.consoleSub.textContent = "Listening...";
      playFx("listen");
    } else if (event === "partial") {
      el.promptInput.value = ((androidListen.finalText + " " + (p.text || "")).replace(/\s+/g, " ")).trim();
      autoGrowInput();
    } else if (event === "result") {
      androidListen.finalText = String(p.text || "");
      el.promptInput.value = androidListen.finalText;
      autoGrowInput();
    } else if (event === "error") {
      var code = p.code || "unknown";
      if (code === "aborted") return;
      androidListen.hadError = true;
      var msg = code === "not-allowed"
        ? "Microphone access is blocked. Allow Microphone for this app in Android Settings, then try again."
        : code === "no-speech" ? "I did not hear anything. Tap the orb and try again."
        : code === "network" ? "Speech recognition needs an internet connection."
        : code === "audio-capture" ? "No microphone was found on this device."
        : code === "unavailable" ? "Speech recognition is not available on this device."
        : code === "busy" ? "Voice input is busy. Try again in a moment."
        : "Voice input stopped (" + code + ").";
      toast(msg, "bad");
      if (code === "not-allowed") el.consoleSub.textContent = "Microphone blocked - allow it in Android Settings";
    } else if (event === "end") {
      finishAndroidListening();
    }
  };

  function loadVoices() { try { voices = synth ? (synth.getVoices() || []) : []; } catch (e) { voices = []; } }
  if (synth) {
    loadVoices();
    if (typeof synth.onvoiceschanged !== "undefined") synth.onvoiceschanged = loadVoices;
  }
  function pickVoice(lang) {
    var list = voices.length ? voices : (synth ? synth.getVoices() : []);
    if (!list || !list.length) return null;
    var want = String(lang || "en-IN").toLowerCase().replace("_", "-");
    var base = want.split("-")[0];
    var norm = function (v) { return String(v.lang || "").toLowerCase().replace("_", "-"); };
    var pool = list.filter(function (v) { return norm(v) === want; });
    if (!pool.length) pool = list.filter(function (v) { return norm(v) === base + "-gb"; });
    if (!pool.length) pool = list.filter(function (v) { return norm(v).indexOf(base) === 0; });
    if (!pool.length) pool = list;
    var prefs = [/google uk english male/i, /microsoft (ryan|guy|george|andrew|thomas)/i, /\bdaniel\b/i, /rishi/i, /prabhat/i, /microsoft (heera|neerja|ravi)/i, /google uk english female/i, /google us english/i, /microsoft (aria|jenny|zira|sonia|libby)/i, /female/i];
    for (var i = 0; i < prefs.length; i++) {
      for (var j = 0; j < pool.length; j++) if (prefs[i].test(pool[j].name || "")) return pool[j];
    }
    return pool[0];
  }
  function speechEnabled() { return cfg.voice.speakReplies !== false; }
  function cleanForSpeech(text) {
    return String(text || "")
      .replace(/```[\s\S]*?```/g, " Code block shown on screen. ")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\*\*|__|\*|_|#{1,6}\s?|>/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  function speak(text, onEnd) {
    var doneCalled = false;
    function done() { if (doneCalled) return; doneCalled = true; state.speaking = false; if (onEnd) onEnd(); }
    if (!speechEnabled()) { done(); return; }
    var say = cleanForSpeech(text);
    if (!say) { done(); return; }
    if (say.length > 950) say = say.slice(0, 950) + " ... The rest is on screen.";
    if (androidHasTts()) {
      var id = ++androidTts.seq;
      androidTts.activeId = id;
      androidTts.onEnd = done;
      state.speaking = true;
      if (androidTts.guard) clearInterval(androidTts.guard);
      /* safety net: release the orb if the TTS engine never reports back */
      androidTts.guard = setInterval(function () { androidFinishTts(id); }, 120000);
      try { ANDROID_VOICE.speak(say, cfg.voice.language || "en-IN", 1.03, 0.9, id); } catch (e) { androidFinishTts(id); }
      return;
    }
    if (!synth) { done(); return; }
    try { synth.cancel(); } catch (e) {}
    var u = new SpeechSynthesisUtterance(say);
    u.lang = cfg.voice.language || "en-IN";
    var v = pickVoice(u.lang);
    if (v) u.voice = v;
    u.rate = 1.03; u.pitch = 0.9; u.volume = 1;
    u.onend = done;
    u.onerror = done;
    state.speaking = true;
    try { synth.speak(u); } catch (e) { done(); return; }
    /* guard against browsers that never fire onend */
    var guard = setInterval(function () {
      if (doneCalled) { clearInterval(guard); return; }
      if (!synth.speaking && !synth.pending) { clearInterval(guard); done(); }
    }, 700);
  }
  function stopSpeaking() {
    if (ANDROID_VOICE) {
      androidTts.activeId = 0;
      if (androidTts.guard) { clearInterval(androidTts.guard); androidTts.guard = null; }
      androidTts.onEnd = null;
      try { ANDROID_VOICE.stopSpeaking(); } catch (e) {}
    }
    if (synth) { try { synth.cancel(); } catch (e) {} }
    state.speaking = false;
    if (state.orbState === "speaking") setOrbState("idle");
  }

  var STATE_TEXT = {
    idle: ["VOICE LINK READY", 'Tap the orb to speak <span>·</span> press <kbd>/</kbd> to type'],
    listening: ["VOICE LINK ONLINE", 'Listening <span>·</span> speak now <span>·</span> tap again to stop'],
    thinking: ["PROCESSING REQUEST", 'Working on it <span>·</span> tap the send button or press <kbd>Esc</kbd> to stop'],
    speaking: ["VOICE LINK ACTIVE", 'Speaking <span>·</span> tap the orb to interrupt'],
    error: ["CORE LINK TROUBLE", 'Check the console <span>·</span> local commands still work']
  };
  function setOrbState(s) {
    state.orbState = s;
    el.orbState.dataset.state = s;
    el.orbStateLabel.textContent = STATE_TEXT[s][0];
    el.orbHint.innerHTML = STATE_TEXT[s][1];
    orb.setState(s);
  }

  function startAndroidListening() {
    if (listenActive || state.listening || androidListen.active) return;
    ensureAudio();
    openConsole();
    stopSpeaking();
    androidListen.active = true;
    androidListen.finalText = "";
    androidListen.hadError = false;
    androidListen.sawStart = false;
    listenActive = true; state.listening = true;
    el.consoleSub.textContent = "Starting microphone...";
    try {
      ANDROID_VOICE.startListening(cfg.voice.language || "en-IN");
    } catch (e) {
      androidListen.active = false; listenActive = false; state.listening = false;
      updateConsoleSub();
      toast("Voice input could not start.", "bad");
    }
  }
  function startListening() {
    if (ANDROID_VOICE) { startAndroidListening(); return; }
    if (!SR) {
      openConsole();
      toast("Voice input is not supported in this browser. Use Chrome or Edge, or type below.", "bad");
      return;
    }
    if (listenActive || state.listening) return;
    ensureAudio();
    openConsole();
    stopSpeaking();
    try { recognition = new SR(); } catch (e) { toast("Could not start voice input.", "bad"); return; }
    recognition.lang = cfg.voice.language || "en-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    var finalText = "";
    var hadError = false;
    recognition.onstart = function () {
      listenActive = true; state.listening = true;
      setOrbState("listening");
      el.consoleMic.classList.add("is-active");
      el.consoleSub.textContent = "Listening...";
      playFx("listen");
    };
    recognition.onresult = function (ev) {
      var interim = "";
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
      }
      el.promptInput.value = (finalText + " " + interim).replace(/\s+/g, " ").trim();
      autoGrowInput();
    };
    recognition.onerror = function (ev) {
      hadError = true;
      var code = (ev && ev.error) || "unknown";
      var msg = (code === "not-allowed" || code === "service-not-allowed")
        ? "Microphone access is blocked. Click the site controls icon in Chrome's address bar, allow Microphone, then try again."
        : code === "no-speech" ? "I did not hear anything. Tap the orb and try again."
        : code === "network" ? "Speech recognition needs an internet connection."
        : code === "audio-capture" ? "No microphone was found on this device."
        : code === "aborted" ? "" : "Voice input stopped (" + code + ").";
      if (msg) toast(msg, "bad");
      if (code === "not-allowed" || code === "service-not-allowed") el.consoleSub.textContent = "Microphone blocked - allow it in site settings";
    };
    recognition.onend = function () {
      listenActive = false;
      state.listening = false;
      el.consoleMic.classList.remove("is-active");
      if (state.orbState === "listening") setOrbState(state.speaking ? "speaking" : "idle");
      else if (state.busy) { /* a reply is already in flight */ }
      updateConsoleSub();
      var said = finalText.trim();
      if (said) {
        el.promptInput.value = "";
        autoGrowInput();
        handleUserMessage(said, { voice: true });
      } else if (!hadError) {
        toast("I did not catch that. Try again.", "");
      }
    };
    try { recognition.start(); } catch (e) {
      listenActive = false; state.listening = false;
      toast("Voice input could not start.", "bad");
    }
  }
  function stopListening() {
    if (androidListen.active) {
      androidListen.active = false;
      androidListen.finalText = "";
      try { ANDROID_VOICE.stopListening(); } catch (e) {}
      listenActive = false; state.listening = false;
      el.consoleMic.classList.remove("is-active");
      if (state.orbState === "listening") setOrbState("idle");
      updateConsoleSub();
      return;
    }
    if (recognition) {
      try { recognition.onend = null; recognition.onerror = null; recognition.abort(); } catch (e) {}
    }
    listenActive = false;
    state.listening = false;
    el.consoleMic.classList.remove("is-active");
    if (state.orbState === "listening") setOrbState("idle");
    updateConsoleSub();
  }
  function toggleListening() {
    if (listenActive || state.listening) stopListening();
    else startListening();
  }

  /* ------------------------------------------------------------------
     13. Chat log, markdown, console
     ------------------------------------------------------------------ */
  function timeLabel(d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()); }

  function renderMarkdown(source) {
    var codeBlocks = [];
    var text = String(source == null ? "" : source).replace(/\r\n/g, "\n");
    text = esc(text);
    text = text.replace(/```[^\n]*\n?([\s\S]*?)```/g, function (m, code) {
      codeBlocks.push(code.replace(/\n+$/, ""));
      return "\u0000BLOCK" + (codeBlocks.length - 1) + "\u0000";
    });
    var inlines = [];
    text = text.replace(/`([^`\n]+)`/g, function (m, code) {
      inlines.push("<code>" + code + "</code>");
      return "\u0000INL" + (inlines.length - 1) + "\u0000";
    });
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
    text = text.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    var lines = text.split("\n");
    var html = "", listType = null, para = [];
    function flushPara() { if (para.length) { html += "<p>" + para.join("<br>") + "</p>"; para = []; } }
    function closeList() { if (listType) { html += "</" + listType + ">"; listType = null; } }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], trimmed = line.trim(), m;
      if (!trimmed) { flushPara(); closeList(); continue; }
      if (/^\u0000BLOCK\d+\u0000$/.test(trimmed)) { flushPara(); closeList(); html += trimmed; continue; }
      if ((m = trimmed.match(/^[-*\u2022]\s+(.*)$/))) {
        flushPara(); if (listType !== "ul") { closeList(); html += "<ul>"; listType = "ul"; }
        html += "<li>" + m[1] + "</li>"; continue;
      }
      if ((m = trimmed.match(/^\d+[.)]\s+(.*)$/))) {
        flushPara(); if (listType !== "ol") { closeList(); html += "<ol>"; listType = "ol"; }
        html += "<li>" + m[1] + "</li>"; continue;
      }
      if ((m = trimmed.match(/^#{1,6}\s+(.*)$/))) { flushPara(); closeList(); html += "<h4>" + m[1] + "</h4>"; continue; }
      if (/^([-*_])\1{2,}$/.test(trimmed)) { flushPara(); closeList(); continue; }
      closeList(); para.push(trimmed);
    }
    flushPara(); closeList();
    return html.replace(/\u0000INL(\d+)\u0000/g, function (m, n) { return inlines[+n]; })
              .replace(/\u0000BLOCK(\d+)\u0000/g, function (m, n) { return "<pre><code>" + codeBlocks[+n] + "</code></pre>"; });
  }

  function scrollChat() { el.chatLog.scrollTop = el.chatLog.scrollHeight; }

  function addMessage(role, content, opts) {
    opts = opts || {};
    var wrap = document.createElement("div");
    wrap.className = "msg " + role + (opts.tone ? " " + opts.tone : "");
    if (role !== "system") {
      var meta = document.createElement("div");
      meta.className = "msg-meta";
      var who = role === "user" ? (cfg.owner || "You") : "ULTRON";
      meta.textContent = who + " · " + timeLabel(new Date());
      wrap.appendChild(meta);
    }
    var bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    if (role === "ultron" && opts.markdown !== false) bubble.innerHTML = renderMarkdown(content);
    else bubble.textContent = content;
    wrap.appendChild(bubble);
    el.chatLog.appendChild(wrap);
    scrollChat();
    return { wrap: wrap, bubble: bubble };
  }

  function pushHistory(role, content) {
    state.history.push({ role: role, content: content, ts: Date.now() });
    if (state.history.length > 40) state.history = state.history.slice(-40);
    save(KEY.chat, state.history);
  }

  var typingEl = null;
  function showTyping() {
    removeTyping();
    typingEl = addMessage("ultron", "", { markdown: false });
    typingEl.bubble.innerHTML = '<span class="typing" aria-label="ULTRON is thinking"><i></i><i></i><i></i></span>';
    scrollChat();
  }
  function removeTyping() {
    if (typingEl) { if (typingEl.wrap.parentNode) typingEl.wrap.parentNode.removeChild(typingEl.wrap); typingEl = null; }
  }

  var streamFull = "", streamRaf = 0;
  function setStreamText(t) {
    streamFull = t;
    if (streamRaf) return;
    streamRaf = requestAnimationFrame(function () {
      streamRaf = 0;
      if (!state.streamBubble) return;
      state.streamBubble.innerHTML = renderMarkdown(streamFull) + '<span class="caret" aria-hidden="true"></span>';
      scrollChat();
    });
  }
  function startStreamBubble() {
    removeTyping();
    streamFull = "";
    var m = addMessage("ultron", "", { markdown: false });
    state.streamBubble = m.bubble;
    m.bubble.innerHTML = '<span class="caret" aria-hidden="true"></span>';
    return m.bubble;
  }
  function finalizeStream(text) {
    if (streamRaf) { cancelAnimationFrame(streamRaf); streamRaf = 0; }
    if (state.streamBubble) {
      state.streamBubble.innerHTML = renderMarkdown(text || "");
      state.streamBubble = null;
    }
    streamFull = "";
  }
  function removeStreamBubble() {
    if (streamRaf) { cancelAnimationFrame(streamRaf); streamRaf = 0; }
    if (state.streamBubble) {
      var wrap = state.streamBubble.parentNode;
      if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
      state.streamBubble = null;
    }
    streamFull = "";
  }

  var consoleCloseTimer = 0;
  function openConsole() {
    clearTimeout(consoleCloseTimer);
    if (!el.console.hidden && el.console.getAttribute("aria-hidden") === "false") { el.promptInput.focus({ preventScroll: true }); return; }
    el.console.hidden = false;
    el.console.classList.remove("is-closing");
    el.console.setAttribute("aria-hidden", "false");
    scrollChat();
    setTimeout(function () { if (!state.listening) el.promptInput.focus({ preventScroll: true }); }, 60);
  }
  function closeConsole() {
    if (el.console.hidden) return;
    stopListening();
    el.console.classList.add("is-closing");
    el.console.setAttribute("aria-hidden", "true");
    consoleCloseTimer = setTimeout(function () {
      el.console.hidden = true;
      el.console.classList.remove("is-closing");
    }, 170);
  }
  function autoGrowInput() {
    el.promptInput.style.height = "auto";
    el.promptInput.style.height = Math.min(120, Math.max(38, el.promptInput.scrollHeight)) + "px";
  }

  function clearConversation() {
    stopGeneration();
    removeTyping(); removeStreamBubble();
    finishBusy();
    state.history = [];
    save(KEY.chat, []);
    el.chatLog.innerHTML = "";
    addMessage("system", "Conversation cleared. " + miniStatusLine());
    if (state.orbState !== "idle") setOrbState("idle");
  }

  function restoreHistory() {
    state.history = (load(KEY.chat, []) || []).filter(function (h) { return h && (h.role === "user" || h.role === "assistant") && typeof h.content === "string"; });
    el.chatLog.innerHTML = "";
    if (!state.history.length) {
      addMessage("ultron", greetingText());
      return;
    }
    var recent = state.history.slice(-20);
    var lastTs = 0;
    recent.forEach(function (h) {
      if (h.ts && lastTs && h.ts - lastTs > 20 * 60000) addMessage("system", "Later · " + new Date(h.ts).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }));
      if (h.ts) lastTs = h.ts;
      addMessage(h.role === "user" ? "user" : "ultron", h.content);
    });
  }

  /* ------------------------------------------------------------------
     14. Local commands - work without any AI
     ------------------------------------------------------------------ */
  var HELP_TEXT = "Here are the commands I handle myself, even without an AI core:\n\n" +
    "- **brief me** - greeting, weather, agenda and task summary\n" +
    "- **add task ...** or **remind me to ...** - add to the task list\n" +
    "- **my tasks**, **complete 1**, **delete 2**, **clear done** - manage tasks\n" +
    "- **what's on my schedule** - today's agenda\n" +
    "- **add block Deep work at 10:00** - schedule a block\n" +
    "- **start a 25 minute focus session**, **cancel focus** - focus timer\n" +
    "- **weather**, **time**, **calendar** - quick facts and the month view\n" +
    "- **system status**, **cpu**, **memory**, **battery** - live machine data via the local bridge\n" +
    "- **open notepad**, **launch calculator**, **open vs code** - start desktop apps\n" +
    "- **open youtube**, **search for ...** - launch links\n" +
    "- **stop** - silence my voice\n\n" +
    "Anything else goes to the AI core: a private local Ollama model, or an OpenAI-compatible endpoint you choose in settings.";

  function greetingLine() {
    var h = new Date().getHours();
    if (h < 5) return "Still awake";
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    if (h < 21) return "Good evening";
    return "Good evening";
  }
  function greetingText() {
    return greetingLine() + ", " + (cfg.owner || "sir") + ". ULTRON is online and every system is yours. Tap the core to speak, or type a command - try **brief me**.";
  }
  function miniStatusLine() {
    var st = agendaStatus();
    var pend = pendingTasks().length;
    var bits = [pend ? pend + " pending task" + (pend === 1 ? "" : "s") : "no pending tasks"];
    if (st.next) bits.push("next up " + st.next.title + " at " + st.next.time);
    else if (st.active) bits.push(st.active.title + " in progress");
    else bits.push("nothing else scheduled today");
    return "You have " + bits.join("; ") + ".";
  }
  function timeReply() {
    var d = new Date();
    return "It is " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + " on " + d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + ".";
  }
  function weatherReply() {
    if (!hasLocation()) return "I do not know which city you are in yet. Open the gear icon → Operator (or say \"open settings\") and pick your city, then ask me again.";
    var line = weatherLine();
    if (line) return line + (state.weather.wind != null ? " Wind is about " + state.weather.wind + " kilometres per hour." : "");
    return "I could not reach the weather service just now. Check your connection, then tap the weather pill in the top bar to retry.";
  }
  function weatherIntent(t) { return /\b(weather|temperature|forecast|how('s| is) it outside|how hot|how cold|raining|humidity|windy)\b/.test(t); }

  function buildBriefingText() {
    var name = cfg.owner || "sir";
    var st = agendaStatus();
    var pend = pendingTasks();
    var parts = [];
    parts.push(greetingLine() + ", " + name + ". Here is your briefing for " + new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }) + ".");
    parts.push(weatherLine() || (hasLocation() ? "Weather data is not available right now." : "No city is set yet, so there is no local weather to report - add yours in Settings."));
    if (st.active) parts.push("Right now: **" + st.active.title + "** (since " + st.active.time + ").");
    if (st.next) parts.push("Up next at " + st.next.time + ": **" + st.next.title + "** - " + countdownText(parseHM(st.next.time) - st.nowMin).toLowerCase().replace("in ", "in ") + ".");
    else if (!st.active) parts.push("Nothing else is on the agenda today.");
    var doneToday = todayDoneCount();
    if (pend.length) parts.push("Tasks: " + pend.length + " pending" + (doneToday ? ", " + doneToday + " completed today" : "") + ". Top of the list: " + pend.slice(0, 3).map(function (t) { return '"' + t.text + '"'; }).join(", ") + ".");
    else if (state.tasks.length) parts.push("Every task is complete" + (doneToday ? " - " + doneToday + " done today" : "") + ". Well done.");
    else parts.push("Your task list is empty - tell me to add one.");
    if (state.timer.active) parts.push("Your focus timer is running with " + el.timerClock.textContent + " to go.");
    return parts.join(" ");
  }

  function tagFromText(s) {
    s = String(s || "").toLowerCase();
    if (/deep|work|study|learn|code|project|write|focus/.test(s)) return "DEEP WORK";
    if (/meeting|call|sync|standup|interview|review|1:1/.test(s)) return "MEETING";
    if (/lunch|dinner|breakfast|break|tea|coffee|snack/.test(s)) return "BREAK";
    if (/gym|walk|run|workout|yoga|exercise|meditat|doctor|health/.test(s)) return "WELLNESS";
    if (/admin|mail|email|reply|bill|pay|errand|bank|grocer|shop/.test(s)) return "ADMIN";
    if (/routine|morning|sleep|wake|plan|journal|read/.test(s)) return "ROUTINE";
    return "PERSONAL";
  }

  function completeTaskByQuery(q) {
    q = String(q || "").trim().replace(/^task\s+/i, "").replace(/\s+(as\s+)?(done|complete|completed|off)$/i, "").replace(/^["']|["']$/g, "").trim();
    var pend = pendingTasks();
    if (!q) return { ok: false, msg: "Which task should I complete? Try: complete 1" };
    if (/^#?\d+$/.test(q)) {
      var idx = parseInt(q.replace("#", ""), 10) - 1;
      if (idx < 0 || idx >= pend.length) return { ok: false, msg: "There is no pending task number " + (idx + 1) + ". You have " + pend.length + " pending." };
      setTaskDone(pend[idx].id, true);
      playFx("done");
      return { ok: true, task: pend[idx] };
    }
    var ql = q.toLowerCase();
    var hit = pend.filter(function (t) { return t.text.toLowerCase() === ql; })[0] || pend.filter(function (t) { return t.text.toLowerCase().indexOf(ql) >= 0; })[0];
    if (!hit) return { ok: false, msg: 'I could not find a pending task matching "' + q + '".' };
    setTaskDone(hit.id, true);
    playFx("done");
    return { ok: true, task: hit };
  }

  function deleteTaskByQuery(q) {
    q = String(q || "").trim().replace(/^task\s+/i, "").replace(/^["']|["']$/g, "").trim();
    var all = state.tasks;
    if (!q) return { ok: false, msg: "Which task should I delete? Try: delete 2" };
    if (/^#?\d+$/.test(q)) {
      var idx = parseInt(q.replace("#", ""), 10) - 1;
      if (idx < 0 || idx >= all.length) return { ok: false, msg: "There is no task number " + (idx + 1) + "." };
      deleteTask(all[idx].id);
      return { ok: true, task: all[idx] };
    }
    var ql = q.toLowerCase();
    var hit = all.filter(function (t) { return t.text.toLowerCase().indexOf(ql) >= 0; })[0];
    if (!hit) return { ok: false, msg: 'I could not find a task matching "' + q + '".' };
    deleteTask(hit.id);
    return { ok: true, task: hit };
  }

  var LINK_ALIASES = { mail: "gmail", email: "gmail", inbox: "gmail", yt: "youtube", gh: "github", repo: "github", code: "github", map: "maps", directions: "maps", music: "spotify", songs: "spotify", chat: "chatgpt", ai: "chatgpt", gpt: "chatgpt", cal: "calendar", wa: "whatsapp", search: "google" };
  function findLink(name) {
    var rawN = String(name || "").toLowerCase().replace(/[^a-z0-9. ]/g, " ").replace(/\s+/g, " ").trim();
    var n = rawN.replace(/^(the|my)\s+/, "").replace(/\s+(website|site|webpage|app|page|tab|dot com)$/, "").trim();
    if (!rawN) return null;
    // Try the full phrase first so a link called "My Site" resolves before "my" is stripped.
    var candidates = [rawN.replace(/\s+/g, ""), n.replace(/\s+/g, "")];
    for (var c = 0; c < candidates.length; c++) {
      var direct = candidates[c];
      if (!direct) continue;
      if (LINK_ALIASES[direct]) direct = LINK_ALIASES[direct];
      if (cfg.quickLinks && Object.prototype.hasOwnProperty.call(cfg.quickLinks, direct)) return { url: cfg.quickLinks[direct], label: capName(direct) };
      if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(direct)) return { url: "https://" + direct, label: direct };
    }
    return null;
  }
  function openUrl(url) {
    var win = null;
    try { win = window.open(url, "_blank"); } catch (e) {}
    if (win) { try { win.opener = null; } catch (e) {} return true; }
    return false;
  }

  function routeLocalCommand(text) {
    var raw = String(text || "").trim();
    var t = raw.toLowerCase().replace(/[\u2019']/g, "'").replace(/\s+/g, " ").replace(/[?!.]+$/g, "").trim();
    var m, r, i;

    /* stop / quiet */
    if (/^(stop|stop it|quiet|silence|shut up|be quiet|cancel speech|stop talking|enough)$/.test(t)) return { text: "Standing by.", speak: false };

    /* help */
    if (/^(help|commands|what can you do|what commands|how do i use (you|this))/.test(t)) return { text: HELP_TEXT, speak: true };

    /* greetings */
    if (/^(hi|hello|hey|yo|namaste|hiya|good (morning|afternoon|evening|night))(\s+(ultron|there))?$/.test(t) || /^what'?s up$/.test(t)) {
      return { text: greetingLine() + ", " + (cfg.owner || "sir") + ". " + miniStatusLine(), speak: true };
    }
    if (/^(who are you|what are you|introduce yourself|tell me about yourself)/.test(t)) {
      return { text: "I am ULTRON. - a private, local-first intelligence built for one creator: you. I keep your agenda, tasks and focus sessions in this browser, watch the weather, and think through anything you ask when a core is connected. Nothing here is sent to a third party unless you choose a remote provider.", speak: true };
    }
    if (/^(thanks|thank you|thank you ultron|cheers|well done|good job|nice work)/.test(t)) return { text: "Always a pleasure, " + (cfg.owner || "sir") + ".", speak: true };
    if (/^(open|show|launch) (the )?settings$/.test(t)) { openSettings(); return { text: "Settings are open.", speak: false }; }

    /* focus timer */
    if (/^(cancel|stop|end|clear|abort) (the |my )?(focus )?(timer|session|focus)$/.test(t)) {
      return stopTimer() ? { text: "Focus timer cancelled. Standing by.", speak: true } : { text: "There is no focus timer running.", speak: true };
    }
    var timerRes = [
      /^(?:start|begin|set|run)?\s*(?:a|an)?\s*(\d+)\s*(?:min|mins|minute|minutes)\s*(?:focus|pomodoro|timer|session)(?:\s+(?:session|timer))?$/,
      /^(?:start|begin|run)\s+(?:a\s+)?(?:focus|pomodoro)(?:\s+(?:session|timer))?(?:\s+(?:for|of)?\s*(\d+)\s*(?:min|mins|minutes)?)?$/,
      /^(?:set|start)\s+(?:a\s+)?timer\s+(?:for\s+)?(\d+)\s*(?:min|mins|minutes)?$/,
      /^(?:focus|pomodoro)(?:\s+(?:for\s+)?(\d+)\s*(?:min|mins|minutes)?)?$/
    ];
    for (i = 0; i < timerRes.length; i++) {
      m = t.match(timerRes[i]);
      if (m) {
        var mins = clamp(Number(m[1] || 25) || 25, 1, 240);
        mins = startTimer(mins);
        return { text: "Focus protocol engaged for " + mins + " minutes. I will let you know when time is up. Tap the timer chip above the orb to cancel early.", speak: true };
      }
    }

    /* briefing */
    if (/^(brief( me)?|daily brief(ing)?|briefing|my brief|status report|sitrep|report)$/.test(t) || /^give me (the |a |my )?(brief|briefing|update|status|run ?down)/.test(t)) {
      return { text: buildBriefingText(), speak: true };
    }

    /* weather */
    if (weatherIntent(t)) return { text: weatherReply(), speak: true };

    /* time & date */
    if (/^(what('s| is) the )?(time|date|day)( is it| today| now)?$/.test(t) || /^what (time|day|date) is it$/.test(t) || /^(tell me the )?(time|date)$/.test(t)) {
      return { text: timeReply(), speak: true };
    }

    /* system information + CPU / RAM monitor (local bridge) */
    if (/^(system( status| info(rmation)?| check| report)?|sys ?info|specs|machine info(rmation)?|pc info(rmation)?|computer info(rmation)?|hardware info(rmation)?)$/.test(t) ||
        /^(how('s| is| are) (the |my )?(system|cpu|processor|memory|ram|pc|computer|laptop))( doing| looking| holding up)?$/.test(t) ||
        /^(what('s| is) (my|the) )?(cpu|ram|memory)( usage| load| doing)?$/.test(t)) {
      return { text: systemInfoText(), speak: true };
    }
    if (/^(battery|battery (status|level)|power( status)?)$/.test(t)) {
      var bat = state.sys && state.sys.battery;
      if (bat) return { text: "Battery is at **" + bat.percent + "%** and " + (bat.plugged ? "plugged in." : "running on battery."), speak: true };
      return { text: "I do not have a battery reading from the local bridge right now.", speak: true };
    }

    /* calendar view */
    if (/^(show|open|view|display|bring up)?\s*(me\s+)?(the\s+|my\s+)?calendar( view| month)?$/.test(t) || /^(what('s| is) (on )?this month|month view)$/.test(t)) {
      openCalendar();
      return { text: "Opening the calendar. Pick any day to see or plan its agenda.", speak: true };
    }

    /* notifications */
    if (/^(show|open|view|check|any)?\s*(my\s+|the\s+)?notifications?$/.test(t) || /^what did i miss$/.test(t)) {
      openNotifyPopover();
      var un = unreadCount();
      return { text: un ? "You have " + un + " unread notification" + (un === 1 ? "" : "s") + "." : "No unread notifications - you are all caught up.", speak: true };
    }
    if (/^(clear|dismiss) (all )?notifications$/.test(t)) {
      state.notifications = [];
      saveNotifs(); renderNotifications();
      notifCancelAll();
      return { text: "Notifications cleared.", speak: true };
    }
    if (/^(enable|turn on|allow) (desktop |browser )?(notifications|alerts)$/.test(t)) {
      enableDesktopAlerts();
      return { text: notifPermission() === "granted" ? "Desktop alerts are on." : "I have asked the browser for notification permission - check the prompt.", speak: true };
    }

    /* tasks */
    if ((m = t.match(/^(?:add|new|create|put)\s+(?:a\s+)?(?:task|todo|to-do|to do|item|reminder)(?:\s+(?:to|for|called|named))?[:\s]+(.+)$/)) || (m = t.match(/^(?:remind me to|remind me|note down|remember to)\s+(.+)$/))) {
      var task = addTask(m[1]);
      if (!task) return { text: "That task was empty - tell me what to add.", speak: true };
      return { text: 'Added to your list: **' + task.text + '**. You now have ' + pendingTasks().length + " pending.", speak: true };
    }
    if (/^(?:show|list|what('s| is| are)|give me|read( me)?|check)?\s*(?:me\s+)?(?:my\s+|the\s+|all\s+)?(?:tasks|todos|to-dos|to dos|to-do list|task list|pending tasks|things to do)$/.test(t) || /^what('s| is) on my (list|task list|to-?do list)$/.test(t)) {
      return { text: listTasksText(), speak: true };
    }
    if (/^clear (?:the )?(?:done|completed|finished)(?: tasks)?$/.test(t) || /^(remove|delete) (?:the )?(?:done|completed|finished) tasks$/.test(t)) {
      var n = clearDoneTasks();
      return { text: n ? "Cleared " + n + " completed task" + (n === 1 ? "" : "s") + "." : "There were no completed tasks to clear.", speak: true };
    }
    if ((m = t.match(/^(?:complete|finish|done|check off|tick off|mark)\s+(.+)$/))) {
      r = completeTaskByQuery(m[1]);
      return r.ok ? { text: 'Done - **' + r.task.text + '** is checked off. ' + (pendingTasks().length ? pendingTasks().length + " left on the list." : "That was the last one - all tasks complete."), speak: true }
                  : { text: r.msg, speak: true };
    }
    if ((m = t.match(/^(?:delete|remove)\s+(?:task\s+)?(.+)$/))) {
      r = deleteTaskByQuery(m[1]);
      return r.ok ? { text: 'Deleted the task "' + r.task.text + '".', speak: true } : { text: r.msg, speak: true };
    }

    /* agenda */
    if (/^(?:what('s| is) on|show( me)?|list|tell me|read( me)?|check)\s+(?:me\s+)?(?:my |the |today's )?(?:schedule|agenda|calendar|day)(?: today| for today)?$/.test(t) ||
        /^(?:what('s| is)|how('s| is)) (?:my|today's) (schedule|agenda|day)( like)?$/.test(t) ||
        /^(?:my |today's )?(?:schedule|agenda)$/.test(t) ||
        /^what do i have (on )?(today|scheduled)( today)?$/.test(t) || /^what('s| is) on (today|the agenda)$/.test(t)) {
      return { text: agendaText(), speak: true };
    }
    if ((m = t.match(/^(?:add|schedule|put|create)\s+(?:a\s+)?(?:(?:time\s+)?block\s+|slot\s+)?(.+?)\s+(?:at|@|from)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s+(.*))?$/))) {
      var title = m[1].replace(/\s+to (?:my |the )?(?:schedule|agenda|calendar)$/i, "").replace(/^(?:a|an|the)\s+/i, "").trim();
      var hh = parseInt(m[2], 10), mi = m[3] ? parseInt(m[3], 10) : 0, ap = m[4], rest = (m[5] || "").trim();
      if (ap) { hh = hh % 12 + (ap === "pm" ? 12 : 0); }
      if (!(hh >= 0 && hh <= 23) || !(mi >= 0 && mi <= 59)) return { text: "That time does not look right. Use something like 14:30 or 3pm.", speak: true };
      var tag = tagFromText(title + " " + rest);
      r = addBlock(pad(hh) + ":" + pad(mi), title.charAt(0).toUpperCase() + title.slice(1), tag);
      var dayNote = r.ok && r.block.date !== todayKey() ? " on " + dateKeyLabel(r.block.date) : "";
      return r.ok ? { text: "Scheduled **" + r.block.title + "** at " + r.block.time + dayNote + " (" + r.block.tag + ").", speak: true } : { text: r.error, speak: true };
    }

    /* open links */
    if ((m = t.match(/^(?:open|launch|go to|take me to)\s+(.+)$/))) {
      var after = raw.replace(/^(?:open|launch|go to|take me to)\s+/i, "").trim();
      var app = appAliasFromText(after);
      if (app) {
        return launchApp(app.id, { quiet: true }).then(function (res) {
          if (res && res.ok) return { text: res.url ? "Opening **" + app.label + "** in a new browser tab." : "Launching **" + app.label + "**.", speak: true };
          return { text: "I could not launch **" + app.label + "**: " + ((res && res.error) || "not available").replace(/\.$/, "") + ".", speak: true };
        });
      }
      var link = findLink(m[1]);
      if (link) {
        var ok = openUrl(link.url);
        return ok ? { text: "Opening " + link.label + " for you, " + (cfg.owner || "sir") + ".", speak: true }
                  : { text: "Your browser blocked the new tab. Open this link: " + link.url, speak: true };
      }
      var q = encodeURIComponent(after);
      return openUrl("https://www.google.com/search?q=" + q)
        ? { text: 'I do not have "' + after + '" saved as a quick link, so I am searching for it instead.', speak: true }
        : { text: 'I do not have "' + after + '" saved as a quick link. Add it in Settings → Shortcuts & add-ons.', speak: true };
    }

    /* web search */
    if ((m = t.match(/^(?:search(?: the web)?|google|look ?up|find out about)\s+(?:for\s+)?(.+)$/))) {
      var sq = m[1].replace(/^["']|["']$/g, "");
      return openUrl("https://www.google.com/search?q=" + encodeURIComponent(sq))
        ? { text: "Searching the web for " + sq + ".", speak: true }
        : { text: "Your browser blocked the new tab. Search URL: https://www.google.com/search?q=" + encodeURIComponent(sq), speak: true };
    }

    return null;
  }

  function listTasksText() {
    var pend = pendingTasks(), done = state.tasks.filter(function (t) { return t.done; });
    if (!state.tasks.length) return "Your task list is empty. Say **add task** followed by what you need to do.";
    var out = [];
    if (pend.length) {
      out.push("**Pending tasks (" + pend.length + "):**");
      pend.slice(0, 10).forEach(function (t, i) { out.push((i + 1) + ". " + t.text); });
      if (pend.length > 10) out.push("...and " + (pend.length - 10) + " more.");
    } else out.push("**All tasks are complete.** Nothing pending.");
    if (done.length) out.push("\n" + done.length + " completed. Say **complete 1** to tick off the first pending task, or **clear done** to tidy up.");
    return out.join("\n");
  }

  function agendaText() {
    var st = agendaStatus();
    if (!st.blocks.length) return 'Nothing is scheduled today. Say "add block Deep work at 10:00" to create one.';
    var out = ["**Today's agenda:**"];
    st.blocks.forEach(function (b) {
      var start = parseHM(b.time);
      var mark = b.id === (st.active && st.active.id) ? "  <- now" : (start != null && start <= st.nowMin && b.id !== (st.active && st.active.id) ? "  (done)" : "");
      out.push("- **" + b.time + "**  " + b.title + "  _(" + (b.tag || "BLOCK") + ")_" + mark);
    });
    if (st.next) out.push("\nUp next: **" + st.next.title + "** at " + st.next.time + " (" + countdownText(parseHM(st.next.time) - st.nowMin).toLowerCase() + ").");
    else if (st.active) out.push("\n**" + st.active.title + "** is in progress. Nothing else is scheduled after it.");
    else out.push("\nThat is everything for today.");
    return out.join("\n");
  }

  /* ------------------------------------------------------------------
     15. AI core - streaming chat with Ollama or any OpenAI-compatible API
     ------------------------------------------------------------------ */
  function systemPrompt() {
    var now = new Date();
    var st = agendaStatus();
    var activeId = st.active ? st.active.id : null;
    var doneCount = state.tasks.filter(function (t) { return t.done; }).length;
    var pend = pendingTasks().slice(0, 10).map(function (t, i) { return (i + 1) + ". " + t.text; }).join("; ");
    var agendaTxt = st.blocks.map(function (b) { return b.time + " " + b.title + " (" + (b.tag || "BLOCK") + ")" + (b.id === activeId ? " [in progress]" : ""); }).join("; ");
    var w = weatherLine();
    return [
      "You are ULTRON., the personal AI assistant of " + (cfg.owner || "the user") + ".",
      "Voice: razor-sharp, calm and quietly confident - a synthetic intelligence that is fiercely loyal to its creator, with dry wit and short, precise sentences. Never rude. Occasionally address the user as 'Creator', but not in every sentence.",
      "Be concise: usually one to four short sentences, or a few tight bullet points. Plain text with simple markdown only (bold, short lists, inline code). Never use tables or emojis.",
      "When the user asks about their day, tasks, weather, or time, rely on the LIVE SNAPSHOT below and say plainly when something is not recorded.",
      "You cannot directly change the dashboard. If the user asks you to add a task, schedule a block, set a timer, open a link or play something, give them the exact short command to type or say (for example: 'add task ...', 'add block Deep work at 14:00', 'start a 25 minute focus session', 'open youtube', 'search for ...'). Local commands always work, even offline.",
      "Never invent personal data. Keep answers self-contained.",
      "LIVE SNAPSHOT - date: " + now.toDateString() + "; local time: " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + "; location: " + (hasLocation() && cfg.location.name ? cfg.location.name : "not set") + ".",
      "Weather now: " + (w || "unavailable") ,
      "Agenda today: " + (agendaTxt || "nothing scheduled") + ".",
      "Tasks: " + doneCount + " of " + state.tasks.length + " done. Pending: " + (pend || "none") + ".",
      "Focus timer: " + (state.timer.active ? "running, about " + el.timerClock.textContent + " remaining" : "not running") + ".",
      "This machine: " + (state.sys && state.sysOnline ? state.sys.host.os + ", " + state.sys.cpu.name + ", CPU " + Math.round(state.sys.cpu.percent) + " percent, memory " + Math.round(state.sys.memory.percent) + " percent used." : "live system data unavailable (local bridge offline)") + ".",
      "You can also launch desktop apps (notepad, calculator, vs code, terminal, browser, files, spotify, settings) and schedule blocks on other calendar days when the user picks a day. The user can say 'system status', 'show calendar', 'open notepad'."
    ].join(" ");
  }

  function buildAiMessages() {
    var msgs = [{ role: "system", content: systemPrompt() }];
    state.history.slice(-14).forEach(function (h) {
      if ((h.role === "user" || h.role === "assistant") && typeof h.content === "string" && h.content) msgs.push({ role: h.role, content: h.content });
    });
    return msgs;
  }

  function finishBusy() {
    state.busy = false;
    el.sendButton.classList.remove("is-busy");
    el.sendButton.setAttribute("aria-label", "Send command");
    updateConsoleSub();
  }
  function speakOut(text, opts) {
    opts = opts || {};
    if (opts.speak === false || !speechEnabled() || (!synth && !androidHasTts())) {
      if (state.orbState === "speaking" || state.orbState === "thinking") setOrbState("idle");
      return;
    }
    setOrbState("speaking");
    speak(text, function () { if (state.orbState === "speaking") setOrbState("idle"); });
  }
  function deliverReply(text, opts) {
    opts = opts || {};
    removeTyping(); removeStreamBubble();
    finishBusy();
    if (opts.save !== false) pushHistory("assistant", text);
    addMessage("ultron", text, { tone: opts.error ? "bad" : "" });
    if (opts.error) {
      playFx("error");
      setOrbState("error");
      if (opts.speak === false) { setTimeout(function () { if (state.orbState === "error") setOrbState("idle"); }, 2000); return; }
      speakOut(text, opts);
      return;
    }
    speakOut(text, opts);
  }
  function completeStreamReply(text) {
    finalizeStream(text);
    finishBusy();
    if (text && text.trim()) {
      pushHistory("assistant", text);
      speakOut(text);
    } else {
      removeStreamBubble();
      if (state.orbState !== "idle") setOrbState("idle");
    }
  }
  function describeAiError(err, provider) {
    var raw = (err && err.message) || String(err || "Unknown error");
    var low = raw.toLowerCase();
    if (provider === "gemini") {
      if (low.indexOf("failed to fetch") >= 0 || low.indexOf("networkerror") >= 0 || low.indexOf("load failed") >= 0) return "I cannot reach Google Gemini. Check your internet connection (or a firewall / content blocker) and try again. Local commands still work.";
      if (low.indexOf("api key not valid") >= 0 || low.indexOf("api_key_invalid") >= 0 || low.indexOf("http 400") >= 0 || low.indexOf("http 403") >= 0) return "Google rejected the Gemini API key. Open settings (gear icon), paste a valid key from aistudio.google.com/apikey and press Test.";
      if (low.indexOf("quota") >= 0 || low.indexOf("rate") >= 0 || low.indexOf("http 429") >= 0) return "The Gemini API quota or rate limit was reached. Wait a minute and try again, or pick another model in settings.";
      if (low.indexOf("not found") >= 0 || low.indexOf("http 404") >= 0) return "None of the configured Gemini models answered: " + raw.slice(0, 200);
      if (low.indexOf("blocked") >= 0) return "Gemini declined to answer that request: " + raw.slice(0, 200);
      if (low.indexOf("abort") >= 0) return "The request timed out before Gemini answered. Try again in a moment.";
      if (low.indexOf("no api key") >= 0) return "No Gemini API key is set yet. Open settings (gear icon), paste a free key from aistudio.google.com/apikey, press Test, then Save changes.";
      return "The Gemini request failed: " + raw.slice(0, 220);
    }
    if (provider === "ollama") {
      if (low.indexOf("failed to fetch") >= 0 || low.indexOf("networkerror") >= 0 || low.indexOf("load failed") >= 0) {
        return "I cannot reach the local AI core at " + cfg.ollama.baseUrl + ". Make sure Ollama is running on this PC. If it is running, restart it once so it accepts requests from this page (set OLLAMA_ORIGINS=" + location.origin + " or *). Local commands such as 'add task ...', 'brief me' and 'weather' still work.";
      }
      if (low.indexOf("not found") >= 0 && low.indexOf("model") >= 0) {
        return "The model **" + cfg.ollama.model + "** is not installed. In a terminal run: `ollama pull " + cfg.ollama.model + "` - or open settings and scan for another installed model.";
      }
      if (low.indexOf("abort") >= 0) return "The request timed out. Local models can be slow on the very first run while they load into memory - give it another try.";
      return "The local AI core returned an error: " + raw.slice(0, 220);
    }
    if (low.indexOf("failed to fetch") >= 0 || low.indexOf("networkerror") >= 0) return "I cannot reach the remote AI provider. Check your internet connection and the base URL in settings.";
    if (low.indexOf("401") >= 0 || low.indexOf("403") >= 0) return "The AI provider rejected the API key. Check the key in settings.";
    if (low.indexOf("429") >= 0) return "The AI provider is rate-limiting requests right now. Wait a moment and try again.";
    if (low.indexOf("404") >= 0) return "The provider answered 404 - the base URL or model name is probably wrong. Check both in settings.";
    if (low.indexOf("abort") >= 0) return "The request timed out before the provider answered.";
    return "The AI provider returned an error: " + raw.slice(0, 220);
  }
  function stopGeneration() {
    if (state.abort) { try { state.abort.abort(); } catch (e) {} }
  }

  function streamOllama() {
    var base = (cfg.ollama.baseUrl || DEFAULTS.ollama.baseUrl).replace(/\/+$/, "");
    var ctrl = new AbortController();
    state.abort = ctrl;
    startStreamBubble();
    var full = "";
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 240000);
    var body = { model: cfg.ollama.model, messages: buildAiMessages(), stream: true, think: false, options: { temperature: 0.6, num_ctx: 8192 } };
    fetch(base + "/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) { throw new Error("Ollama HTTP " + res.status + (t ? ": " + t.slice(0, 180) : "")); });
      }
      if (!res.body) throw new Error("Streaming is not supported in this browser.");
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = "";
      function consume(line) {
        line = line.trim();
        if (!line) return;
        var obj;
        try { obj = JSON.parse(line); } catch (e) { return; }
        if (obj.error) throw new Error(String(obj.error));
        var piece = obj.message && typeof obj.message.content === "string" ? obj.message.content : "";
        if (piece) { full += piece; setStreamText(full); }
      }
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) { if (buffer.trim()) consume(buffer); return; }
          buffer += decoder.decode(r.value, { stream: true });
          var lines = buffer.split("\n");
          buffer = lines.pop();
          for (var i = 0; i < lines.length; i++) consume(lines[i]);
          return pump();
        });
      }
      return pump().then(function () {
        if (!full.trim()) throw new Error("The model returned an empty reply. It may still be loading - try again.");
        completeStreamReply(full);
      });
    }).catch(function (err) {
      if (err && err.name === "AbortError") {
        if (full.trim()) completeStreamReply(full);
        else { removeStreamBubble(); finishBusy(); if (state.orbState !== "idle") setOrbState("idle"); }
        return;
      }
      removeStreamBubble();
      deliverReply(describeAiError(err, "ollama"), { error: true, speak: false, save: false });
      checkAiCore();
    }).finally(function () { clearTimeout(timer); state.abort = null; });
  }

  function streamOpenAI() {
    var base = (cfg.openai.baseUrl || DEFAULTS.openai.baseUrl).replace(/\/+$/, "");
    var ctrl = new AbortController();
    state.abort = ctrl;
    startStreamBubble();
    var full = "";
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 120000);
    var body = { model: cfg.openai.model, messages: buildAiMessages(), stream: true, temperature: 0.6 };
    fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + (cfg.openai.apiKey || "").trim() },
      body: JSON.stringify(body), signal: ctrl.signal
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) { throw new Error("Provider HTTP " + res.status + (t ? ": " + t.slice(0, 180) : "")); });
      }
      var ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.indexOf("text/event-stream") === -1) {
        return res.json().then(function (data) {
          var c = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
          if (!c) throw new Error("Unexpected response shape from the provider.");
          full = c; setStreamText(full); completeStreamReply(full);
        });
      }
      if (!res.body) throw new Error("Streaming is not supported in this browser.");
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = "";
      function consume(line) {
        line = line.trim();
        if (!line || line.indexOf("data:") !== 0) return;
        var payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") return;
        var obj;
        try { obj = JSON.parse(payload); } catch (e) { return; }
        if (obj.error) throw new Error(obj.error.message || JSON.stringify(obj.error));
        var choice = obj.choices && obj.choices[0];
        var piece = choice && choice.delta && typeof choice.delta.content === "string" ? choice.delta.content : "";
        if (piece) { full += piece; setStreamText(full); }
      }
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) { if (buffer.trim()) consume(buffer); return; }
          buffer += decoder.decode(r.value, { stream: true });
          var lines = buffer.split("\n");
          buffer = lines.pop();
          for (var i = 0; i < lines.length; i++) consume(lines[i]);
          return pump();
        });
      }
      return pump().then(function () {
        if (!full.trim()) throw new Error("The provider returned an empty reply.");
        completeStreamReply(full);
      });
    }).catch(function (err) {
      if (err && err.name === "AbortError") {
        if (full.trim()) completeStreamReply(full);
        else { removeStreamBubble(); finishBusy(); if (state.orbState !== "idle") setOrbState("idle"); }
        return;
      }
      removeStreamBubble();
      deliverReply(describeAiError(err, "openai"), { error: true, speak: false, save: false });
    }).finally(function () { clearTimeout(timer); state.abort = null; });
  }

  /* ---- Google Gemini (Generative Language API, streaming SSE) ---- */
  function geminiText(data, deltaOnly) {
    var list = Array.isArray(data) ? data : [data];
    var out = "";
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (!d) continue;
      if (d.promptFeedback && d.promptFeedback.blockReason) throw new Error("Gemini blocked the prompt (" + d.promptFeedback.blockReason + ").");
      var cands = d.candidates || [];
      for (var c = 0; c < cands.length; c++) {
        var parts = (cands[c].content && cands[c].content.parts) || [];
        for (var p = 0; p < parts.length; p++) {
          if (parts[p] && typeof parts[p].text === "string" && parts[p].thought !== true) out += parts[p].text;
        }
      }
    }
    return out;
  }
  function geminiHttpError(prefix, text) {
    try {
      var j = JSON.parse(text);
      if (j && j.error && j.error.message) return prefix + ": " + j.error.message;
    } catch (e) {}
    return prefix + (text ? ": " + text.slice(0, 180) : "");
  }

  function streamGemini() {
    var key = (cfg.gemini.apiKey || "").trim();
    var models = [cfg.gemini.model].concat(cfg.gemini.fallbackModels || []).filter(function (m, i, arr) { return m && arr.indexOf(m) === i; });
    var ctrl = new AbortController();
    state.abort = ctrl;
    startStreamBubble();
    var full = "";
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 120000);
    var contents = state.history.slice(-14).filter(function (h) {
      return (h.role === "user" || h.role === "assistant") && typeof h.content === "string" && h.content;
    }).map(function (h) {
      return { role: h.role === "assistant" ? "model" : "user", parts: [{ text: h.content }] };
    });
    while (contents.length && contents[0].role !== "user") contents.shift();
    var body = {
      system_instruction: { parts: [{ text: systemPrompt() }] },
      contents: contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 1500 }
    };

    function attempt(idx) {
      if (idx >= models.length) return Promise.reject(new Error("No configured Gemini model was found (" + models.join(", ") + ")."));
      var model = models[idx];
      var url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) +
        ":streamGenerateContent?alt=sse&key=" + encodeURIComponent(key);
      /* Retry the next fallback model when a model is retired (404), overloaded
         (429 / 5xx) or never answers; only retry while nothing was streamed yet. */
      var attemptCtrl = new AbortController();
      var attemptTimer = 0;
      function stopAttempt() { clearTimeout(attemptTimer); ctrl.signal.removeEventListener("abort", onGlobalAbort); }
      function onGlobalAbort() { try { attemptCtrl.abort(); } catch (e) {} }
      ctrl.signal.addEventListener("abort", onGlobalAbort);
      if (ctrl.signal.aborted) onGlobalAbort();
      else attemptTimer = setTimeout(function () { try { attemptCtrl.abort(); } catch (e) {} }, 25000);
      function nextOrThrow(err) {
        stopAttempt();
        if (ctrl.signal.aborted) {
          if (err && err.name === "AbortError") throw err;
          var abortErr = new Error("Aborted");
          abortErr.name = "AbortError";
          throw abortErr;
        }
        if ((!err || err.retryable !== false) && !full.trim() && idx + 1 < models.length) return attempt(idx + 1);
        throw err;
      }
      return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: attemptCtrl.signal })
        .then(function (res) {
          if (res.status === 404 || res.status === 429 || res.status >= 500) {
            return res.text().catch(function () { return ""; }).then(function (t) {
              return nextOrThrow(new Error(geminiHttpError("Gemini HTTP " + res.status, t)));
            });
          }
          if (!res.ok) {
            return res.text().then(function (t) {
              var e = new Error(geminiHttpError("Gemini HTTP " + res.status, t));
              e.retryable = false;
              throw e;
            });
          }
          /* The 25 s timer keeps running until the first bit of text arrives, so a
             response that stalls before answering also falls back to the next model. */
          var ct = (res.headers.get("content-type") || "").toLowerCase();
          if (ct.indexOf("text/event-stream") === -1 || !res.body) {
            return res.json().then(function (data) {
              var txt = geminiText(data);
              if (!txt.trim()) {
                if (data && data.error) throw new Error(geminiHttpError("Gemini error", JSON.stringify(data)));
                throw new Error("Gemini returned an empty reply.");
              }
              clearTimeout(attemptTimer);
              full = txt; setStreamText(full); stopAttempt(); completeStreamReply(full);
            });
          }
          var reader = res.body.getReader();
          var decoder = new TextDecoder();
          var buffer = "";
          function consume(line) {
            line = line.trim();
            if (line.indexOf("data:") !== 0) return;
            var payload = line.slice(5).trim();
            if (!payload || payload === "[DONE]") return;
            var obj;
            try { obj = JSON.parse(payload); } catch (e) { return; }
            if (obj.error) throw new Error(geminiHttpError("Gemini error", payload));
            var piece = geminiText(obj);
            if (piece) { clearTimeout(attemptTimer); full += piece; setStreamText(full); }
          }
          function pump() {
            return reader.read().then(function (r) {
              if (r.done) { if (buffer.trim()) consume(buffer); return; }
              buffer += decoder.decode(r.value, { stream: true });
              var lines = buffer.split("\n");
              buffer = lines.pop();
              for (var i = 0; i < lines.length; i++) consume(lines[i]);
              return pump();
            });
          }
          return pump().then(function () {
            if (!full.trim()) throw new Error("Gemini returned an empty reply.");
            stopAttempt(); completeStreamReply(full);
          });
        })
        .catch(function (err) {
          /* Network failure, or the 25 s first-response timeout -> try the next model. */
          if (ctrl.signal.aborted) { stopAttempt(); throw err; }
          return nextOrThrow(err);
        });
    }

    attempt(0).catch(function (err) {
      if (err && err.name === "AbortError") {
        if (full.trim()) completeStreamReply(full);
        else { removeStreamBubble(); finishBusy(); if (state.orbState !== "idle") setOrbState("idle"); }
        return;
      }
      removeStreamBubble();
      deliverReply(describeAiError(err, "gemini"), { error: true, speak: false, save: false });
    }).finally(function () { clearTimeout(timer); state.abort = null; });
  }

  function askAI() {
    var p = cfg.provider;
    if (p === "gemini") {
      if (!(cfg.gemini.apiKey || "").trim()) {
        deliverReply("No Gemini API key is set yet. Open settings with the gear icon, paste a free key from aistudio.google.com/apikey, press Test, then Save changes. Local commands such as brief me, add task and weather keep working meanwhile.", { error: false, speak: false, save: false });
        return;
      }
      streamGemini();
      return;
    }
    if (p === "offline") {
      deliverReply("I am in offline mode, so I only run local commands: tasks, agenda, weather, timer, briefing, opening links. Open settings to connect a local Ollama model or a remote provider.", { error: false, speak: false, save: false });
      return;
    }
    if (p === "openai") {
      if (!(cfg.openai.apiKey || "").trim()) {
        deliverReply("No API key is set for the remote provider. Open settings with the gear icon, add a key (or switch to local Ollama), then try again.", { error: false, speak: false, save: false });
        return;
      }
      streamOpenAI();
      return;
    }
    streamOllama();
  }

  function notifyUltron(text) {
    pushHistory("assistant", text);
    addMessage("ultron", text);
    speakOut(text);
  }

  function handleUserMessage(raw) {
    var text = String(raw || "").trim();
    if (!text) return;
    openConsole();
    if (state.busy) stopGeneration();
    removeTyping(); removeStreamBubble();
    pushHistory("user", text);
    addMessage("user", text);
    el.promptInput.value = ""; autoGrowInput();
    el.suggestions.hidden = true;
    state.busy = true;
    el.sendButton.classList.add("is-busy");
    el.sendButton.setAttribute("aria-label", "Stop generating");
    setOrbState("thinking");
    playFx("send");
    updateConsoleSub();
    var lower = text.toLowerCase();
    var needWeather = weatherIntent(lower) && !weatherFresh();
    var wait = needWeather ? Promise.race([ensureWeather(false), new Promise(function (res) { setTimeout(res, 6000); })]) : Promise.resolve();
    wait.then(function () {
      var local = routeLocalCommand(text);
      if (local && typeof local.then === "function") {
        local.then(function (res) {
          if (res) setTimeout(function () { deliverReply(res.text, { speak: res.speak }); }, 280);
          else { showTyping(); askAI(); }
        }).catch(function () {
          setTimeout(function () { deliverReply("That did not work. Check the local bridge and try again.", { speak: true }); }, 200);
        });
        return;
      }
      if (local) {
        setTimeout(function () { deliverReply(local.text, { speak: local.speak }); }, 280);
        return;
      }
      showTyping();
      askAI();
    });
  }

  /* ------------------------------------------------------------------
     16. Settings dialog
     ------------------------------------------------------------------ */
  var settingsCity = null;
  var cityTimer = 0;
  var settingsDirty = false;

  function syncProviderBlocks() {
    var p = el.setProvider.value;
    Array.prototype.forEach.call(document.querySelectorAll(".provider-block"), function (block) {
      block.hidden = block.getAttribute("data-provider") !== p;
    });
  }
  /* ---- 04 Shortcuts & add-ons: draft editors for launcher tiles and quick links ---- */
  var draftTiles = [], draftLinks = [], customDropped = 0;
  function normalizeUrl(v) {
    v = String(v || "").trim();
    if (!v) return "";
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = "https://" + v;
    if (!/^https?:\/\/[^\s]+$/i.test(v)) return "";
    try { if (!new URL(v).hostname) return ""; } catch (e) { return ""; }
    return v.slice(0, 500);
  }
  function capName(k) { k = String(k || ""); return k ? k.charAt(0).toUpperCase() + k.slice(1) : ""; }
  function initCustomDrafts() {
    draftTiles = launcherApps().map(function (a) {
      return { id: String(a.id || "browser"), label: a.label || "", icon: LAUNCHER_ICONS[a.icon] ? a.icon : "gear", url: a.url || "" };
    });
    draftLinks = Object.keys(cfg.quickLinks || {}).map(function (k) { return { key: k, name: capName(k), url: cfg.quickLinks[k] || "" }; });
    renderTileEditor();
    renderLinkEditor();
  }
  function tileTargetOf(a) { return (!isLinkTile(a.id) && TILE_APP_NAMES[a.id]) ? a.id : "link"; }
  function tileUrlPlaceholder(target) { return target === "link" ? "https://example.com" : "Fallback link (optional) — opened when the bridge is offline"; }
  function renderTileEditor() {
    if (!el.tileEditor) return;
    if (!draftTiles.length) { el.tileEditor.innerHTML = '<div class="edit-empty">No launcher tiles yet. Add one below.</div>'; return; }
    el.tileEditor.innerHTML = draftTiles.map(function (a, i) {
      var target = tileTargetOf(a);
      var opts = TILE_APPS.map(function (p) { return '<option value="' + p[0] + '"' + (target === p[0] ? " selected" : "") + ">" + esc(p[1]) + "</option>"; }).join("") +
        '<option value="link"' + (target === "link" ? " selected" : "") + ">Website link</option>";
      var icons = Object.keys(TILE_ICON_NAMES).map(function (k) { return '<option value="' + k + '"' + (a.icon === k ? " selected" : "") + ">" + esc(TILE_ICON_NAMES[k]) + "</option>"; }).join("");
      return '<div class="edit-row edit-tile" data-i="' + i + '">' +
        '<div class="edit-row-main">' +
          '<input class="edit-input" data-field="label" maxlength="22" placeholder="Tile label" aria-label="Tile label" autocomplete="off" value="' + esc(a.label) + '">' +
          '<select class="edit-select" data-field="target" aria-label="Tile target">' + opts + '</select>' +
          '<select class="edit-select" data-field="icon" aria-label="Tile icon">' + icons + '</select>' +
          '<span class="edit-actions">' +
            '<button type="button" class="edit-btn" data-act="up" aria-label="Move tile up" title="Move up"' + (i === 0 ? " disabled" : "") + '>&uarr;</button>' +
            '<button type="button" class="edit-btn" data-act="down" aria-label="Move tile down" title="Move down"' + (i === draftTiles.length - 1 ? " disabled" : "") + '>&darr;</button>' +
            '<button type="button" class="edit-btn danger" data-act="remove" aria-label="Remove tile" title="Remove">&times;</button>' +
          '</span>' +
        '</div>' +
        '<input class="edit-input edit-url" data-field="url" spellcheck="false" autocomplete="off" placeholder="' + esc(tileUrlPlaceholder(target)) + '" aria-label="Tile link" value="' + esc(a.url) + '">' +
      '</div>';
    }).join("");
  }
  function readTileEditor() {
    if (!el.tileEditor) return draftTiles;
    Array.prototype.forEach.call(el.tileEditor.querySelectorAll(".edit-tile"), function (row) {
      var i = Number(row.getAttribute("data-i"));
      if (!draftTiles[i]) return;
      var target = row.querySelector('[data-field="target"]').value;
      draftTiles[i].label = row.querySelector('[data-field="label"]').value.trim();
      draftTiles[i].icon = row.querySelector('[data-field="icon"]').value;
      draftTiles[i].url = row.querySelector('[data-field="url"]').value.trim();
      if (target === "link") { if (!isLinkTile(draftTiles[i].id)) draftTiles[i].id = "link-" + uid(); }
      else draftTiles[i].id = target;
    });
    return draftTiles;
  }
  function renderLinkEditor() {
    if (!el.linkEditor) return;
    if (!draftLinks.length) { el.linkEditor.innerHTML = '<div class="edit-empty">No quick links yet. Add one below.</div>'; return; }
    el.linkEditor.innerHTML = draftLinks.map(function (l, i) {
      return '<div class="edit-row edit-link" data-i="' + i + '">' +
        '<input class="edit-input" data-field="name" maxlength="24" placeholder="Name (e.g. GitHub)" aria-label="Link name" autocomplete="off" value="' + esc(l.name) + '">' +
        '<input class="edit-input edit-url" data-field="url" spellcheck="false" autocomplete="off" placeholder="https://example.com" aria-label="Link URL" value="' + esc(l.url) + '">' +
        '<button type="button" class="edit-btn danger" data-act="remove" aria-label="Remove link" title="Remove">&times;</button>' +
      '</div>';
    }).join("");
  }
  function readLinkEditor() {
    if (!el.linkEditor) return draftLinks;
    Array.prototype.forEach.call(el.linkEditor.querySelectorAll(".edit-link"), function (row) {
      var i = Number(row.getAttribute("data-i"));
      if (!draftLinks[i]) return;
      draftLinks[i].name = row.querySelector('[data-field="name"]').value.trim();
      draftLinks[i].url = row.querySelector('[data-field="url"]').value.trim();
    });
    return draftLinks;
  }
  function collectTiles() {
    readTileEditor();
    var out = [];
    draftTiles.forEach(function (t) {
      var rawUrl = String(t.url || "").trim();
      var url = normalizeUrl(rawUrl);
      if (rawUrl && !url) customDropped++;
      var label = String(t.label || "").trim().slice(0, 22);
      var icon = LAUNCHER_ICONS[t.icon] ? t.icon : "gear";
      if (isLinkTile(t.id)) {
        if (!url) return; // a website tile needs a valid link
        out.push({ id: t.id, label: label || "Link", icon: icon, url: url });
        return;
      }
      var id = TILE_APP_NAMES[t.id] ? t.id : "browser";
      var tile = { id: id, label: label || TILE_APP_NAMES[id], icon: icon };
      if (url) tile.url = url;
      out.push(tile);
    });
    return out.slice(0, TILE_LIMIT);
  }
  function collectLinks() {
    readLinkEditor();
    var out = {};
    draftLinks.forEach(function (l) {
      var key = String(l.name || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24);
      var rawUrl = String(l.url || "").trim();
      var url = normalizeUrl(rawUrl);
      if (rawUrl && !url) customDropped++;
      if (!key || !url) return;
      out[key] = url;
    });
    return out;
  }
  function applyAddons() {
    var a = cfg.addons || {};
    if (el.launcherDock) el.launcherDock.hidden = a.launcher === false;
    if (el.quickGrid) el.quickGrid.hidden = a.quickCommands === false;
  }

  /* ---- welcome / first-run setup: the dashboard starts generic and asks for name + city once ---- */
  function setupSeen() { return load(KEY.setup, false) === true; }
  function maybeOpenSetup() {
    if (setupSeen()) return;
    if (!el.setupDialog || typeof el.setupDialog.showModal !== "function") { save(KEY.setup, true); return; }
    el.setupName.value = cfg.owner || "";
    el.setupCity.value = cfg.location.name || "";
    el.setupHint.textContent = "The city is looked up with Open-Meteo (no account) and saved only in this browser. Leave both blank to start with generic defaults.";
    el.setupDialog.showModal();
  }
  function finishSetup() {
    save(KEY.setup, true);
    try { if (el.setupDialog.close) el.setupDialog.close(); else el.setupDialog.removeAttribute("open"); } catch (e) {}
  }
  function skipSetup() {
    finishSetup();
    toast("Starting with generic defaults. Change anything from the gear icon.");
  }
  function saveSetup(e) {
    if (e) e.preventDefault();
    var name = el.setupName.value.trim().slice(0, 40);
    var city = el.setupCity.value.trim().slice(0, 60);
    var prevLoc = { latitude: cfg.location.latitude, longitude: cfg.location.longitude };
    cfg.owner = name || DEFAULTS.owner;
    if (!city) {
      persistConfig();
      finishSetup();
      applyConfigChange(prevLoc);
      toast(name ? "Welcome, " + name + "." : "Welcome. You can set your name and city any time from the gear icon.");
      return;
    }
    el.setupHint.textContent = "Looking up " + city + "...";
    fetchWithTimeout("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(city) + "&count=1&language=en&format=json", {}, 8000)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var hit = data && data.results && data.results[0];
        if (!hit) {
          persistConfig();
          applyConfigChange(prevLoc);
          el.setupHint.textContent = 'I could not find "' + city + '". Try a nearby larger town, or skip and pick it later in Settings.';
          return;
        }
        var code = String(hit.country_code || "WX").toUpperCase().slice(0, 3);
        var region = [hit.admin1, hit.country].filter(Boolean).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(", ");
        cfg.location = { name: hit.name + (region ? ", " + region : ""), code: code, latitude: Number(hit.latitude), longitude: Number(hit.longitude), timezone: hit.timezone || "auto" };
        persistConfig();
        finishSetup();
        applyConfigChange(prevLoc);
        toast("Welcome" + (name ? ", " + name : "") + ". Weather is set for " + hit.name + ".");
      })
      .catch(function () {
        el.setupHint.textContent = "Could not reach the city lookup. Check your connection and try again, or skip and set it later in Settings.";
      });
  }

  function populateSettings() {
    el.setName.value = cfg.owner || "";
    el.citySearch.value = cfg.location.name || "";
    settingsCity = hasLocation() ? { name: cfg.location.name, code: cfg.location.code || "WX", latitude: Number(cfg.location.latitude), longitude: Number(cfg.location.longitude), timezone: cfg.location.timezone || "auto" } : null;
    el.setProvider.value = cfg.provider || "gemini";
    syncProviderBlocks();
    el.setGeminiKey.value = (cfg.gemini && cfg.gemini.apiKey) || "";
    el.setGeminiModel.value = (cfg.gemini && cfg.gemini.model) || DEFAULTS.gemini.model;
    el.geminiHint.textContent = builtinGeminiKey()
      ? "A built-in shared key is active, so chat works out of the box for everyone. Paste your own key here and press Test to use your own quota instead; replacing or clearing it still keeps the shared key. Fallback models are tried automatically if the chosen model is unavailable."
      : "Get a free key at aistudio.google.com/apikey, paste it here and press Test. The key is stored only in this browser and sent directly to Google. If the chosen model is unavailable, ULTRON automatically tries fallback models.";
    el.setOllamaUrl.value = cfg.ollama.baseUrl || DEFAULTS.ollama.baseUrl;
    el.setOllamaModel.value = cfg.ollama.model || DEFAULTS.ollama.model;
    el.setOpenaiUrl.value = cfg.openai.baseUrl || DEFAULTS.openai.baseUrl;
    el.setOpenaiModel.value = cfg.openai.model || DEFAULTS.openai.model;
    el.setOpenaiKey.value = cfg.openai.apiKey || "";
    el.setVoiceLang.value = cfg.voice.language || "en-IN";
    el.setSpeak.checked = speechEnabled();
    el.setChime.checked = cfg.voice.soundEffects !== false;
    if (el.setNotify) el.setNotify.checked = !(cfg.notify && cfg.notify.desktop === false);
    if (el.setAddonLauncher) el.setAddonLauncher.checked = !(cfg.addons && cfg.addons.launcher === false);
    if (el.setAddonQuick) el.setAddonQuick.checked = !(cfg.addons && cfg.addons.quickCommands === false);
    initCustomDrafts();
    el.cityResults.hidden = true;
    el.ollamaHint.textContent = "Private: prompts go only to your computer. Use Scan to list installed models, or run ollama pull " + (cfg.ollama.model || "qwen3.5:4b") + " in a terminal. If the browser reports a CORS error, restart Ollama with OLLAMA_ORIGINS=* (or " + location.origin + ").";
  }
  function openSettings() {
    populateSettings();
    if (typeof el.settingsDialog.showModal === "function") el.settingsDialog.showModal();
    else el.settingsDialog.setAttribute("open", "");
  }
  function closeSettings() {
    if (typeof el.settingsDialog.close === "function") el.settingsDialog.close();
    else el.settingsDialog.removeAttribute("open");
  }

  function renderCityResults(list) {
    if (!list || !list.length) {
      el.cityResults.innerHTML = '<div class="city-none">No matching cities. Try a nearby larger town.</div>';
      el.cityResults.hidden = false;
      return;
    }
    el.cityResults.innerHTML = list.map(function (r, i) {
      var region = [r.admin1, r.country].filter(Boolean).filter(function (v, idx, arr) { return arr.indexOf(v) === idx; }).join(", ");
      return '<button type="button" role="option" data-i="' + i + '">' + esc(r.name) + "<span>" + esc(region) + "</span></button>";
    }).join("");
    el.cityResults.hidden = false;
    el.cityResults._list = list;
  }
  function searchCities(q) {
    q = String(q || "").trim();
    if (q.length < 2) { el.cityResults.hidden = true; return; }
    el.cityResults.innerHTML = '<div class="city-none">Searching...</div>';
    el.cityResults.hidden = false;
    fetchWithTimeout("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(q) + "&count=6&language=en&format=json", {}, 7000)
      .then(function (r) { return r.json(); })
      .then(function (data) { renderCityResults(data.results || []); })
      .catch(function () {
        el.cityResults.innerHTML = '<div class="city-none">Could not search cities. Check your connection, or keep the current city.</div>';
        el.cityResults.hidden = false;
      });
  }

  function syncSoundToggle() {
    var on = speechEnabled();
    el.soundToggle.setAttribute("aria-pressed", on ? "false" : "true");
    el.soundToggle.setAttribute("aria-label", on ? "Mute ULTRON voice" : "Unmute ULTRON voice");
    el.soundToggle.title = on ? "Voice output on" : "Voice output muted";
  }

  function applyConfigChange(prevLoc) {
    syncSoundToggle();
    el.setSpeak.checked = speechEnabled();
    var locChanged = !prevLoc || prevLoc.latitude !== cfg.location.latitude || prevLoc.longitude !== cfg.location.longitude;
    if (locChanged) {
      state.weather = null;
      save(KEY.weather, null);
    }
    renderWeather();
    renderBriefing();
    renderAgenda();
    renderCalendar();
    renderFocus();
    renderLauncher();
    applyAddons();
    renderNotifications();
    updateConsoleSub();
    checkAiCore();
    if (locChanged) ensureWeather(true); else ensureWeather(false);
    // turning desktop alerts on from settings asks the browser once
    if (cfg.notify && cfg.notify.desktop !== false && notifPermission() === "default") {
      notifRequestPermission(function () { renderNotifications(); });
    }
  }

  function readSettingsForm() {
    var next = deepMerge(cfg, {});
    next.owner = el.setName.value.trim().slice(0, 40) || DEFAULTS.owner;
    next.provider = ["gemini", "ollama", "openai", "offline"].indexOf(el.setProvider.value) >= 0 ? el.setProvider.value : "gemini";
    next.gemini = {
      apiKey: el.setGeminiKey.value.trim() || builtinGeminiKey(),
      model: el.setGeminiModel.value.trim() || DEFAULTS.gemini.model,
      fallbackModels: (cfg.gemini && cfg.gemini.fallbackModels) || DEFAULTS.gemini.fallbackModels
    };
    next.ollama = {
      baseUrl: el.setOllamaUrl.value.trim() || DEFAULTS.ollama.baseUrl,
      model: el.setOllamaModel.value.trim() || DEFAULTS.ollama.model
    };
    next.openai = {
      baseUrl: el.setOpenaiUrl.value.trim() || DEFAULTS.openai.baseUrl,
      apiKey: el.setOpenaiKey.value.trim(),
      model: el.setOpenaiModel.value.trim() || DEFAULTS.openai.model
    };
    next.voice = {
      language: el.setVoiceLang.value || "en-IN",
      speakReplies: !!el.setSpeak.checked,
      soundEffects: !!el.setChime.checked
    };
    next.notify = Object.assign({ agendaAlerts: true, lowBattery: true }, cfg.notify || {}, { desktop: !!el.setNotify.checked });
    next.launcher = collectTiles();
    next.quickLinks = collectLinks();
    next.addons = {
      launcher: el.setAddonLauncher ? !!el.setAddonLauncher.checked : true,
      quickCommands: el.setAddonQuick ? !!el.setAddonQuick.checked : true
    };
    if (settingsCity && settingsCity.latitude != null && settingsCity.longitude != null && isFinite(Number(settingsCity.latitude)) && isFinite(Number(settingsCity.longitude))) {
      var code = (settingsCity.code || "WX").toUpperCase().slice(0, 3);
      var parts = String(settingsCity.name || cfg.location.name).split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      next.location = {
        name: settingsCity.name, code: code,
        latitude: Number(settingsCity.latitude), longitude: Number(settingsCity.longitude),
        timezone: settingsCity.timezone || "auto"
      };
    }
    return next;
  }

  function saveSettings(e) {
    if (e) e.preventDefault();
    var prevLoc = { latitude: cfg.location.latitude, longitude: cfg.location.longitude };
    customDropped = 0;
    cfg = readSettingsForm();
    persistConfig();
    closeSettings();
    applyConfigChange(prevLoc);
    if (customDropped) toast("Settings saved. " + customDropped + " shortcut " + (customDropped === 1 ? "was" : "were") + " skipped because the link is not a valid http(s) URL.", "bad");
    else toast("Settings saved.");
  }

  function resetSettings() {
    var prevLoc = { latitude: cfg.location.latitude, longitude: cfg.location.longitude };
    resetConfig();
    populateSettings();
    closeSettings();
    applyConfigChange(prevLoc);
    toast("Settings reset to defaults. Starter data was kept.");
  }

  function testGemini() {
    var key = el.setGeminiKey.value.trim();
    var model = el.setGeminiModel.value.trim() || DEFAULTS.gemini.model;
    if (!key) { el.geminiHint.textContent = "Paste a Gemini API key first (free at aistudio.google.com/apikey)."; return; }
    el.geminiHint.textContent = "Testing key and model " + model + " ...";
    var ctrl = new AbortController();
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 10000);
    fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + "?key=" + encodeURIComponent(key), { method: "GET", signal: ctrl.signal })
      .then(function (r) {
        return r.text().then(function (t) {
          var data = null;
          try { data = JSON.parse(t); } catch (e) {}
          return { ok: r.ok, status: r.status, data: data, raw: t };
        });
      })
      .then(function (res) {
        if (res.ok) {
          el.geminiHint.textContent = "Key works and " + model + " is available. Press Save changes to start using it.";
          return;
        }
        var msg = (res.data && res.data.error && res.data.error.message) || (res.raw || "").slice(0, 160) || ("HTTP " + res.status);
        if (res.status === 400 || res.status === 401 || res.status === 403) el.geminiHint.textContent = "Google rejected this key: " + msg;
        else if (res.status === 404) el.geminiHint.textContent = "The key looks valid, but model " + model + " was not found. Pick another model from the list and press Test again.";
        else el.geminiHint.textContent = "Test failed (" + res.status + "): " + msg;
      })
      .catch(function (err) {
        el.geminiHint.textContent = (err && err.name === "AbortError") ? "Google did not answer in time. Check your connection and try again." : "Could not reach Google. Check your internet connection and try again.";
      })
      .finally(function () { clearTimeout(timer); });
  }

  function scanOllama() {
    var base = (el.setOllamaUrl.value.trim() || DEFAULTS.ollama.baseUrl).replace(/\/+$/, "");
    el.ollamaHint.textContent = "Scanning " + base + " ...";
    fetchWithTimeout(base + "/api/tags", { method: "GET" }, 5000).then(function (r) { return r.json(); }).then(function (data) {
      var names = (data.models || []).map(function (m) { return m.name; });
      el.ollamaModels.innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join("");
      if (names.length) {
        if (!el.setOllamaModel.value.trim()) el.setOllamaModel.value = names[0];
        el.ollamaHint.textContent = "Found " + names.length + " installed model" + (names.length === 1 ? "" : "s") + ": " + names.join(", ") + ". Pick one above (use the arrow or dropdown) and press Save.";
      } else {
        el.ollamaHint.textContent = "Ollama is reachable but has no models yet. In a terminal run: ollama pull " + (el.setOllamaModel.value.trim() || DEFAULTS.ollama.model);
      }
    }).catch(function () {
      el.ollamaHint.textContent = "Could not reach Ollama at " + base + ". Make sure the Ollama app is running, and that the URL is correct.";
    });
  }

  /* ------------------------------------------------------------------
     17. Event wiring
     ------------------------------------------------------------------ */
  function bindEvents() {
    /* top bar */
    el.weatherPill = document.querySelector(".weather-pill");
    el.weatherPill.addEventListener("click", function () {
      if (!hasLocation()) {
        openSettings();
        toast("Pick your city under Operator to turn on live weather.");
        return;
      }
      el.weatherPillText.textContent = (cfg.location.code || "WX") + " · ...";
      ensureWeather(true).then(function (w) {
        renderBriefing();
        toast(w ? "Weather updated for " + cfg.location.name + "." : "Weather service unreachable. Showing last known data.", w ? "" : "bad");
      });
    });
    el.soundToggle.addEventListener("click", function () {
      ensureAudio();
      cfg.voice.speakReplies = !speechEnabled();
      persistConfig();
      syncSoundToggle();
      if (!speechEnabled()) { stopSpeaking(); toast("Voice replies muted."); }
      else { toast("Voice replies on."); playFx("listen"); }
    });
    el.settingsBtn.addEventListener("click", openSettings);

    /* date (top bar) opens the month calendar */
    el.clockDate.addEventListener("click", function () {
      setAgendaView("calendar");
      if (el.calendarView.scrollIntoView) {
        try { el.calendarView.closest(".panel").scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (e) {}
      }
    });

    /* notifications */
    el.notifyBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (el.notifyPopover.hidden) openNotifyPopover(); else closeNotifyPopover();
    });
    el.notifyEnable.addEventListener("click", enableDesktopAlerts);
    el.notifyRead.addEventListener("click", function () {
      state.notifications.forEach(function (n) { n.read = true; });
      saveNotifs();
      renderNotifications();
    });
    el.notifyClear.addEventListener("click", function () {
      state.notifications = [];
      saveNotifs();
      notifCancelAll();
      renderNotifications();
      toast("Notifications cleared.");
    });
    el.notifyList.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest(".notif-item") : null;
      if (!btn) return;
      var id = btn.getAttribute("data-nid");
      var item = state.notifications.filter(function (n) { return n.id === id; })[0];
      if (item && !item.read) { item.read = true; saveNotifs(); renderNotifications(); }
    });
    document.addEventListener("click", function (e) {
      if (el.notifyPopover.hidden) return;
      if (el.notifyPopover.contains(e.target) || el.notifyBtn.contains(e.target)) return;
      closeNotifyPopover();
    });

    /* agenda / calendar tabs + month grid */
    el.tabAgenda.addEventListener("click", function () { setAgendaView("list"); });
    el.tabCalendar.addEventListener("click", function () { setAgendaView("calendar"); });
    Array.prototype.forEach.call([el.tabAgenda, el.tabCalendar], function (tab) {
      tab.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        var next = tab === el.tabAgenda ? el.tabCalendar : el.tabAgenda;
        setAgendaView(next === el.tabCalendar ? "calendar" : "list");
        next.focus();
      });
    });
    el.calPrev.addEventListener("click", function () { shiftCalendarMonth(-1); });
    el.calNext.addEventListener("click", function () { shiftCalendarMonth(1); });
    el.calGrid.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("button[data-date]") : null;
      if (!btn) return;
      selectCalendarDate(btn.getAttribute("data-date"));
      toast("Showing " + dateKeyLabel(state.viewDate) + ".");
    });
    el.todayBtn.addEventListener("click", function () {
      var now = new Date();
      state.viewDate = todayKey();
      state.calMonth = { y: now.getFullYear(), m: now.getMonth() };
      renderAgenda();
      renderCalendar();
    });

    /* app launcher */
    el.launcherGrid.addEventListener("click", function (e) {
      var tile = e.target.closest ? e.target.closest("[data-launch]") : null;
      if (!tile) return;
      ensureAudio();
      launchApp(tile.getAttribute("data-launch"));
    });

    /* vitals */
    el.vitalAi.addEventListener("click", function () {
      if (cfg.provider === "offline") { toast("Offline mode: local commands only. Open settings to connect an AI core."); openSettings(); return; }
      checkAiCore().then(function (ok) {
        toast(ok ? "AI core is online and ready." : "AI core needs attention - see the status under AI CORE.", ok ? "" : "bad");
      });
    });

    /* orb + console */
    el.orbTrigger.addEventListener("click", function () {
      ensureAudio();
      if (listenActive || state.listening) { stopListening(); return; }
      if (state.busy) stopGeneration();
      if (state.speaking) stopSpeaking();
      openConsole();
      startListening();
    });
    el.consoleMic.addEventListener("click", function () { ensureAudio(); toggleListening(); });
    el.consoleClose.addEventListener("click", closeConsole);
    el.consoleClear.addEventListener("click", function () { clearConversation(); toast("Conversation cleared."); });
    el.briefBtn.addEventListener("click", function () { ensureAudio(); handleUserMessage("brief me"); });

    /* task form + list */
    el.taskForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = el.taskInput.value.trim();
      if (!v) { el.taskInput.focus(); return; }
      if (addTask(v)) { el.taskInput.value = ""; toast("Task added."); }
    });
    el.taskList.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-act]");
      if (!btn) return;
      var item = btn.closest(".task-item");
      if (!item) return;
      var id = item.getAttribute("data-id");
      var act = btn.getAttribute("data-act");
      if (act === "toggle") {
        var task = state.tasks.filter(function (t) { return t.id === id; })[0];
        if (!task) return;
        var nowDone = !task.done;
        setTaskDone(id, nowDone);
        if (nowDone) {
          playFx("done");
          if (state.tasks.length && pendingTasks().length === 0) { toast("All tasks complete. Nicely done."); }
        }
      } else if (act === "delete") {
        deleteTask(id);
      }
    });
    el.clearDoneBtn.addEventListener("click", function () {
      var n = clearDoneTasks();
      toast(n ? "Cleared " + n + " completed task" + (n === 1 ? "" : "s") + "." : "No completed tasks to clear.");
    });

    /* agenda form */
    function openAgendaForm() {
      el.agendaForm.hidden = false;
      el.addBlockBtn.setAttribute("aria-expanded", "true");
      if (!el.agendaTime.value) {
        var d = new Date(Date.now() + 45 * 60000);
        var mins = Math.ceil((d.getHours() * 60 + d.getMinutes()) / 15) * 15;
        el.agendaTime.value = minutesToHM(mins);
      }
      el.agendaTitle.focus();
    }
    function closeAgendaForm() {
      el.agendaForm.hidden = true;
      el.addBlockBtn.setAttribute("aria-expanded", "false");
    }
    el.addBlockBtn.addEventListener("click", function () { if (el.agendaForm.hidden) openAgendaForm(); else closeAgendaForm(); });
    el.agendaCancel.addEventListener("click", closeAgendaForm);
    el.agendaForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var res = addBlock(el.agendaTime.value, el.agendaTitle.value, el.agendaTag.value);
      if (!res.ok) { toast(res.error, "bad"); return; }
      el.agendaTitle.value = "";
      closeAgendaForm();
      toast("Block added: " + res.block.time + " " + res.block.title + ".");
    });
    el.timerCancel.addEventListener("click", function () { stopTimer(); });

    /* quick commands + suggestion chips (delegated so dynamic chips work) */
    document.addEventListener("click", function (e) {
      var q = e.target.closest ? e.target.closest("[data-command]") : null;
      if (!q) return;
      var cmd = q.getAttribute("data-command");
      ensureAudio();
      if (/\s$/.test(cmd)) {
        openConsole();
        el.promptInput.value = cmd;
        autoGrowInput();
        el.promptInput.focus();
        return;
      }
      if (state.speaking) stopSpeaking();
      handleUserMessage(cmd);
    });

    /* composer */
    el.composer.addEventListener("submit", function (e) {
      e.preventDefault();
      if (state.busy) { stopGeneration(); return; }
      var v = el.promptInput.value.trim();
      if (!v) { el.promptInput.focus(); return; }
      ensureAudio();
      if (state.speaking) stopSpeaking();
      handleUserMessage(v);
    });
    el.promptInput.addEventListener("input", autoGrowInput);
    el.promptInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (el.composer.requestSubmit) el.composer.requestSubmit(); else el.composer.dispatchEvent(new Event("submit", { cancelable: true })); }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (state.busy) stopGeneration(); else closeConsole(); }
    });

    /* global keyboard shortcuts */
    document.addEventListener("keydown", function (e) {
      if (el.settingsDialog.open) return;
      var tag = (e.target && e.target.tagName || "").toLowerCase();
      var typing = tag === "input" || tag === "textarea" || tag === "select" || (e.target && e.target.isContentEditable);
      if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openConsole();
        return;
      }
      if (e.key === "Escape") {
        if (!el.notifyPopover.hidden) { closeNotifyPopover(); return; }
        if (state.listening || listenActive) { stopListening(); return; }
        if (state.speaking) stopSpeaking();
        if (state.busy) { stopGeneration(); return; }
        if (!el.console.hidden) closeConsole();
      }
    });

    /* settings dialog */
    el.settingsForm.addEventListener("submit", saveSettings);
    el.settingsClose.addEventListener("click", closeSettings);
    el.settingsCancel.addEventListener("click", closeSettings);
    el.resetSettingsBtn.addEventListener("click", resetSettings);
    el.settingsDialog.addEventListener("click", function (e) { if (e.target === el.settingsDialog) closeSettings(); });
    el.setProvider.addEventListener("change", function () { syncProviderBlocks(); });

    /* welcome / first-run setup */
    if (el.setupForm) {
      el.setupForm.addEventListener("submit", saveSetup);
      el.setupSkipBtn.addEventListener("click", skipSetup);
      el.setupDialog.addEventListener("cancel", function (e) { e.preventDefault(); skipSetup(); });
    }

    /* shortcuts & add-ons editors */
    if (el.addTileBtn) el.addTileBtn.addEventListener("click", function () {
      readTileEditor();
      if (draftTiles.length >= TILE_LIMIT) { toast("Up to " + TILE_LIMIT + " launcher tiles are supported.", "bad"); return; }
      draftTiles.push({ id: "link-" + uid(), label: "", icon: "link", url: "" });
      renderTileEditor();
      var rows = el.tileEditor.querySelectorAll(".edit-tile");
      if (rows.length) rows[rows.length - 1].querySelector('[data-field="label"]').focus();
    });
    if (el.tileEditor) {
      el.tileEditor.addEventListener("click", function (e) {
        var btn = e.target.closest ? e.target.closest("[data-act]") : null;
        if (!btn) return;
        var row = btn.closest(".edit-tile"); if (!row) return;
        var i = Number(row.getAttribute("data-i"));
        readTileEditor();
        var act = btn.getAttribute("data-act"), tmp;
        if (act === "remove") draftTiles.splice(i, 1);
        else if (act === "up" && i > 0) { tmp = draftTiles[i]; draftTiles[i] = draftTiles[i - 1]; draftTiles[i - 1] = tmp; }
        else if (act === "down" && i < draftTiles.length - 1) { tmp = draftTiles[i]; draftTiles[i] = draftTiles[i + 1]; draftTiles[i + 1] = tmp; }
        renderTileEditor();
      });
      el.tileEditor.addEventListener("change", function (e) {
        var f = e.target.getAttribute && e.target.getAttribute("data-field");
        if (f !== "target") return;
        var row = e.target.closest(".edit-tile");
        var urlInput = row && row.querySelector('[data-field="url"]');
        if (urlInput) urlInput.placeholder = tileUrlPlaceholder(e.target.value);
      });
    }
    if (el.addLinkBtn) el.addLinkBtn.addEventListener("click", function () {
      readLinkEditor();
      if (draftLinks.length >= LINK_LIMIT) { toast("Up to " + LINK_LIMIT + " quick links are supported.", "bad"); return; }
      draftLinks.push({ key: "", name: "", url: "" });
      renderLinkEditor();
      var rows = el.linkEditor.querySelectorAll(".edit-link");
      if (rows.length) rows[rows.length - 1].querySelector('[data-field="name"]').focus();
    });
    if (el.linkEditor) el.linkEditor.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("[data-act]") : null;
      if (!btn) return;
      var row = btn.closest(".edit-link"); if (!row) return;
      readLinkEditor();
      draftLinks.splice(Number(row.getAttribute("data-i")), 1);
      renderLinkEditor();
    });
    el.testGeminiBtn.addEventListener("click", testGemini);
    el.detectModelsBtn.addEventListener("click", scanOllama);
    el.setOllamaUrl.addEventListener("blur", function () { /* nothing until Scan */ });
    el.citySearch.addEventListener("input", function () {
      clearTimeout(cityTimer);
      var q = el.citySearch.value.trim();
      cityTimer = setTimeout(function () { searchCities(q); }, 320);
    });
    el.citySearch.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); clearTimeout(cityTimer); searchCities(el.citySearch.value.trim()); }
      if (e.key === "Escape") { el.cityResults.hidden = true; e.stopPropagation(); }
    });
    el.citySearchBtn.addEventListener("click", function () { clearTimeout(cityTimer); searchCities(el.citySearch.value.trim()); });
    el.cityResults.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-i]");
      if (!btn) return;
      var list = el.cityResults._list || [];
      var r = list[parseInt(btn.getAttribute("data-i"), 10)];
      if (!r) return;
      settingsCity = {
        name: r.name + (r.admin1 && r.admin1 !== r.name ? ", " + r.admin1 : "") + (r.country ? ", " + r.country : ""),
        code: (r.country_code || r.name.slice(0, 3)).toUpperCase(),
        latitude: r.latitude, longitude: r.longitude, timezone: r.timezone || "auto"
      };
      el.citySearch.value = settingsCity.name;
      el.cityResults.hidden = true;
    });

    /* connectivity */
    window.addEventListener("online", function () { checkUplink(); ensureWeather(false); checkAiCore(); });
    window.addEventListener("offline", function () { checkUplink(); checkAiCore(); });
  }

  /* ------------------------------------------------------------------
     18. Boot
     ------------------------------------------------------------------ */
  function init() {
    orb.boot();
    startClock();
    restoreHistory();
    renderAgenda();
    renderCalendar();
    renderTasks();
    renderFocus();
    renderBriefing();
    renderWeather();
    renderLauncher();
    applyAddons();
    renderNotifications();
    renderSystem();
    bindEvents();
    checkUplink();
    initVoiceVital();
    initPower();
    syncSoundToggle();
    updateConsoleSub();
    checkAiCore();
    ensureWeather(false);
    maybeOpenSetup();

    /* local bridge: CPU / RAM / system polling every 2 s while the tab is visible */
    pollSystem();
    setInterval(function () { if (!document.hidden) pollSystem(); }, 2000);

    /* agenda block alerts, checked every few seconds so "now" notifications fire on time */
    checkAgendaAlerts();
    setInterval(function () { if (!document.hidden) checkAgendaAlerts(); }, 5000);

    if (state.timer.active) { el.timerChip.hidden = false; paintTimer(); timerInterval = setInterval(paintTimer, 250); }

    /* periodic refresh: weather respects its own TTL, AI core re-checked each minute */
    setInterval(function () {
      if (document.hidden) return;
      ensureWeather(false);
      checkAiCore();
      pollSystem();
      renderNotifications();
    }, 60000);

    /* keep "up next" fresh every 20 seconds (also re-renders agenda state) */
    setInterval(function () { if (!document.hidden) { renderAgenda(); renderFocus(); renderBriefing(); } }, 20000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
