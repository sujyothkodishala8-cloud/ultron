// ULTRON — personal dashboard configuration.
//
// Edit this file for permanent changes, or use the gear icon inside the
// dashboard (recommended). Settings saved there live only in this browser
// and override the values below.
window.ULTRON_CONFIG = {
  owner: "Sujyoth",

  location: {
    name: "Hyderabad, India",
    code: "HYD",
    latitude: 17.385,
    longitude: 78.4867,
    timezone: "Asia/Kolkata"
  },

  // "gemini"  -> Google Gemini through your own API key (free tier works)
  // "ollama"  -> private local model through Ollama (no API key, no cloud)
  // "openai"  -> any OpenAI-compatible /chat/completions endpoint
  // "offline" -> local commands only (tasks, agenda, weather, timer…)
  provider: "gemini",

  gemini: {
    // Paste your key here, or (better) add it once in the dashboard's
    // settings dialog — it is then kept in this browser only.
    apiKey: "",
    model: "gemini-3.1-flash-lite",
    // Tried automatically, in order, if the model above is unavailable (404).
    fallbackModels: ["gemini-flash-lite-latest", "gemini-2.5-flash-lite", "gemini-3.5-flash-lite", "gemini-2.5-flash"]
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
