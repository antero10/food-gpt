import '../loadEnv.js';

export function getTripAdvisorApiKey() {
  return (
    process.env.SEARCHAPI_API_KEY ||
    process.env.TRIPADVISOR_SEARCHAPI_KEY ||
    process.env.TRIPADVISOR_API_KEY ||
    ''
  ).trim();
}

export function getTripAdvisorLanguage() {
  return process.env.TRIPADVISOR_LANGUAGE?.trim() || 'en';
}
