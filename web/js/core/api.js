// Akses ke API lokal (jembatan tipis ke window.BIToolsApi dari web/api.js).
// Modul view memakai ini langsung, tanpa objek `app` global.

export function api() {
  return window.BIToolsApi;
}

export function apiReady() {
  return Boolean(window.BIToolsApi);
}
