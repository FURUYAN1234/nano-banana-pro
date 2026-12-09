// Only the Vite development server implements the same-origin Gemini proxy.
// The deployed web and local MCP builds both call the official endpoint.
export function geminiApiBaseUrl({
  development = import.meta.env?.DEV === true,
  hostname = typeof window === 'undefined' ? '' : window.location.hostname,
} = {}) {
  const loopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
  return development && loopback ? '/gemini-api' : 'https://generativelanguage.googleapis.com';
}
