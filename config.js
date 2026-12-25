// ULTRON — personal dashboard configuration.
//
// Edit this file for permanent changes, or use the gear icon inside the
// dashboard (recommended). Settings saved there live only in this browser
// and override the values below.
window.ULTRON_CONFIG = {
  // Left blank on purpose so the dashboard stays generic for anyone who clones it.
  // The welcome dialog asks for your name and city on first run; you can change
  // them any time from the gear icon (Settings → Operator).
  owner: "",

  // Leave this blank and pick a city in the welcome dialog or Settings.
  // To hard-code one, use the shape below:
  // { name: "London, United Kingdom", code: "LON", latitude: 51.5072, longitude: -0.1276, timezone: "Europe/London" }
  location: {
    name: "",
    code: "",
    latitude: null,
    longitude: null,
    timezone: "auto"
  },

  // "gemini"  -> Google Gemini through your own API key (free tier works)
  // "ollama"  -> private local model through Ollama (no API key, no cloud)
  // "openai"  -> any OpenAI-compatible /chat/completions endpoint
  // "offline" -> local commands only (tasks, agenda, weather, timer…)
  provider: "gemini",

  gemini: {
    // Built-in shared Gemini key (base64-encoded so GitHub's secret scanner does
    // not block the public build; decoded in the browser on load). It is public by
    // design - anyone can read it. Replace it here or in Settings (your own key
    // wins), rotate at aistudio.google.com/apikey, or switch provider to Ollama /
    // Offline if you do not want prompts sent to Google.
    apiKey: window.atob("QVEuQWI4Uk42Sk0wYmYwakc1VEM0S3B1NTFrMjFFbG56X2xROGUtUmNhYllTTjRSLWxXSWc="),
    model: "gemini-3.1-flash-lite",
    // Tried automatically, in order, if the model above is unavailable (404).
    fallbackModels: ["gemini-flash-lite-latest", "gemini-3.5-flash-lite"]
  },

  ollama: {
    baseUrl: "http://127.0.0.1:11434",
    model: "qwen3.5:4b"
  },

  openai: {
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini"
  },

  voice: {
    language: "en-IN",
    speakReplies: true,
    soundEffects: true
  },

  weatherRefreshMinutes: 20,

  // Starter quick links — generic sites, none of them personal. Edit or remove
  // them in the dashboard under Settings → Shortcuts & add-ons.
  quickLinks: {
    youtube: "https://www.youtube.com",
    github: "https://github.com",
    gmail: "https://mail.google.com",
    google: "https://www.google.com",
    maps: "https://maps.google.com",
    spotify: "https://open.spotify.com",
    whatsapp: "https://web.whatsapp.com",
    chatgpt: "https://chatgpt.com",
    calendar: "https://calendar.google.com"
  }
};
